// Registers the service worker and offers new versions. The app never reloads by itself:
// a new version waits in the background until the user taps the bar or closes the app.

import { writesDone } from './store.ts'

const CHECK_EVERY = 30 * 60_000

/** Scripts and styles this page was opened with: they identify its version. */
const pageFiles = () =>
  [...document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>('script[src], link[rel=stylesheet]')]
    .map((el) => ('src' in el ? el.src : el.href))
    .filter((url) => url.startsWith(new URL(`${import.meta.env.BASE_URL}assets/`, location.href).href))

function isCurrent(worker: ServiceWorker): Promise<boolean> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = (e) => resolve(e.data === true)
    setTimeout(() => resolve(false), 3000)
    worker.postMessage({ type: 'IS_CURRENT', files: pageFiles() }, [port2])
  })
}

export async function startUpdates() {
  const sw = navigator.serviceWorker
  // Present and empty from the start, so screen readers announce the text when it is added.
  const status = document.createElement('div')
  status.setAttribute('role', 'status')
  document.body.append(status)

  let reloading = false
  const reload = async () => {
    if (reloading) return
    reloading = true
    await writesDone()
    location.reload()
  }

  let tapped = false
  let hadController = !!sw.controller
  sw.addEventListener('controllerchange', async () => {
    if (tapped) return reload()
    // Another tab switched to the new version. This one keeps working, and offers to follow.
    if (hadController && sw.controller && !(await isCurrent(sw.controller))) showBar()
    hadController = true
  })

  const reg = await sw.register(`${import.meta.env.BASE_URL}sw.js`)

  function showBar() {
    if (status.firstChild) return
    const bar = document.createElement('div')
    bar.className = 'update-bar'
    const text = document.createElement('span')
    text.textContent = 'יש גרסה חדשה'
    const button = document.createElement('button')
    button.className = 'btn primary'
    button.textContent = 'רענון'
    addEventListener('click', (e) => {
      if (e.target !== button) return
      e.stopPropagation()
      tapped = true
      button.disabled = true
      if (!reg.waiting) return reload()
      reg.waiting.postMessage({ type: 'SKIP_WAITING' })
      setTimeout(reload, 4000) // the switch normally takes a moment; don't leave the tap hanging
    }, true)
    bar.append(text, button)
    status.append(bar)
  }

  const onWaiting = async () => {
    const worker = reg.waiting
    if (!worker || !reg.active) return // nothing new, or the very first install
    // Opened online right after a deploy: the page is already the new version, so there is nothing to
    // offer. The worker takes over when the app is closed.
    if (!(await isCurrent(worker))) showBar()
  }
  const watch = (worker: ServiceWorker | null) =>
    worker?.addEventListener('statechange', () => { if (worker.state === 'installed') onWaiting() })

  watch(reg.installing)
  reg.addEventListener('updatefound', () => watch(reg.installing))
  onWaiting()

  // On a phone the app can stay in memory for days without a page load, so check when it comes back.
  let checked = Date.now()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - checked < CHECK_EVERY) return
    checked = Date.now()
    reg.update().catch(() => {})
  })
}
