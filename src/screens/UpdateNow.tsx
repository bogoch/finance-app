import { useEffect, useRef, useState } from 'preact/hooks'
import type { Ctx } from '../App.tsx'
import { checkRun, getGhToken, pendingRun, startScrape, forgetRun, nextAuto } from '../lib/github.ts'
import { load } from '../lib/store.ts'
import { Icon } from '../ui.tsx'

type Phase = 'idle' | 'running' | 'done' | 'error'

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export function UpdateNow({ ctx }: { ctx: Ctx }) {
  const [phase, setPhase] = useState<Phase>(pendingRun() ? 'running' : 'idle')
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
    const tick = setInterval(() => setElapsed((Date.now() - startedAt.current) / 1000), 1000)
    const poll = async () => {
      try {
        const run = await checkRun()
        if (!alive) return
        if (!run) {
          if (!pendingRun()) {
            setPhase('idle')
            return
          }
        } else if (run.status === 'completed') {
          setLink(run.url)
          if (run.conclusion === 'success') {
            const c = ctxRef.current
            const before = c.data.rows.length
            await c.run(async () => {
              const d = await load(c.sheetId)
              c.setData(d)
              const added = d.rows.length - before
              setMsg(added > 0 ? `עודכן. ${added} עסקאות חדשות.` : 'עודכן. אין עסקאות חדשות.')
            })
            setPhase('done')
          } else {
            setMsg(run.conclusion === 'cancelled' ? 'הסריקה בוטלה.' : 'הסריקה נכשלה. אפשר לנסות שוב בעוד כמה דקות.')
            setPhase('error')
          }
          return
        }
      } catch (e) {
        if (!alive) return
        setMsg((e as Error).message)
        setPhase('error')
        return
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

  const start = async () => {
    if (!getGhToken()) {
      ctx.go('settings')
      setTimeout(() => document.getElementById('update-now')?.scrollIntoView({ behavior: 'smooth' }), 100)
      return
    }
    setMsg(null)
    setLink(null)
    try {
      startedAt.current = Date.now()
      setElapsed(0)
      await startScrape()
      setPhase('running')
    } catch (e) {
      setMsg((e as Error).message)
      setPhase('error')
    }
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
        <button class="btn" onClick={start}>
          <Icon name="refresh" size={18} /> עדכן עכשיו
        </button>
      )}
      {msg && (
        <p class={`small ${phase === 'error' ? 'error' : 'muted'}`} role="status">
          {msg} {link && phase === 'error' && <a href={link} target="_blank" rel="noopener">פרטים ב-GitHub</a>}
        </p>
      )}
      <p class="muted small">עדכון אוטומטי פעמיים ביום. הבא בסביבות {next} (לפעמים מתעכב).</p>
    </div>
  )
}
