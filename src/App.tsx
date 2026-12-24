import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { scrollMemory } from './lib/scroll.ts'
import { signIn, signOut, storedToken, tokenMinutesLeft, hasHint, AuthError, parseSheetId } from './lib/google.ts'
import { cached, getSheetId, setSheetId, clearAll, guessesFull, load, saveGuesses, saveRecurring, txsOf, withRecurring, type Data } from './lib/store.ts'
import { BATCH, askMerchants, unknownMerchants } from './lib/merchants.ts'
import { OTHER, count } from './lib/model.ts'
import { Home } from './screens/Home.tsx'
import { Transactions } from './screens/Transactions.tsx'
import { Months } from './screens/Months.tsx'
import { SettingsScreen } from './screens/Settings.tsx'
import { Recurring } from './screens/Recurring.tsx'
import { Forward } from './screens/Forward.tsx'
import { City } from './screens/City.tsx'
import { Ask } from './screens/Ask.tsx'
import { errorText, Icon, skipDeadSheetEntry } from './ui.tsx'

type Route = 'home' | 'tx' | 'months' | 'recurring' | 'forward' | 'city' | 'ask' | 'settings'
const routeFromHash = (): Route => {
  const h = location.hash.replace('#/', '')
  return (['tx', 'months', 'recurring', 'forward', 'city', 'ask', 'settings'] as const).includes(h as any) ? (h as Route) : 'home'
}

/** A short message at the bottom. With undo it stays longer and offers "ביטול", then says `undone`. */
export type Toast = { text: string; undo?: () => Promise<void>; undone?: string; busy?: boolean }

export type Ctx = {
  sheetId: string
  data: Data
  setData: (d: Data) => void
  /** Runs a job and shows its error, if any. Resolves to whether it succeeded. */
  run: (fn: () => Promise<void>) => Promise<boolean>
  toast: (t: Toast | null | ((now: Toast | null) => Toast | null)) => void
  /** Says whether a merchant is a monthly charge. Shows at once; goes back and throws if the save fails. */
  setRecurring: (merchant: string, recurring: boolean) => Promise<void>
  go: (r: Route, query?: string, month?: string) => void
  /** Asking Claude about new merchants: running now, or why the last try failed. */
  claude: { busy: boolean; error: string | null }
}

export function App() {
  const [sheetId, setSid] = useState(getSheetId())
  const [data, setData] = useState<Data | null>(cached())
  const [route, setRoute] = useState<Route>(routeFromHash())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<Toast | null>(null)
  const [needAuth, setNeedAuth] = useState(!storedToken())
  const [txQuery, setTxQuery] = useState('')
  const [txMonth, setTxMonth] = useState('')
  const running = useRef(0)
  const busyRef = useRef(false)
  busyRef.current = busy
  const dataRef = useRef(data)
  dataRef.current = data

  // Filters passed by go() (e.g. tapping a category) apply once; plain tab taps show everything.
  const viaGo = useRef(false)
  const pendingScroll = useRef<number | null>(null)
  useEffect(() => {
    // A new screen starts at the top; going back returns to the same spot.
    history.scrollRestoration = 'manual'
    const memory = scrollMemory()
    const visit = () => {
      const { key, y } = memory.visit(history.state?.scroll, scrollY)
      history.replaceState({ ...history.state, scroll: key }, '')
      return y
    }
    visit()
    const on = () => {
      pendingScroll.current = visit()
      if (!viaGo.current) {
        setTxQuery('')
        setTxMonth('')
      }
      viaGo.current = false
      setRoute(routeFromHash())
    }
    addEventListener('hashchange', on)
    addEventListener('popstate', skipDeadSheetEntry)
    skipDeadSheetEntry()
    return () => {
      removeEventListener('hashchange', on)
      removeEventListener('popstate', skipDeadSheetEntry)
    }
  }, [])

  // After the new screen is in the page, so it is tall enough to scroll.
  useLayoutEffect(() => {
    if (pendingScroll.current === null) return
    scrollTo(0, pendingScroll.current)
    pendingScroll.current = null
  }, [route])

  useEffect(() => {
    if (!toast || toast.busy) return
    const t = setTimeout(() => setToast(null), toast.undo ? 6000 : 2500)
    return () => clearTimeout(t)
  }, [toast])

  const undo = async (t: Toast) => {
    const busyToast = { text: 'מבטל...', busy: true }
    setToast(busyToast)
    const ok = await run(t.undo!)
    // A newer message stays. After a failure the undo is offered again.
    setToast((now) => (now === busyToast ? (ok ? { text: t.undone ?? 'הסיווג בוטל' } : { ...t }) : now))
  }

  const run = async (fn: () => Promise<void>) => {
    running.current++
    setBusy(true)
    setError(null)
    try {
      await fn()
      return true
    } catch (e) {
      if (e instanceof AuthError) setNeedAuth(true)
      setError(errorText(e))
      return false
    } finally {
      if (--running.current === 0) setBusy(false)
    }
  }

  // Choices still on their way to the sheet, on top of the saved data. Dropping one is the rollback.
  const [pending, setPending] = useState<{ merchant: string; recurring: boolean }[]>([])
  const shown = useMemo(
    () => data && pending.length ? { ...data, settings: pending.reduce((s, p) => withRecurring(s, p.merchant, p.recurring), data.settings) } : data,
    [data, pending],
  )
  const setRecurring = async (merchant: string, recurring: boolean) => {
    const choice = { merchant, recurring }
    setPending((list) => [...list, choice])
    try {
      setData(await saveRecurring(sheetId!, dataRef.current!, merchant, recurring))
    } finally {
      setPending((list) => list.filter((p) => p !== choice))
    }
  }

  const refresh = (id = sheetId) =>
    run(async () => {
      if (!id) return
      if (!storedToken()) {
        await signIn()
        silentFailed.current = false
        setNeedAuth(false)
      }
      const d = await load(id)
      setData(d)
      void identify(id, d)
    })

  // New merchants are sent to Claude behind the scenes, after a refresh. A failure only shows in the settings,
  // and the next refresh tries again, but not within 10 minutes.
  const [claude, setClaude] = useState<Ctx['claude']>({ busy: false, error: null })
  const asking = useRef(false)
  const failedAt = useRef(0)
  const identify = async (id: string, d: Data) => {
    if (asking.current || Date.now() - failedAt.current < 10 * 60_000 || guessesFull(d.settings)) return
    const names = unknownMerchants(d, txsOf(d)).slice(0, BATCH * 5)
    if (!names.length) return
    asking.current = true
    setClaude({ busy: true, error: null })
    let placed = 0
    let error: string | null = null
    try {
      for (let i = 0; i < names.length; i += BATCH) {
        const found = await askMerchants(names.slice(i, i + BATCH), d.settings.categories)
        setData(await saveGuesses(id, d, found))
        placed += Object.values(found).filter(([category, kind]) => category !== OTHER || kind !== 'tower').length
      }
    } catch (e) {
      console.error(e)
      failedAt.current = Date.now()
      error = (e as Error).message
    }
    asking.current = false
    setClaude({ busy: false, error })
    if (placed) setToast((now) => now ?? { text: `Claude זיהה ${count(placed, 'בית עסק אחד', 'בתי עסק')}` })
  }

  // Google tokens last an hour and a browser app gets no refresh token. Renew on the first tap
  // after the token ran out (or in its last 10 minutes): a quick popup with no account picker that
  // closes by itself. If Google needs the user (consent expired, other account), the banner asks.
  const silentFailed = useRef(false)
  const [, rerender] = useState(0)
  useEffect(() => {
    const on = () => {
      if (!sheetId || silentFailed.current || !hasHint()) return
      const left = tokenMinutesLeft()
      if (left > 10) return
      const wasExpired = left < 1
      signIn({ silent: true }).then(
        () => {
          setNeedAuth(false)
          setError(null)
          if (wasExpired) refreshRef.current()
        },
        () => {
          silentFailed.current = true
          setNeedAuth(true)
          rerender((n) => n + 1)
        },
      )
    }
    document.addEventListener('click', on, true)
    return () => document.removeEventListener('click', on, true)
  }, [sheetId])
  const canRenewSilently = () => !silentFailed.current && hasHint()

  // Load fresh data on open when we already have a valid token.
  useEffect(() => {
    if (sheetId && storedToken() && navigator.onLine) refresh()
  }, [])

  // Refresh when the app comes back to the foreground and the data is more than 5 minutes old.
  useEffect(() => {
    const on = () => {
      if (document.visibilityState !== 'visible' || !sheetId || busyRef.current || !navigator.onLine) return
      if (!storedToken()) {
        setNeedAuth(true)
        return
      }
      const age = Date.now() - (dataRef.current?.loadedAt ?? 0)
      if (age > 5 * 60_000) refreshRef.current()
    }
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [sheetId])

  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const up = () => setOnline(true)
    const down = () => setOnline(false)
    addEventListener('online', up)
    addEventListener('offline', down)
    return () => {
      removeEventListener('online', up)
      removeEventListener('offline', down)
    }
  }, [])

  const refreshRef = useRef(refresh)
  refreshRef.current = refresh
  const [hidden, setHidden] = useState(localStorage.getItem('fa.hide') === '1')
  useEffect(() => { document.body.classList.toggle('hide-money', hidden) }, [hidden])
  const toggleHidden = () => {
    localStorage.setItem('fa.hide', hidden ? '0' : '1')
    setHidden(!hidden)
  }

  const pull = usePullToRefresh(() => { if (!busyRef.current) refreshRef.current() })

  const go = (r: Route, query = '', month = '') => {
    setTxQuery(query)
    setTxMonth(month)
    const target = r === 'home' ? '#/' : `#/${r}`
    viaGo.current = location.hash !== target
    location.hash = target
  }

  if (!sheetId) {
    return (
      <Setup
        onDone={(id) => {
          setSheetId(id)
          setSid(id)
          refresh(id)
        }}
        busy={busy}
        error={error}
      />
    )
  }

  if (!shown) {
    return (
      <div class="center-screen">
        <div class="logo-badge"><Icon name="wallet" /></div>
        <h1>הכסף שלי</h1>
        <p class="muted">מתחבר לגיליון של moneyman</p>
        {error && <p class="error">{error}</p>}
        <button class="btn primary big" disabled={busy} onClick={() => refresh()}>
          {busy ? 'טוען...' : 'התחברות עם Google'}
        </button>
        <button class="btn link" onClick={() => { clearAll(); setSid(null) }}>החלפת גיליון</button>
      </div>
    )
  }

  const ctx: Ctx = { sheetId, data: shown, setData, run, toast: setToast, setRecurring, go, claude }

  return (
    <div class="shell">
      <header class="topbar">
        <h1>{{ home: 'הכסף שלי', tx: 'עסקאות', months: 'השוואה בין חודשים', recurring: 'חיובים קבועים', forward: 'הכסף הפנוי', city: 'העיר שלך', ask: 'שאלות על ההוצאות', settings: 'הגדרות' }[route]}</h1>
        <span class="top-actions">
          <button class="icon-btn" aria-label={hidden ? 'הצגת סכומים' : 'הסתרת סכומים'} aria-pressed={hidden} onClick={toggleHidden}>
            <Icon name={hidden ? 'eyeoff' : 'eye'} />
          </button>
          <button class={`icon-btn ${busy ? 'spin' : ''}`} aria-label="רענון" disabled={busy} onClick={() => refresh()}>
            <Icon name="refresh" />
          </button>
        </span>
      </header>
      <div class="pull" style={{ blockSize: `${pull}px`, opacity: Math.min(pull / 70, 1) }} aria-hidden="true">
        <span class={pull >= 70 ? 'ready' : ''}><Icon name="refresh" size={20} /></span>
      </div>
      {!online && <div class="banner">אין חיבור לאינטרנט. מוצגים הנתונים מהפעם הקודמת.</div>}
      {online && needAuth && (
        <div class="banner">
          <span>{canRenewSilently() ? 'מציג נתונים מהפעם הקודמת. נגיעה במסך תרענן.' : 'ההתחברות פגה. הנתונים המוצגים מהפעם הקודמת.'}</span>
          <button class="btn small" onClick={() => { if (!canRenewSilently()) refresh() }}>{canRenewSilently() ? 'רענן' : 'התחבר'}</button>
        </div>
      )}
      <main class="content">
        <Screen route={route} ctx={ctx} txQuery={txQuery} txMonth={txMonth} />
      </main>
      <nav class="tabbar">
        {(
          [
            ['home', 'בית', 'home'],
            ['tx', 'עסקאות', 'list'],
            ['months', 'חודשים', 'chart'],
            ['recurring', 'קבועים', 'repeat'],
            ['settings', 'הגדרות', 'gear'],
          ] as const
        ).map(([r, label, icon]) => (
          <a href={r === 'home' ? '#/' : `#/${r}`} class={route === r || (r === 'recurring' && route === 'forward') ? 'active' : ''} aria-current={route === r ? 'page' : undefined}>
            <Icon name={icon} />
            <span>{label}</span>
          </a>
        ))}
      </nav>
      {error && (
        <div class="toast error-toast" role="alert">
          <Icon name="alert" size={20} />
          <span>{error}</span>
          <button class="icon-btn" aria-label="סגירת ההודעה" onClick={() => setError(null)}><Icon name="close" size={18} /></button>
        </div>
      )}
      <div role="status">
        {toast && (
          <div class="toast low-toast">
            <span>{toast.text}</span>
            {toast.undo && <button onClick={() => undo(toast)}>ביטול</button>}
          </div>
        )}
      </div>
      <SignOutHook onSignOut={() => { signOut(); setNeedAuth(true) }} />
    </div>
  )
}

function Screen({ route, ctx, txQuery, txMonth }: { route: Route; ctx: Ctx; txQuery: string; txMonth: string }) {
  const txs = useMemo(() => txsOf(ctx.data), [ctx.data])
  if (route === 'tx') return <Transactions ctx={ctx} txs={txs} initialCategory={txQuery} initialMonth={txMonth} />
  if (route === 'months') return <Months txs={txs} ctx={ctx} />
  if (route === 'recurring') return <Recurring ctx={ctx} txs={txs} />
  if (route === 'forward') return <Forward txs={txs} budget={ctx.data.settings.budget} />
  if (route === 'city') return <City ctx={ctx} txs={txs} />
  if (route === 'ask') return <Ask ctx={ctx} txs={txs} />
  if (route === 'settings') return <SettingsScreen ctx={ctx} txs={txs} />
  return <Home ctx={ctx} txs={txs} />
}

// Lets the settings screen ask for sign-out without prop drilling.
function SignOutHook({ onSignOut }: { onSignOut: () => void }) {
  useEffect(() => {
    const on = () => onSignOut()
    addEventListener('fa:signout', on)
    return () => removeEventListener('fa:signout', on)
  }, [])
  return null
}

function Setup({ onDone, busy, error }: { onDone: (id: string) => void; busy: boolean; error: string | null }) {
  const [link, setLink] = useState('')
  const id = parseSheetId(link)
  return (
    <div class="center-screen">
      <div class="logo-badge"><Icon name="wallet" /></div>
      <h1>הכסף שלי</h1>
      <p class="muted">הדבק את הקישור לגיליון Google Sheets של moneyman. הקישור נשמר רק בטלפון הזה.</p>
      <label class="field">
        <span>קישור לגיליון</span>
        <input dir="ltr" inputMode="url" placeholder="https://docs.google.com/spreadsheets/d/..." value={link} onInput={(e) => setLink((e.target as HTMLInputElement).value)} />
      </label>
      {link && !id && <p class="error">זה לא נראה כמו קישור לגיליון Google Sheets.</p>}
      {error && <p class="error">{error}</p>}
      <button class="btn primary big" disabled={!id || busy} onClick={() => id && onDone(id)}>
        {busy ? 'מתחבר...' : 'המשך והתחברות עם Google'}
      </button>
    </div>
  )
}

/** Pull down from the top of the page to refresh. Returns the current pull distance in px. */
function usePullToRefresh(onRefresh: () => void): number {
  const [dist, setDist] = useState(0)
  useEffect(() => {
    let startY: number | null = null
    let d = 0
    const start = (e: TouchEvent) => {
      startY = scrollY <= 0 && !document.querySelector('.sheet, .city') ? e.touches[0].clientY : null
    }
    const move = (e: TouchEvent) => {
      if (startY === null) return
      d = Math.max(0, Math.min(110, (e.touches[0].clientY - startY) * 0.5))
      setDist(d)
    }
    const end = () => {
      if (startY !== null && d >= 70) onRefresh()
      startY = null
      d = 0
      setDist(0)
    }
    addEventListener('touchstart', start, { passive: true })
    addEventListener('touchmove', move, { passive: true })
    addEventListener('touchend', end)
    return () => {
      removeEventListener('touchstart', start)
      removeEventListener('touchmove', move)
      removeEventListener('touchend', end)
    }
  }, [])
  return dist
}
