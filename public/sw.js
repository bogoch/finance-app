// Offline app shell. Financial data never goes through here: only this app's own files are handled,
// requests to Google and GitHub are not intercepted.
//
// One worker = one version = one cache holding every built file. A new version installs next to the
// running one and waits; src/lib/updates.ts decides when it takes over.

// `npm run build` replaces this line in dist/sw.js: a version, and [url, sha256] for every built file.
const BUILD = { version: 'dev', files: [] }

const CACHE = `fa-${BUILD.version}`
const LEGACY_CACHE = 'fa-v1'
const SHELL = new URL('./', self.location).href
const PRECACHED = new Set(BUILD.files.map(([file]) => new URL(file, SHELL).href))
const NAVIGATION_TIMEOUT = 3000

// The origin is shared with other apps: only names this worker could have made are ours.
const ownCaches = async () => (await caches.keys()).filter((k) => k === LEGACY_CACHE || /^fa-[0-9a-f]{12}$/.test(k))
const inCache = async (name, url) => (await caches.open(name)).match(url, { ignoreVary: true })

async function sha256(body) {
  const digest = await crypto.subtle.digest('SHA-256', body)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// All or nothing: a missing file, or one from another deploy, fails the install. The version that
// is already working stays, and the browser tries again on the next open.
async function install() {
  const files = await Promise.all(
    BUILD.files.map(async ([file, hash]) => {
      const res = await fetch(new URL(file, SHELL).href, { cache: 'no-cache' })
      if (!res.ok || (await sha256(await res.clone().arrayBuffer())) !== hash) throw new Error(`precache: ${file}`)
      return [file, res]
    }),
  )
  try {
    const cache = await caches.open(CACHE)
    await Promise.all(files.map(([file, res]) => cache.put(new URL(file, SHELL).href, res)))
  } catch (e) {
    await caches.delete(CACHE)
    throw e
  }
}

// Keeps the version before this one: another tab may still run it and load its files later.
async function cleanUp() {
  const old = (await ownCaches()).filter((k) => k !== CACHE)
  const previous = old.filter((k) => k !== LEGACY_CACHE).at(-1)
  await Promise.all(old.filter((k) => k !== previous).map((k) => caches.delete(k)))
}

// Network first. The fresh page is used only once every script and style it needs is in the cache,
// within the timeout. Otherwise this version's own page opens, so page and files always match.
async function openShell() {
  try {
    const signal = AbortSignal.timeout(NAVIGATION_TIMEOUT)
    const page = await fetch(SHELL, { cache: 'no-cache', signal })
    const html = await page.clone().text()
    const urls = [...html.matchAll(/(?:src|href)="([^"]*\/assets\/[^"]+)"/g)].map((m) => new URL(m[1], SHELL).href)
    if (!page.ok || page.redirected || !urls.length) throw new Error('not the app')
    await Promise.all(
      urls.map(async (url) => {
        if (await inCache(CACHE, url)) return
        const res = await fetch(url, { signal })
        if (!res.ok) throw new Error(`missing: ${url}`)
        await (await caches.open(CACHE)).put(url, res)
      }),
    )
    return page
  } catch {
    return (await inCache(CACHE, SHELL)) ?? fetch(SHELL)
  }
}

// Names of files in assets/ contain a hash of their content, so a cached copy is always right.
async function openAsset(request) {
  for (const name of [CACHE, ...(await ownCaches())]) {
    const hit = await inCache(name, request.url)
    if (hit?.ok) return hit
  }
  const res = await fetch(request)
  if (res.ok) await (await caches.open(CACHE)).put(request.url, res.clone()).catch(() => {})
  return res
}

self.addEventListener('install', (e) => e.waitUntil(install()))
self.addEventListener('activate', (e) => e.waitUntil(cleanUp().then(() => self.clients.claim())))

self.addEventListener('message', (e) => {
  if (e.data?.type === 'SKIP_WAITING') self.skipWaiting()
  // "Is the page that is open, with these files, already my version?"
  if (e.data?.type === 'IS_CURRENT') e.ports[0].postMessage(e.data.files.every((url) => PRECACHED.has(url)))
})

self.addEventListener('fetch', (e) => {
  const { method, mode, url } = e.request
  if (method !== 'GET' || !url.startsWith(SHELL)) return
  const clean = url.split(/[?#]/)[0]
  if (mode === 'navigate') {
    if (clean === SHELL || clean === `${SHELL}index.html`) e.respondWith(openShell())
  } else if (clean.startsWith(`${SHELL}assets/`)) {
    e.respondWith(openAsset(e.request))
  } else if (PRECACHED.has(clean)) {
    e.respondWith(inCache(CACHE, clean).then((hit) => hit ?? fetch(e.request)))
  }
})
