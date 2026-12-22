import { useState } from 'preact/hooks'
import { Total } from '../ui.tsx'

/**
 * Running total this month vs last month, by day. Time flows right to left (RTL),
 * so day 1 is on the right, matching the months chart.
 */
export function PaceChart({ now, prev, days, budget }: { now: number[]; prev: number[]; days: number; budget: number | null }) {
  const [hover, setHover] = useState<number | null>(null)
  const W = 360, H = 150, top = 14, bottom = 22, side = 6
  const max = Math.max(...now, ...prev, budget ?? 0, 1) * 1.08
  const x = (i: number) => W - side - (i / Math.max(days - 1, 1)) * (W - side * 2)
  const y = (v: number) => H - bottom - (Math.max(v, 0) / max) * (H - top - bottom)
  const path = (vals: number[]) => vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')
  const area = now.length ? `${path(now)}L${x(now.length - 1).toFixed(1)},${H - bottom}L${x(0).toFixed(1)},${H - bottom}Z` : ''
  const lastI = now.length - 1
  const h = hover ?? lastI

  const onMove = (e: PointerEvent) => {
    const svg = e.currentTarget as SVGSVGElement
    const r = svg.getBoundingClientRect()
    const px = ((e.clientX - r.left) / r.width) * W
    const i = Math.round(((W - side - px) / (W - side * 2)) * (days - 1))
    setHover(Math.max(0, Math.min(days - 1, i)))
  }

  return (
    <div class="pace">
      <div class="pace-legend">
        <span><i class="swatch now" />החודש</span>
        <span><i class="swatch prev" />החודש שעבר</span>
        {budget && <span><i class="swatch budget" />תקציב</span>}
      </div>
      <svg
        class="pace-chart"
        direction="ltr"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="הוצאה מצטברת לפי יום בחודש, החודש מול החודש שעבר"
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {budget && <line class="budget-line" x1={side} x2={W - side} y1={y(budget)} y2={y(budget)} />}
        <line class="baseline" x1={side} x2={W - side} y1={H - bottom} y2={H - bottom} />
        {prev.length > 0 && <path class="prev-line" d={path(prev)} />}
        {now.length > 0 && <path class="now-area" d={area} />}
        {now.length > 0 && <path class="now-line" d={path(now)} />}
        {[0, Math.floor(days / 2), days - 1].map((i) => (
          <text class="axis-label" x={x(i)} y={H - 6} text-anchor="middle">{i + 1}</text>
        ))}
        {h >= 0 && (
          <g class="cross">
            <line x1={x(h)} x2={x(h)} y1={top} y2={H - bottom} />
            {h < now.length && <circle class="dot-now" cx={x(h)} cy={y(now[h])} r={4.5} />}
            {h < prev.length && <circle class="dot-prev" cx={x(h)} cy={y(prev[h])} r={3.5} />}
          </g>
        )}
      </svg>
      {h >= 0 && (
        <p class="pace-readout">
          <b>{h + 1} בחודש:</b>{' '}
          {h < now.length ? <>החודש <Total value={Math.round(now[h])} /></> : 'עוד לא הגיע'}
          {h < prev.length && <> · שעבר <Total value={Math.round(prev[h])} /></>}
        </p>
      )}
    </div>
  )
}
