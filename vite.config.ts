import { execSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import preact from '@preact/preset-vite'
import { defineConfig, type Plugin } from 'vite'

// Visible version: short commit + build date, shown at the bottom of Settings.
function commit(): string {
  try {
    return execSync('git rev-parse --short HEAD').toString().trim()
  } catch {
    return 'dev'
  }
}

const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')

/** Fills the BUILD line of public/sw.js: the files to keep offline, and a version that changes with any of them. */
export function fillWorker(source: string, files: Record<string, string | Buffer>): string {
  const list = Object.keys(files).sort().map((name) => [name === 'index.html' ? './' : name, sha256(files[name])])
  const version = sha256(source + JSON.stringify(list)).slice(0, 12)
  const line = /^const BUILD = .*$/m
  if (!line.test(source)) throw new Error('sw.js: BUILD line not found')
  return source.replace(line, () => `const BUILD = ${JSON.stringify({ version, files: list })}`)
}

function serviceWorker(): Plugin {
  return {
    name: 'service-worker',
    apply: 'build',
    // Everything, including public/, is in the output folder by now.
    writeBundle({ dir }) {
      const names = readdirSync(dir!, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile() && f.name !== 'sw.js' && !f.name.endsWith('.map'))
        .map((f) => join(f.parentPath, f.name).slice(dir!.length + 1).replaceAll('\\', '/'))
      const files = Object.fromEntries(names.map((name) => [name, readFileSync(join(dir!, name))]))
      const worker = join(dir!, 'sw.js')
      writeFileSync(worker, fillWorker(readFileSync(worker, 'utf8'), files))
    },
  }
}

export default defineConfig({
  base: '/finance-app/',
  plugins: [preact(), serviceWorker()],
  define: {
    __APP_VERSION__: JSON.stringify(commit()),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
  },
})
