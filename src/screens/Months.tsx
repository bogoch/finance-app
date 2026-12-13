import { useMemo, useState } from 'preact/hooks'
import { addMonths, monthKey, monthlyTotals, type Tx } from '../lib/model.ts'
import { Card, Money, monthName, todayIso } from '../ui.tsx'

export function Months({ txs }: { txs: Tx[] }) {
  const current = monthKey(todayIso())
  const months = useMemo(() => monthlyTotals(txs, current, 6), [txs, current])
  const [sel, setSel] = useState(current)
  const [hover, setHover] = useState<string | null>(null)
  const max = Math.max(...months.map((m) => m.total), 1)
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
    <div class="stack">
      <Card title="הוצאות בחצי השנה האחרונה">
        <svg class="chart" direction="ltr" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="גרף עמודות של סך ההוצאות בכל חודש">
          {ticks.map((t) => (
            <g>
              <line class="grid" x1={0} x2={PW} y1={H - padBottom - scale(t)} y2={H - padBottom - scale(t)} />
              <text class="tick" x={W - 2} y={H - padBottom - scale(t) + 4} text-anchor="end">{t >= 1000 ? `${t / 1000}K` : t}</text>
            </g>
          ))}
          {months.map((m, i) => {
            const x = PW - (i + 0.5) * slot
            const h = Math.max(scale(m.total), m.total > 0 ? 2 : 0)
            const y = H - padBottom - h
            const isSel = m.month === selected.month
            return (
              <g class="bar-g" onClick={() => setSel(m.month)} onMouseEnter={() => setHover(m.month)} onMouseLeave={() => setHover(null)}>
                <rect class="hit" x={x - slot / 2} y={0} width={slot} height={H} />
                <path class={`bar-mark ${isSel ? 'sel' : ''}`} d={roundedTop(x - barW / 2, y, barW, h, 4)} />
                {(isSel || hover === m.month) && (
                  <text class="bar-label" x={x} y={y - 8} text-anchor="middle">₪{Math.round(m.total).toLocaleString('he-IL')}</text>
                )}
                <text class={`axis-label ${isSel ? 'sel' : ''}`} x={x} y={H - 8} text-anchor="middle">{monthName(m.month)}</text>
              </g>
            )
          })}
          <line class="baseline" x1={0} x2={PW} y1={H - padBottom} y2={H - padBottom} />
        </svg>
        <p class="muted small">לחץ על חודש כדי לראות פירוק לפי קטגוריה. החודש הנוכחי עדיין לא נגמר.</p>
      </Card>

      <Card title={`פירוק ${monthName(selected.month, true)}`} action={<strong><Money value={selected.total} /></strong>}>
        {selected.categories.length === 0 && <p class="muted">אין הוצאות בחודש הזה.</p>}
        <table class="cmp">
          <thead>
            <tr><th>קטגוריה</th><th>החודש</th><th>ממוצע 3 חודשים קודמים</th></tr>
          </thead>
          <tbody>
            {selected.categories.map((c) => {
              const avg = prev3.get(c.category) ?? 0
              const diff = avg > 0 ? (c.total - avg) / avg : null
              return (
                <tr>
                  <td>{c.category}</td>
                  <td><Money value={Math.round(c.total)} /></td>
                  <td>
                    <Money value={Math.round(avg)} />
                    {diff !== null && Math.abs(diff) >= 0.15 && (
                      <span class={`badge ${diff > 0 ? 'up' : 'down'}`}><bdi dir="ltr">{diff > 0 ? '+' : '-'}{Math.round(Math.abs(diff) * 100)}%</bdi></span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </Card>
    </div>
  )
}

function roundedTop(x: number, y: number, w: number, h: number, r: number) {
  if (h <= 0) return ''
  const rr = Math.min(r, h, w / 2)
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`
}

function niceTicks(max: number): number[] {
  const step = [500, 1000, 2000, 2500, 5000, 10000, 20000].find((s) => max / s <= 4) ?? 50000
  const out: number[] = []
  for (let v = step; v < max; v += step) out.push(v)
  return out
}
