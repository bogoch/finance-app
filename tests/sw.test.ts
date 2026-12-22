import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { fillWorker } from '../vite.config.ts'

// Runs the real public/sw.js, filled like in a build, against small fakes of the browser APIs.
const ROOT = 'https://example.test/finance-app/'
const SOURCE = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
const html = (v: string) => `<script src="/finance-app/assets/index-${v}.js"></script>`
const build = (v: string): Record<string, string> => ({ 'index.html': html(v), [`assets/index-${v}.js`]: `js ${v}`, 'icon.svg': 'icon' })

function browser() {
  const stores = new Map<string, Map<string, Response>>()
  const caches = {
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map())
      const store = stores.get(name)!
      return { put: async (url: string, res: Response) => void store.set(url, res), match: async (url: string) => store.get(url)?.clone() }
    },
  }
  let online: Record<string, string> | null = {}
  const fetch = async (req: string | { url: string }) => {
    const url = typeof req === 'string' ? req : req.url
    if (!online) throw new TypeError('offline')
    const body = online[url.replace(ROOT, '') || 'index.html']
    return new Response(body ?? 'not found', { status: body === undefined ? 404 : 200 })
  }
  const worker = (files: Record<string, string>) => {
    const on: Record<string, (e: any) => void> = {}
    const self = { location: `${ROOT}sw.js`, addEventListener: (t: string, f: any) => (on[t] = f), clients: { claim: async () => {} } }
    vm.runInNewContext(fillWorker(SOURCE, files), { self, caches, fetch, URL, crypto, AbortSignal, Uint8Array })
    const run = async (type: string, extra = {}) => {
      let result: Promise<any> | undefined
      const keep = (p: Promise<any>) => (result = p)
      on[type]({ waitUntil: keep, respondWith: keep, ...extra })
      return result
    }
    return {
      install: () => run('install'),
      activate: () => run('activate'),
      get: async (path: string, mode = 'no-cors', method = 'GET') =>
        (await run('fetch', { request: { url: new URL(path, ROOT).href, mode, method } })) as Response | undefined,
    }
  }
  return { stores, worker, serve: (files: Record<string, string> | null) => (online = files) }
}

test('every built file gets into the worker, and the version follows their content', () => {
  const a = fillWorker(SOURCE, build('a'))
  assert.match(a, /^const BUILD = \{"version":"[0-9a-f]{12}"/m)
  for (const name of ['./', 'assets/index-a.js', 'icon.svg']) assert.ok(a.includes(`["${name}",`))
  assert.equal(a, fillWorker(SOURCE, build('a')))
  assert.notEqual(a, fillWorker(SOURCE, { ...build('a'), 'icon.svg': 'other' }))
  assert.throws(() => fillWorker('nothing to fill', build('a')))
})

test('after install the app opens offline', async () => {
  const b = browser()
  b.serve(build('a'))
  const w = b.worker(build('a'))
  await w.install()
  b.serve(null)
  assert.equal(await (await w.get('?from=icon', 'navigate'))!.text(), html('a'))
  assert.equal(await (await w.get('assets/index-a.js'))!.text(), 'js a')
})

test('install is all or nothing: a missing file or a file from another deploy leaves no cache', async () => {
  const b = browser()
  const { 'icon.svg': _, ...partial } = build('b')
  for (const online of [partial, { ...build('b'), 'index.html': html('a') }]) {
    b.serve(online)
    await assert.rejects(b.worker(build('b')).install())
    assert.equal(b.stores.size, 0)
  }
})

test('a new page is used only when its files arrived too', async () => {
  const b = browser()
  b.serve(build('a'))
  const w = b.worker(build('a'))
  await w.install()
  b.serve({ 'index.html': html('b') })
  assert.equal(await (await w.get('', 'navigate'))!.text(), html('a'))
  b.serve({ 'index.html': '<h1>Wi-Fi login</h1>' })
  assert.equal(await (await w.get('', 'navigate'))!.text(), html('a'))
  b.serve(build('b'))
  assert.equal(await (await w.get('', 'navigate'))!.text(), html('b'))
  b.serve(null)
  assert.equal(await (await w.get('assets/index-b.js'))!.text(), 'js b')
})

test('activate deletes only old caches of this app, and keeps the previous version for open tabs', async () => {
  const b = browser()
  for (const other of ['other-app', 'fa-other', 'fa-v1']) b.stores.set(other, new Map())
  for (const v of ['a', 'b', 'c']) {
    b.serve(build(v))
    const w = b.worker(build(v))
    await w.install()
    await w.activate()
  }
  const names = [...b.stores.keys()]
  assert.deepEqual(names.slice(0, 2), ['other-app', 'fa-other'])
  assert.equal(names.length, 4)
  const w = b.worker(build('c'))
  b.serve(null)
  assert.equal(await (await w.get('assets/index-b.js'))!.text(), 'js b')
})

test('errors are not cached; other sites, other apps and writes are not handled', async () => {
  const b = browser()
  b.serve(build('a'))
  const w = b.worker(build('a'))
  await w.install()
  const size = () => [...b.stores.values()].reduce((n, s) => n + s.size, 0)
  const before = size()
  assert.equal((await w.get('assets/gone.js'))!.status, 404)
  assert.equal(size(), before)
  assert.equal(await w.get('https://sheets.googleapis.com/v4/spreadsheets/x'), undefined)
  assert.equal(await w.get('https://api.github.com/repos'), undefined)
  assert.equal(await w.get('/other-app/', 'navigate'), undefined)
  assert.equal(await w.get('icon.svg', 'cors', 'POST'), undefined)
})
