import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Ctx } from '../App.tsx'
import type { CityScene } from '../city/scene.ts'
import { LIT_DAYS, SMALL, at, buildCity, dateAt, perMonth, quietDays, type Building, type City as Model } from '../lib/city.ts'
import { KINDS, isKind, type Kind } from '../lib/kinds.ts'
import { count, monthKey, type Tx } from '../lib/model.ts'
import { saveKind } from '../lib/store.ts'
import { Icon, Money, Name, Total, catColor, monthName, todayIso } from '../ui.tsx'
import { merchantQuery } from './Transactions.tsx'

const longDate = (iso: string) => `${Number(iso.slice(8))} ב${monthName(monthKey(iso))}`
const WARM = ['#e6cfa6', '#7795ab', '#a58bb5', '#c98f6b', '#8fae8b', '#d3b45c', '#b77f8c', '#6fa3a0']

/** The colour the category has everywhere in the app. The ones that share a grey there get their own here. */
const districtColor = (name: string, i: number, cats: string[]) => {
  const c = catColor(name, cats)
  return name === SMALL || c === '#8a94a6' ? WARM[i % WARM.length] : c
}

// Coming back from the transactions of a building returns to the same day and building.
let left: { day: number; days: number; night: boolean; playing: boolean; id: string | null } | null = null

export function City({ ctx, txs }: { ctx: Ctx; txs: Tx[] }) {
  const today = todayIso()
  // A refresh that brought nothing new keeps the same city; one that did starts a new scene.
  const kept = useRef<{ city: Model | null; text: string; n: number }>({ city: null, text: '', n: 0 })
  const city = useMemo(() => {
    const next = buildCity(txs, today)
    const text = JSON.stringify(next)
    if (text !== kept.current.text) kept.current = { city: next, text, n: kept.current.n + 1 }
    return kept.current.city
  }, [txs, today])
  const cats = ctx.data.settings.categories
  if (!city) {
    return (
      <section class="card">
        <h2>העיר עוד ריקה</h2>
        <p class="muted">היא תיבנה לבד מהעסקאות הראשונות שלך.</p>
      </section>
    )
  }
  return <Live key={kept.current.n} city={city} cats={cats} ctx={ctx} />
}

function Live({ city, cats, ctx }: { city: Model; cats: string[]; ctx: Ctx }) {
  const end = city.days - 1
  const still = useMemo(() => matchMedia('(prefers-reduced-motion: reduce)').matches, [])
  const back = useMemo(() => (left?.days === city.days ? left : null), [])
  const [day, setDay] = useState(back ? back.day : still ? end : 0)
  const [playing, setPlaying] = useState(back ? back.playing : !still)
  const [night, setNight] = useState(left?.night ?? true)
  const [chosen, setChosen] = useState(() => (back?.id ? city.buildings.findIndex((b) => b.id === back.id) : -1))
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [attempt, setAttempt] = useState(0)
  const canvas = useRef<HTMLCanvasElement>(null)
  const labels = useRef<HTMLDivElement>(null)
  const tag = useRef<HTMLDivElement>(null)
  const scene = useRef<CityScene | null>(null)
  // A pick shows at once and goes back if it can't be saved.
  const [picked, setPicked] = useState<Record<string, Kind>>({})
  const saved = ctx.data.settings.buildingKinds
  const kinds = useMemo(() => city.buildings.map((b): Kind => {
    const own = b.merchant === null ? null : picked[b.merchant] ?? saved[b.merchant]
    return isKind(own) ? own : b.guess
  }), [city, picked, saved])
  const pick = async (b: Building, kind: Kind) => {
    setPicked((p) => ({ ...p, [b.merchant!]: kind }))
    await ctx.run(async () => ctx.setData(await saveKind(ctx.sheetId, ctx.data, b.merchant!, kind === b.guess ? null : kind)))
    setPicked(({ [b.merchant!]: now, ...others }) => (now === kind ? others : { ...others, ...(now && { [b.merchant!]: now }) }))
  }
  const colors = useMemo(() => city.districts.map((d, i) => districtColor(d.name, i, cats)), [city, cats])

  useEffect(() => {
    let gone = false
    let made: CityScene | null = null
    setState('loading')
    import('../city/scene.ts').then(({ createCity }) => {
      if (gone) return
      made = createCity(city, {
        canvas: canvas.current!, labels: [...labels.current!.children].slice(0, city.districts.length) as HTMLElement[], tag: tag.current!, colors, kinds, night, still,
        onPick: setChosen, onLost: () => setState('failed'),
      })
      scene.current = made
      setState('ready')
    }).catch((e) => { console.error(e); if (!gone) setState('failed') })
    return () => { gone = true; made?.destroy(); scene.current = null }
  }, [city, attempt])

  // The clock starts once there is something to see. Short histories play faster, a full year takes 20 seconds.
  const running = playing && state === 'ready'
  const clock = useRef(0)
  useEffect(() => {
    if (!running) return
    const perMs = city.days / Math.min(20000, Math.max(5000, city.days * 70))
    let last = 0, exact = day
    const tick = (ms: number) => {
      exact = Math.min(end, exact + (last ? Math.min(100, ms - last) : 0) * perMs)
      last = ms
      setDay(Math.floor(exact))
      if (exact >= end) setPlaying(false)
      else clock.current = requestAnimationFrame(tick)
    }
    clock.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(clock.current)
  }, [running])

  useLayoutEffect(() => scene.current?.setDay(day, playing), [day, playing, state])
  useLayoutEffect(() => scene.current?.setNight(night), [night, state])
  const built = useRef(kinds)
  useLayoutEffect(() => {
    if (built.current === kinds) return
    built.current = kinds
    scene.current?.setKinds(kinds)
  }, [kinds])
  useLayoutEffect(() => scene.current?.select(chosen), [chosen, state, kinds])
  useEffect(() => { left = { day, days: city.days, night, playing, id: chosen < 0 ? null : city.buildings[chosen].id } }, [day, night, playing, chosen])

  const totals = useMemo(() => {
    const t = city.districts.map(() => 0)
    for (const b of city.buildings) t[b.district] += at(b, day).total
    return t
  }, [city, day])
  const opened = useNews(city, day, playing)
  // Stops at once: a tick that is already waiting would move the slider back from under the finger.
  const jump = (to: number) => { cancelAnimationFrame(clock.current); setPlaying(false); setDay(to) }
  const play = () => {
    if (!playing && day >= end) setDay(0)
    setPlaying(!playing)
  }
  const close = () => { setChosen(-1); canvas.current?.focus({ preventScroll: true }) }
  const remains = city.saved?.[day]
  const months = [0, 0.25, 0.5, 0.75].map((f) => monthName(monthKey(dateAt(city.start, Math.round(end * f)))))

  return (
    <div class={`city ${night ? 'night' : ''}`} onKeyDown={(e) => { if (e.key === 'Escape' && chosen >= 0) close() }}>
      <canvas ref={canvas} key={attempt} tabIndex={0} role="img" aria-label="העיר בתלת ממד. גרירה מסובבת, צביטה מקרבת, נגיעה בבניין פותחת פרטים. אפשר גם לבחור בניין מהרשימה." />
      <div class="city-labels" ref={labels} aria-hidden="true">
        {city.districts.map((d, i) => <div data-empty={totals[i] > 0 ? undefined : '1'}>{d.name} <Total value={Math.round(totals[i])} /></div>)}
        <div class="chosen" ref={tag} hidden={chosen < 0} style={{ direction: chosen >= 0 && /^[a-z]/i.test(city.buildings[chosen].name) ? 'ltr' : 'rtl' }}>{chosen >= 0 && <Name>{city.buildings[chosen].name}</Name>}</div>
      </div>

      <header class="city-top">
        <a class="city-round" href="#/" aria-label="חזרה לבית"><Icon name="back" /></a>
        <div class="city-sum" hidden={chosen >= 0}>
          <h1>העיר שלך</h1>
          <p class="city-big"><Total value={Math.round(city.spent[day])} /></p>
          <p class="city-soft">{day === end ? `הוצאת מאז ${longDate(city.start)}` : `עד ${longDate(dateAt(city.start, day))}`}</p>
          {opened && <p class="city-news">נפתח בניין חדש: <Name>{opened}</Name></p>}
        </div>
        <button class="city-round" aria-label={night ? 'מעבר ליום' : 'מעבר ללילה'} onClick={() => setNight(!night)}><Icon name={night ? 'sun' : 'moon'} /></button>
      </header>

      {state === 'loading' && <p class="city-state" role="status">בונה את העיר...</p>}
      {state === 'failed' && (
        <div class="city-state" role="alert">
          <p>לא הצלחתי להציג את העיר בתלת ממד.</p>
          <button class="btn primary" onClick={() => setAttempt(attempt + 1)}>לנסות שוב</button>
        </div>
      )}

      {chosen >= 0 ? (
        <Details key={chosen} city={city} b={city.buildings[chosen]} day={day} color={colors[city.buildings[chosen].district]} onClose={close} ctx={ctx} kind={kinds[chosen]} onKind={(k) => pick(city.buildings[chosen], k)} />
      ) : (
        <section class="city-panel" aria-label="ציר הזמן">
          <div class="city-row">
            <button class="city-round main" aria-label={playing ? 'עצירה' : 'הרצת השנה'} onClick={play}><Icon name={playing ? 'pause' : 'play'} /></button>
            <div class="city-time">
              <input type="range" min={0} max={end} value={day} aria-label="תאריך" aria-valuetext={longDate(dateAt(city.start, day))} onInput={(e) => jump(Number(e.currentTarget.value))} />
              <div class="city-ticks" aria-hidden="true">{(city.days > 150 ? months : months.slice(0, 1)).map((m) => <span>{m}</span>)}<span>היום</span></div>
            </div>
          </div>
          <div class="city-row city-foot">
            <p>
              {remains === undefined ? <>הפארק מחכה ל<a href="#/settings">קובץ בנק</a></>
                : remains >= 0 ? <>בפארק: נשארו <Money value={Math.round(remains)} /></>
                : <>הפארק ריק: חסרים <Money value={Math.round(-remains)} /></>}
            </p>
            <select aria-label="מעבר לבניין" value="" onChange={(e) => { if (e.currentTarget.value) setChosen(Number(e.currentTarget.value)) }}>
              <option value="">לבחור בניין</option>
              {city.districts.map((d, i) => (
                <optgroup label={d.name}>{city.buildings.map((b, k) => b.district === i && <option value={k}>{b.name}</option>)}</optgroup>
              ))}
            </select>
          </div>
          <details class="city-help">
            <summary>מה רואים כאן?</summary>
            <p>כל בניין הוא בית עסק, וככל שהוצאת שם יותר הוא גדול יותר. כל שכונה היא קטגוריה.</p>
            <p>סוג הבניין נקבע לפי השם או הקטגוריה. לא מתאים? נוגעים בבניין ובוחרים סוג אחר.</p>
            <p>חלונות דולקים: היה חיוב ב-{LIT_DAYS} הימים האחרונים. אור אדום למעלה: חיוב שיורד כל חודש.</p>
            <p>{city.saved ? <>הפארק הוא הכסף שנשאר לך: עץ לכל <Money value={city.treeValue} />, לפי קובץ הבנק עד {longDate(city.savedTo)}.</> : 'הפארק הוא הכסף שנשאר לך. הוא יגדל כשיהיה קובץ בנק עם ההכנסות.'}</p>
          </details>
        </section>
      )}
    </div>
  )
}

/** While the year plays: the name of a merchant that just opened, for a moment. The first month is skipped, everything opens there. */
function useNews(city: Model, day: number, playing: boolean): string | null {
  const [name, setName] = useState<string | null>(null)
  const shown = useRef(0)
  useEffect(() => {
    if (!playing || day < 31) { setName(null); return }
    if (Date.now() - shown.current < 1500) return
    const b = city.buildings.find((x) => x.merchant && x.charges[0].day <= day && x.charges[0].day > day - 6)
    if (b) shown.current = Date.now()
    setName(b?.name ?? null)
  }, [day, playing])
  return name
}

const KIND_LIST = Object.entries(KINDS).sort((a, b) => a[1].localeCompare(b[1], 'he'))

function Details({ city, b, day, color, onClose, ctx, kind, onKind }: { city: Model; b: Building; day: number; color: string; onClose: () => void; ctx: Ctx; kind: Kind; onKind: (k: Kind) => void }) {
  const now = at(b, day)
  const months = perMonth(city, b, day)
  const top = Math.max(1, ...months.map((m) => m.total))
  const rank = city.buildings.filter((x) => at(x, day).total > now.total).length + 1
  const quiet = quietDays(city, b, day, now)
  const closer = useRef<HTMLButtonElement>(null)
  useEffect(() => closer.current?.focus({ preventScroll: true }), [])
  return (
    <section class="city-panel city-card" aria-label={b.name}>
      <button class="city-round" ref={closer} aria-label="סגירה" onClick={onClose}><Icon name="close" /></button>
      <p class="city-soft"><i class="dot" style={{ background: color }} />{b.category}</p>
      <h2><Name>{b.name}</Name></h2>
      <p class="city-big"><Total value={Math.round(now.total)} /></p>
      <p class="city-soft">
        {now.count === 0 ? 'הבניין הזה עוד לא נבנה בתאריך הזה.' : <>{count(now.count, 'עסקה אחת', 'עסקאות')}. האחרונה ב-{longDate(dateAt(city.start, now.last))}.</>}
      </p>
      <div class="city-bars" aria-hidden="true">
        {months.map((m) => <span><i style={{ blockSize: `${(Math.max(0, m.total) / top) * 44}px`, background: color }} />{Number(m.month.slice(5))}</span>)}
      </div>
      {now.count > 0 && (
        <p class="city-note">
          {quiet > LIT_DAYS ? `החלונות כבויים: אין כאן חיובים כבר ${quiet} ימים.` : b.monthly ? 'האור האדום למעלה: חיוב שיורד כל חודש.' : rank === 1 ? 'הבניין הכי גדול בעיר.' : rank <= 10 ? `מקום ${rank} בגודל בעיר.` : ''}
        </p>
      )}
      {b.merchant !== null && (
        <div class="city-row city-foot">
          <button class="city-link" onClick={() => ctx.go('tx', merchantQuery(b.merchant!))}>לכל העסקאות כאן</button>
          <select aria-label="סוג הבניין" value={kind} onChange={(e) => onKind(e.currentTarget.value as Kind)}>
            {KIND_LIST.map(([k, name]) => <option value={k}>{name}</option>)}
          </select>
        </div>
      )}
    </section>
  )
}

/** The way in from the home screen: the real skyline, with the biggest merchants as buildings. */
export function CityCard({ txs, today }: { txs: Tx[]; today: string }) {
  const sky = useMemo(() => {
    const c = buildCity(txs, today)
    if (!c) return null
    const top = [...c.buildings].sort((a, b) => b.peak - a.peak).slice(0, 8)
    // Tallest in the middle, the rest to both sides
    const line: Building[] = []
    top.forEach((b, i) => (i % 2 ? line.push(b) : line.unshift(b)))
    return line.map((b) => ({ h: 10 + 52 * Math.sqrt(b.peak / top[0].peak), w: 9 + 9 * (b.peak / top[0].peak) ** 0.25 }))
  }, [txs, today])
  if (!sky) return null
  const width = sky.reduce((s, b) => s + b.w + 3, 0)
  let x = 150 - width
  return (
    <a class="city-entry" href="#/city">
      <span><b>העיר שלך</b><span>השנה שלך כעיר שנבנית מול העיניים</span></span>
      <svg viewBox="0 0 150 72" aria-hidden="true">
        {sky.map((b, i) => {
          const at = x
          x += b.w + 3
          const cols = Math.max(2, Math.floor(b.w / 5)), rows = Math.floor((b.h - 4) / 6)
          return (
            <g>
              <rect x={at} y={72 - b.h} width={b.w} height={b.h} fill={i % 2 ? '#2c465c' : '#38566f'} />
              {Array.from({ length: cols * rows }, (_, k) => (k * 7 + i * 5) % 5 < 3 && (
                <rect x={at + 2 + ((k % cols) * (b.w - 3)) / cols} y={72 - b.h + 4 + Math.floor(k / cols) * 6} width="2.4" height="3.2" fill="#f7cf8b" />
              ))}
            </g>
          )
        })}
      </svg>
    </a>
  )
}
