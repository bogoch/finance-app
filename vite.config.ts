import { execSync } from 'node:child_process'
import preact from '@preact/preset-vite'
import { defineConfig } from 'vite'

// Visible version: short commit + build date, shown at the bottom of Settings.
function commit(): string {
  try {
    return execSync('git rev-parse --short HEAD').toString().trim()
  } catch {
    return 'dev'
  }
}

export default defineConfig({
  base: '/finance-app/',
  plugins: [preact()],
  define: {
    __APP_VERSION__: JSON.stringify(commit()),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
  },
})
