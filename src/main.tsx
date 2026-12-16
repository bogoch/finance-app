import { render } from 'preact'
import '@fontsource-variable/noto-sans-hebrew'
import './index.css'
import { App } from './App.tsx'
import { preloadGis } from './lib/google.ts'

if (navigator.onLine) setTimeout(preloadGis, 300)

// Keep Chrome's install prompt so Settings can offer an "install" button.
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  ;(window as any).__installPrompt = e
  dispatchEvent(new Event('fa:installable'))
})

render(<App />, document.getElementById('app')!)

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {})
}
