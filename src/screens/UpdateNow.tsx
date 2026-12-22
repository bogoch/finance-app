import { useEffect, useRef, useState } from 'preact/hooks'
import type { Ctx } from '../App.tsx'
import { checkRun, getGhToken, pendingRun, startScrape, forgetRun, nextAuto } from '../lib/github.ts'
import { load } from '../lib/store.ts'
import { count } from '../lib/model.ts'
import { Icon } from '../ui.tsx'

// 'unloaded': the scrape succeeded but reading the new data from the sheet failed.
type Phase = 'idle' | 'starting' | 'running' | 'done' | 'error' | 'unloaded'

const MAX_FAILED_POLLS = 5
// The start request on its way. Outside the component, so leaving the screen and coming back can't start a second run.
let starting: Promise<void> | null = null

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export function UpdateNow({ ctx }: { ctx: Ctx }) {
  const [phase, setPhase] = useState<Phase>(starting ? 'starting' : pendingRun() ? 'running' : 'idle')
  const [msg, setMsg] = useState<string | null>(null)
  const [link, setLink] = useState<string | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const startedAt = useRef<number>(pendingRun()?.since ?? 0)
  const ctxRef = useRef(ctx)
  ctxRef.current = ctx

  // Follow a running scrape: poll GitHub every 8 seconds, tick the timer every second.
  useEffect(() => {
    if (phase !== 'running') return
    let alive = true
    let failed = 0
    const tick = setInterval(() => setElapsed((Date.now() - startedAt.current) / 1000), 1000)
    const poll = async () => {
      try {
        const run = await checkRun()
        if (!alive) return
        failed = 0
        if (!run) {
          if (!pendingRun()) {
            setPhase('idle')
            return
          }
        } else if (run.status === 'completed') {
          if (run.conclusion === 'success') {
            const c = ctxRef.current
            const before = c.data.rows.length
            let loaded = false
            await c.run(async () => {
              const d = await load(c.sheetId)
              c.setData(d)
              loaded = true
              const added = d.rows.length - before
              setMsg(added > 0 ? `עודכן. ${count(added, 'עסקה חדשה אחת', 'עסקאות חדשות')}.` : 'עודכן. אין עסקאות חדשות.')
            })
            if (!loaded) setMsg('הסריקה הצליחה, אבל הנתונים החדשים לא נטענו. נסה לרענן.')
            setPhase(loaded ? 'done' : 'unloaded')
          } else {
            setLink(run.url)
            setMsg(run.conclusion === 'cancelled' ? 'הסריקה בוטלה.' : 'הסריקה נכשלה. אפשר לנסות שוב בעוד כמה דקות.')
            setPhase('error')
          }
          return
        }
      } catch (e) {
        if (!alive) return
        // The run goes on at GitHub and stays pending, so following can resume later.
        if (++failed >= MAX_FAILED_POLLS) {
          setMsg(`${(e as Error).message} הסריקה ממשיכה ברקע.`)
          setPhase('error')
          return
        }
      }
      if (alive) timer = setTimeout(poll, 8000)
    }
    let timer = setTimeout(poll, 3000)
    return () => {
      alive = false
      clearInterval(tick)
      clearTimeout(timer)
    }
  }, [phase])

  const follow = () => {
    startedAt.current = pendingRun()?.since ?? Date.now()
    setMsg(null)
    setLink(null)
    setPhase('running')
  }

  const awaitStart = (p: Promise<void>) =>
    p.then(follow, (e) => {
      setMsg((e as Error).message)
      setPhase('error')
    })

  useEffect(() => {
    if (starting) awaitStart(starting)
    const on = () => { if (pendingRun()) follow() }
    addEventListener('online', on)
    return () => removeEventListener('online', on)
  }, [])

  // A later refresh brought the data in: the "not loaded" message is no longer true.
  useEffect(() => {
    if (phase !== 'unloaded') return
    setMsg(null)
    setPhase('idle')
  }, [ctx.data.rows])

  const start = () => {
    if (starting) return
    if (!getGhToken()) {
      ctx.go('settings')
      setTimeout(() => document.getElementById('update-now')?.scrollIntoView({ behavior: 'smooth' }), 100)
      return
    }
    if (pendingRun()) return follow() // still running at GitHub: don't start another
    setMsg(null)
    setLink(null)
    setElapsed(0)
    setPhase('starting')
    starting = startScrape().finally(() => (starting = null))
    awaitStart(starting)
  }

  const next = nextAuto().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })

  return (
    <div class="update-now">
      {phase === 'running' ? (
        <div class="update-progress" role="status">
          <span class="spin"><Icon name="refresh" size={18} /></span>
          <span>
            מושך נתונים מכרטיסי האשראי… <bdi dir="ltr">{clock(elapsed)}</bdi>
            <span class="muted small"> · בדרך כלל כ-3 דקות</span>
          </span>
          <button class="btn small ghost" onClick={() => { forgetRun(); setPhase('idle') }}>הפסק מעקב</button>
        </div>
      ) : (
        <button class="btn" disabled={phase === 'starting'} onClick={start}>
          <Icon name="refresh" size={18} /> {phase === 'starting' ? 'מפעיל...' : phase === 'error' && pendingRun() ? 'המשך מעקב' : 'עדכן עכשיו'}
        </button>
      )}
      {msg && (
        <p class={`small ${phase === 'error' || phase === 'unloaded' ? 'error' : 'muted'}`} role="status">
          {msg} {link && phase === 'error' && <a href={link} target="_blank" rel="noopener">פרטים ב-GitHub</a>}
        </p>
      )}
      <p class="muted small">עדכון אוטומטי פעמיים ביום. הבא בסביבות {next} (לפעמים מתעכב).</p>
    </div>
  )
}
