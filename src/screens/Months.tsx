import { useMemo, useState } from 'preact/hooks'
import { addMonths, changeLabel, monthKey, monthlyFlow, monthlyTotals, upTo, type Tx } from '../lib/model.ts'
import type { Ctx } from '../App.tsx'
import { Card, Icon, Money, Total, monthName, scrollToSection, todayIso } from '../ui.tsx'

export function Months({ txs: all, ctx }: { txs: Tx[]; ctx: Ctx }) {
  const today = todayIso()
  const current = monthKey(today)
  const txs = useMemo(() => upTo(all, today), [all, today])
  const months = useMemo(() => monthlyTotals(txs, current, 6), [txs, current])
  const [sel, setSel] = useState(current)
  const [hover, setHover] = useState<string | null>(null)
  const flow = useMemo(() => monthlyFlow(txs, current, 6).filter((f) => f.hasBank), [txs, current])
  const [focus, setFocus] = useState('')
  const value = (m: (typeof months)[number]) => (focus ? (m.categories.find((c) => c.category === focus)?.total ?? 0) : m.total)
  const catOptions = useMemo(() => {
    const tot = new Map<string, number>()
    for (const m of months) for (const c of m.categories) tot.set(c.category, (tot.get(c.category) ?? 0) + c.total)
    return [...tot].sort((a, b) => b[1] - a[1]).map(([c]) => c)
  }, [months])
  const max = Math.max(...months.map(value), 1)
  const selected = months.find((m) => m.month === sel) ?? months[months.length - 1]

  // Average of the 3 months before the selected one, per category.
  const prev3 = useMemo(() => {
    const keys = [1, 2, 3].map((i) => addMonths(selected.month, -i))
    const all = monthlyTotals(txs, addMonths(selected.month, -1), 3).filter((m) => keys.includes(m.month))
    const avg = new Map<string, number>()
    for (const m of all) for (const c of m.categories) avg.set(c.category, (avg.get(c.category) ?? 0) + c.total / 3)
    return avg
  }, [txs, selected.month])

  const W = 360, H = 200, padTop = 26, padBottom = 28
  const gutter = 28, PW = W - gutter
  const slot = PW / months.length
  const barW = Math.min(40, slot * 0.6)
  const scale = (v: number) => ((H - padTop - padBottom) * v) / max
  const ticks = niceTicks(max)

  return (
    <div class="stack months">
      <Card
        title={focus ? `${focus} בחצי השנה האחרונה` : 'הוצאות בחצי השנה האחרונה'}
        action={
          <select class="mini-select" aria-label="קטגוריה לגרף" value={focus} onChange={(e) => setFocus((e.target as HTMLSelectElement).value)}>
            <option value="">הכל</option>
            {catOptions.map((c) => <option value={c}>{c}</option>)}
          </select>
        }
      >
        <svg class="chart" direction="ltr" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="גרף עמודות של סך ההוצאות בכל חודש">
          {ticks.map((t) => (
            <g>
              <line class="grid" x1={0} x2={PW} y1={H - padBottom - scale(t)} y2={H - padBottom - scale(t)} />
              <text class="tick" x={W - 2} y={H - padBottom - scale(t) + 4} text-anchor="end">{t >= 1000 ? `${t / 1000}K` : t}</text>
            </g>
          ))}
          {months.map((m, i) => {
            const x = PW - (i + 0.5) * slot
            const v = value(m)
            const h = Math.max(scale(v), v > 0 ? 2 : 0) // refunds bigger than spending: no bar, only the label
            const y = H - padBottom - h
            const isSel = m.month === selected.month
            return (
              <g class="bar-g" onClick={() => setSel(m.month)} onMouseEnter={() => setHover(m.month)} onMouseLeave={() => setHover(null)}>
                <rect class="hit" x={x - slot / 2} y={0} width={slot} height={H} />
                <path class={`bar-mark ${isSel ? 'sel' : ''}`} d={roundedTop(x - barW / 2, y, barW, h, 4)} />
                {(isSel || hover === m.month) && Math.round(v) !== 0 && (
                  <text class="bar-label" x={x} y={y - 8} text-anchor="middle">{v < 0 && '-'}₪{Math.round(Math.abs(v)).toLocaleString('he-IL')}</text>
                )}
                <text class={`axis-label ${isSel ? 'sel' : ''}`} x={x} y={H - 8} text-anchor="middle">{monthName(m.month)}</text>
              </g>
            )
          })}
          <line class="baseline" x1={0} x2={PW} y1={H - padBottom} y2={H - padBottom} />
        </svg>
        <p class="muted small">לחץ על חודש כדי לראות פירוק לפי קטגוריה. החודש הנוכחי עדיין לא נגמר.</p>
      </Card>

      <Card title={`פירוק ${monthName(selected.month, true)}`} action={<strong><Total value={selected.total} /></strong>}>
        {selected.categories.length === 0 && <p class="muted">אין הוצאות בחודש הזה.</p>}
        {selected.categories.length > 0 && <table class="cmp">
          <thead>
            <tr><th>קטגוריה</th><th>החודש</th><th>ממוצע 3 קודמים</th></tr>
          </thead>
          <tbody>
            {selected.categories.map((c) => {
              const avg = prev3.get(c.category) ?? 0
              const label = prev3.size > 0 ? changeLabel(c.total, avg) : null // no badges without earlier months
              const change = label && !label.up && selected.month === current ? null : label // "less" means nothing before the month ends
              return (
                <tr class="clickable" onClick={() => ctx.go('tx', c.category, selected.month)}>
                  <td><span class="cmp-name">{c.category}</span></td>
                  <td><Money value={Math.round(c.total)} /></td>
                  <td>
                    <Money value={Math.round(avg)} />
                    {change && (
                      <><wbr /><span class={`badge ${change.up ? 'up' : 'down'}`}><bdi dir={change.ltr ? 'ltr' : 'rtl'}>{change.text}</bdi></span></>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>}
      </Card>
      <FlowCard flow={flow} current={current} ctx={ctx} />
    </div>
  )
}

function roundedTop(x: number, y: number, w: number, h: number, r: number) {
  if (h <= 0) return ''
  const rr = Math.min(r, h, w / 2)
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`
}

function niceTicks(max: number): number[] {
  const step = [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000].find((s) => max / s <= 4) ?? 50000
  const out: number[] = []
  for (let v = step; v < max; v += step) out.push(v)
  return out
}

function FlowCard({ flow, current, ctx }: { flow: ReturnType<typeof monthlyFlow>; current: string; ctx: Ctx }) {
  if (flow.length === 0) {
    return (
      <Card title="הכנסות מול הוצאות">
        <p class="muted">כדי לראות כמה נכנס וכמה יצא בכל חודש, צריך את תנועות הבנק. מורידים קובץ Excel מאתר אוצר החייל ומעלים אותו בהגדרות.</p>
        <button class="btn upload-link" onClick={() => { ctx.go('settings'); scrollToSection('bank-upload') }}><Icon name="upload" size={18} /> להעלאת קובץ בנק</button>
      </Card>
    )
  }
  const top = Math.max(...flow.map((f) => Math.max(f.income, f.expenses)), 1)
  const full = flow.filter((f) => f.income > 0 && f.month !== current)
  const avgNet = full.length ? full.reduce((s, f) => s + f.net, 0) / full.length : 0
  return (
    <Card title="הכנסות מול הוצאות">
      {full.length > 0 && (
        <p class={`flow-summary ${avgNet >= 0 ? 'pos' : 'neg'}`}>
          {avgNet >= 0 ? 'בממוצע נשאר לך' : 'בממוצע יצא יותר ממה שנכנס ב-'} <b><Money value={Math.round(Math.abs(avgNet))} /></b> בחודש
        </p>
      )}
      <ul class="flow">
        {[...flow].reverse().map((f) => (
          <li>
            <div class="flow-head">
              <span>{monthName(f.month, true)}{f.month === current && <span class="muted small"> · עד היום</span>}</span>
              {f.month === current && f.income === 0 ? (
                <span class="muted small">עוד לא נכנסה הכנסה</span>
              ) : (
                <span class={f.net >= 0 ? 'pos' : 'neg'}><Money value={Math.round(f.net)} signed /></span>
              )}
            </div>
            <div class="flow-bar"><span class="in" style={{ inlineSize: `${Math.max(0, f.income / top) * 100}%` }} /></div>
            <div class="flow-bar"><span class="out" style={{ inlineSize: `${Math.max(0, f.expenses / top) * 100}%` }} /></div>
            <p class="muted small"><i class="dot in-dot" /> נכנס <Money value={Math.round(f.income)} /> · <i class="dot out-dot" /> יצא <Total value={Math.round(f.expenses)} /></p>
          </li>
        ))}
      </ul>
      <p class="muted small">חיובי כרטיסי האשראי מהבנק לא נספרים פעמיים: ההוצאות מגיעות מהכרטיסים עצמם.</p>
    </Card>
  )
}
