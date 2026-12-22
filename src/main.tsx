import { render } from 'preact'
import './index.css'
import { App } from './App.tsx'
import { preloadGis } from './lib/google.ts'
import { startUpdates } from './lib/updates.ts'

if (navigator.onLine) setTimeout(preloadGis, 300)

// Keep Chrome's install prompt so Settings can offer an "install" button.
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  ;(window as any).__installPrompt = e
  dispatchEvent(new Event('fa:installable'))
})

// Before the first render: a version that fails to start can still be replaced by the next one.
if ('serviceWorker' in navigator && import.meta.env.PROD) startUpdates().catch(() => {})

render(<App />, document.getElementById('app')!)
