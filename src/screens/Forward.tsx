import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Tx } from '../lib/model.ts'
import { forward, forwardMonths, leftOut, roundEst, yearlySaving, type Forward as View, type ForwardMonth } from '../lib/forward.ts'
import { Card, Icon, Money, monthName, scrollToSection, todayIso } from '../ui.tsx'

/** Switch between what is charged now and the months ahead. Both are the "קבועים" tab. */
export function NowAhead({ ahead = false }: { ahead?: boolean }) {
  return (
    <nav class="fw-tabs" aria-label="קבועים">
      <a href="#/recurring" aria-current={ahead ? undefined : 'page'}>עכשיו</a>
      <a href="#/forward" aria-current={ahead ? 'page' : undefined}>קדימה</a>
    </nav>
  )
}

/** One line for the home screen: what will probably stay free next month. */
export function ForwardFact({ txs, today }: { txs: Tx[]; today: string }) {
  const next = useMemo(() => {
    const view = forward(txs, today, null)
    return 'short' in view ? null : forwardMonths(view)[1]
  }, [txs, today])
  if (!next || next.free === null) return null
  return (
    <li>
      <span class="ins-icon"><Icon name="calendar" size={18} /></span>
      <span>{next.free >= 0 ? 'יישארו לך' : 'יחסרו לך'} ב{monthName(next.month)} בערך <Est value={Math.abs(next.free)} />. <a class="fw-link" href="#/forward">לפירוט</a></span>
    </li>
  )
}

const Est = ({ value }: { value: number }) => <Money value={roundEst(value)} />

/** Why there is no income, as it really is: a file can exist and still not tell. */
const noIncome = (bank: View['bank']) =>
  bank === 'stale' ? 'קובץ הבנק האחרון ישן מדי, אז ההכנסה לא ידועה'
  : bank === 'no-income' ? 'בקובץ הבנק לא מצאתי הכנסה קבועה מחודשים מלאים'
  : 'אין עדיין קובץ בנק, אז ההכנסה לא ידועה'

const PARTS = [
  ['fixed', 'מנויים וחשבונות'],
  ['installments', 'תשלומים'],
  ['flexible', 'שאר ההוצאות'],
] as const

export function Forward({ txs, budget }: { txs: Tx[]; budget: number | null }) {
  const today = todayIso()
  const view = useMemo(() => forward(txs, today, budget), [txs, today, budget])
  return (
    <div class="stack">
      <NowAhead ahead />
      {'short' in view ? <TooEarly full={view.short} /> : <Ahead view={view} />}
    </div>
  )
}

function TooEarly({ full }: { full: number }) {
  return (
    <Card title="עוד מוקדם להסתכל קדימה">
      <p class="muted">
        כדי להעריך כמה כסף יישאר פנוי צריך לפחות חודשיים מלאים של עסקאות. {full === 1 ? 'כרגע יש חודש מלא אחד.' : 'כרגע אין אף חודש מלא.'} כשיהיו מספיק, התחזית תופיע כאן לבד.
      </p>
    </Card>
  )
}

function Ahead({ view }: { view: View }) {
  // Only in memory on purpose: leaving the screen ends the simulation.
  const [off, setOff] = useState<ReadonlySet<string>>(new Set())
  const [sel, setSel] = useState(1) // next month: the first one that is entirely ahead
  const real = useMemo(() => forwardMonths(view), [view])
  const months = useMemo(() => forwardMonths(view, off), [view, off])
  const saving = yearlySaving(view.items, off)
  const m = months[sel]
  const toggle = (id: string) => {
    const next = new Set(off)
    if (!next.delete(id)) next.add(id)
    setOff(next)
  }

  return (
    <div class="grid-2 fw">
      <div class="fw-main stack">
        <Card class="fw-card">
          <Headline view={view} m={m} before={real[sel]} simulated={saving > 0} current={sel === 0} />
          <Chart view={view} months={months} sel={sel} onSelect={setSel} />
          <Breakdown view={view} m={m} />
        </Card>
        {view.basis === null && (
          <Card title="חסרה ההכנסה">
            <p class="muted">{noIncome(view.bank)}. לכן רואים כאן רק מה תפוס. כדי לראות גם כמה נשאר פנוי, מעלים קובץ בנק עדכני עם המשכורת, או קובעים תקציב חודשי. שניהם בהגדרות.</p>
            <a class="btn ghost fw-up" href="#/settings">להעלאת קובץ בנק או לתקציב</a>
          </Card>
        )}
        {view.unknown.length > 0 && (
          <Card title="מחכים לקובץ בנק חדש">
            <ul class="rec-list">
              {view.unknown.map((r) => <li class="fw-plan"><span class="rec-main"><span class="rec-name"><bdi>{r.name}</bdi></span></span><Money value={r.amount} /></li>)}
            </ul>
            {view.basis !== null && <a class="btn ghost fw-up" href="#/settings" onClick={() => scrollToSection('bank-upload')}>להעלאת קובץ בנק</a>}
          </Card>
        )}
        <Card title="מתי משהו מתפנה">
          <Frees view={view} />
        </Card>
      </div>

      <div class="stack">
        {view.items.length > 0 && (
          <Card title="מה אם מבטלים?">
            <p class="muted small">סימולציה בלבד. שום מנוי לא מתבטל ושום דבר לא נשמר. החישוב מתחיל בחודש הבא.</p>
            <ul class="rec-list fw-list">
              {view.items.map((r) => {
                const on = !off.has(r.merchant)
                return (
                  <li>
                    <button class="fw-row" role="switch" aria-checked={on} onClick={() => toggle(r.merchant)}>
                      <span class="fw-switch" aria-hidden="true"><i /></span>
                      <span class="rec-name"><bdi>{r.name}</bdi></span>
                      <Money value={r.amount} />
                    </button>
                  </li>
                )
              })}
            </ul>
            <div class={`fw-sim ${saving > 0 ? 'on' : ''}`}>
              <p role="status">
                {saving > 0 && (
                  <>
                    <b>חיסכון של <Est value={saving} /> בשנה</b>
                    <span class="muted small">סימולציה{m.free !== null && sel > 0 && <> · ב{monthName(m.month)}: {m.free >= 0 ? 'פנויים' : 'חסרים'} <Est value={Math.abs(m.free)} /></>}</span>
                  </>
                )}
              </p>
              {saving > 0 && <button class="btn small" onClick={() => setOff(new Set())}>איפוס</button>}
            </div>
          </Card>
        )}
        {view.plans.length > 0 && (
          <Card title="תשלומים שרצים">
            <ul class="rec-list">
              {view.plans.map((p) => (
                <li class="fw-plan">
                  <span class="rec-main">
                    <span class="rec-name"><bdi>{p.name}</bdi></span>
                    <span class="tx-sub">תשלום אחרון ב{monthName(p.endMonth, true)}</span>
                  </span>
                  <Money value={p.amount} />
                </li>
              ))}
            </ul>
          </Card>
        )}
        <Card>
          <How view={view} months={months} />
        </Card>
      </div>
    </div>
  )
}

function Headline({ view, m, before, simulated, current }: { view: View; m: ForwardMonth; before: ForwardMonth; simulated: boolean; current: boolean }) {
  const taken = m.fixed + m.installments
  const value = m.free ?? taken
  const shown = useTween(Math.abs(value))
  const where = `ב${monthName(m.month)}`
  const label =
    m.free === null ? `${where} כבר תפוסים בערך`
    : m.free < 0 ? `${where} יחסרו לך בערך`
    : view.basis === 'budget' ? `${where} יישארו לך מהתקציב בערך`
    : `${where} יישארו לך בערך`
  const missing = leftOut(view) // then the share would be too low, so it isn't shown
  const share = view.income ? Math.round((taken / view.income) * 100) : null
  return (
    <div class="fw-head">
      <p class="eyebrow">{label}</p>
      <p class={`hero-amount ${m.free !== null && m.free < 0 ? 'neg' : ''}`}><Money value={roundEst(shown)} /></p>
      <p class="fw-sub">
        {simulated && !current && before.free !== null ? (
          <><span class="fw-tag">סימולציה</span> {before.free < 0 ? 'בלי ביטולים היו חסרים' : 'בלי ביטולים היו נשארים'} <Est value={Math.abs(before.free)} /></>
        ) : simulated && !current ? (
          <><span class="fw-tag">סימולציה</span> בלי ביטולים היו תפוסים <Est value={before.fixed + before.installments} /></>
        ) : missing ? null
        : share === null ? 'במנויים, בחשבונות ובתשלומים'
        : share > 100 ? <>המנויים, החשבונות והתשלומים גדולים מ{view.basis === 'budget' ? 'התקציב' : 'ההכנסה'}</>
        : <><span class="money"><bdi dir="ltr">{share}%</bdi></span> מ{view.basis === 'budget' ? 'התקציב' : 'ההכנסה'} כבר תפוסים לפני שקנית משהו</>}
      </p>
      {missing && <p class="fw-sub"><LeftOut {...missing} /></p>}
    </div>
  )
}

function LeftOut({ name, more }: { name: string | null; more: number }) {
  if (name === null) return <>לא כולל חיובים מהבנק, כמו שכר דירה</>
  return <>לא כולל <bdi>{name}</bdi>{more === 1 ? ' ועוד חיוב' : more > 1 ? ` ועוד ${more} חיובים` : ''} מהבנק: הקובץ ישן</>
}

/** Stacked columns, this month on the right. Real buttons: tapping one shows its month above and below. */
function Chart({ view, months, sel, onSelect }: { view: View; months: ForwardMonth[]; sel: number; onSelect: (i: number) => void }) {
  // The scale comes from the real months, so switching things off shrinks the columns and never rescales them.
  const max = useMemo(() => Math.max(...forwardMonths(view).map((m) => Math.max(m.fixed + m.installments + m.flexible, view.income ?? 0)), 1), [view])
  const pct = (v: number) => (v / max) * 100
  return (
    <div class="fw-chart" role="group" aria-label="ששת החודשים הקרובים: כמה תפוס וכמה פנוי בכל חודש">
      {months.map((m, i) => {
        let from = 0
        const parts = [...PARTS.map(([k]) => [k, m[k]] as const), ['free', Math.max(m.free ?? 0, 0)] as const]
        const top = parts.reduce((t, [k, v]) => (v > 0 ? k : t), '')
        return (
          <button class="fw-col" aria-pressed={i === sel} aria-label={spoken(view, m)} onClick={() => onSelect(i)}>
            <span class="fw-plot" aria-hidden="true">
              {parts.map(([k, v]) => {
                const style = { insetBlockEnd: `${pct(from)}%`, blockSize: `${pct(v)}%` }
                from += v
                return <i class={`fw-seg ${k} ${k === top ? 'top' : ''} ${v > 0 ? 'some' : ''}`} style={style} />
              })}
            </span>
            <span class="fw-month" aria-hidden="true">{monthName(m.month)}</span>
          </button>
        )
      })}
      {view.income !== null && <span class="fw-limit" aria-hidden="true"><i style={{ insetBlockEnd: `${pct(view.income)}%` }} /></span>}
    </div>
  )
}

function spoken(view: View, m: ForwardMonth): string {
  const s = (v: number) => `${roundEst(Math.abs(v)).toLocaleString('he-IL')} שקל`
  const free = m.free === null ? '' : m.free < 0 ? `, חסרים ${s(m.free)}` : `, ${view.basis === 'budget' ? 'נשארים מהתקציב' : 'פנויים'} ${s(m.free)}`
  return `${monthName(m.month, true)}, בערך: ${PARTS.map(([k, name]) => `${name} ${s(m[k])}`).join(', ')}${free}`
}

/** The legend and the numbers of the chosen month in one: it reads like a small sum. */
function Breakdown({ view, m }: { view: View; m: ForwardMonth }) {
  return (
    <dl class="fw-parts">
      {view.income !== null && (
        <div><dt><i class="fw-key limit" />{view.basis === 'budget' ? 'תקציב חודשי' : 'הכנסה טיפוסית'}</dt><dd><Est value={view.income} /></dd></div>
      )}
      {PARTS.map(([k, name]) => (
        <div><dt><i class={`fw-key ${k}`} />{name}</dt><dd><Est value={m[k]} /></dd></div>
      ))}
      {m.free !== null && (
        <div class="fw-total"><dt>{m.free >= 0 && <i class="fw-key free" />}{m.free < 0 ? 'חסר' : 'פנוי'}</dt><dd><Est value={Math.abs(m.free)} /></dd></div>
      )}
    </dl>
  )
}

function Frees({ view }: { view: View }) {
  if (view.frees.length === 0) {
    const first = view.plans[0]
    return first
      ? <p class="muted">בחצי השנה הקרובה לא מסתיימים תשלומים. הראשונים שיסתיימו: <bdi>{first.name}</bdi>, ב{monthName(first.endMonth, true)}.</p>
      : <p class="muted">אין עסקאות בתשלומים, אז אין מה שיתפנה מעצמו.</p>
  }
  return (
    <ul class="fw-frees">
      {view.frees.map((f) => (
        <li>
          <p>ב{monthName(f.month)} מתפנים <b><Est value={f.amount} /></b> בחודש</p>
          <p class="muted small">
            מסתיימים התשלומים על {f.names.slice(0, 2).map((n, i) => <>{i > 0 && (f.names.length > 2 ? ', ' : ' ועל ')}<bdi>{n}</bdi></>)}
            {f.names.length > 2 && (f.names.length === 3 ? ' ועוד אחד' : ` ועוד ${f.names.length - 2}`)}
          </p>
        </li>
      ))}
    </ul>
  )
}

const monthList = (keys: string[]) => {
  const names = [...keys].reverse().map((k) => monthName(k))
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ו${names[names.length - 1]}`
}

function How({ view, months }: { view: View; months: ForwardMonth[] }) {
  return (
    <details class="fw-how">
      <summary>איך זה מחושב, וכל המספרים</summary>
      <ul class="muted small">
        {view.basis === 'income' && <li>הכנסה: {view.incomeMonths.length > 2 ? 'החציון של' : 'לפי'} {monthList(view.incomeMonths)}{view.incomeMonths.length === 1 && ' בלבד, אז ההערכה גסה'}.</li>}
        {view.basis === 'budget' && <li>{noIncome(view.bank)}. החישוב הוא מול התקציב החודשי. <a class="fw-link" href="#/settings" onClick={() => scrollToSection('bank-upload')}>להעלאת קובץ בנק</a></li>}
        <li>שאר ההוצאות: מה שיצא חוץ מקבועים ותשלומים, {view.flexibleMonths.length > 1 ? 'החציון של' : 'לפי'} {monthList(view.flexibleMonths)}.</li>
        <li>החודש הנוכחי נספר כולו: מה שכבר ירד ועוד מה שצפוי עד סופו.</li>
        <li>הכול מעוגל, אז סכומים יכולים לא להתחבר בדיוק. זו הערכה, לא יתרה בבנק.</li>
      </ul>
      <div class="fw-scroll"><table class="cmp fw-table">
        <thead><tr><th>חודש</th><th>קבועים</th><th>תשלומים</th><th>שאר</th>{view.income !== null && <th>פנוי</th>}</tr></thead>
        <tbody>
          {months.map((m) => (
            <tr>
              <th scope="row">{monthName(m.month)}</th>
              {PARTS.map(([k]) => <td><Num value={m[k]} /></td>)}
              {m.free !== null && <td class={m.free < 0 ? 'neg' : ''}><Num value={m.free} /></td>}
            </tr>
          ))}
        </tbody>
      </table></div>
    </details>
  )
}

const Num = ({ value }: { value: number }) => <bdi class="money" dir="ltr">{roundEst(value).toLocaleString('he-IL')}</bdi>

/** Counts to a new value in 250ms. A change on the way continues from the number on screen. */
function useTween(target: number): number {
  const [value, setValue] = useState(target)
  const shown = useRef(target)
  useEffect(() => {
    const from = shown.current
    if (from === target) return
    const set = (v: number) => { shown.current = v; setValue(v) }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return set(target)
    let frame = 0
    let start: number | null = null
    const step = (now: number) => {
      start ??= now
      const t = Math.min((now - start) / 250, 1)
      set(t === 1 ? target : from + (target - from) * (1 - (1 - t) ** 3))
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [target])
  return value
}
