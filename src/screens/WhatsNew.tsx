import { useEffect, useMemo, useState } from 'preact/hooks'
import type { Tx } from '../lib/model.ts'
import { markerOf, newsSince, readVisit, resume, saveVisit, show, sinceLabel } from '../lib/visit.ts'
import { Icon, Money, dayLabel } from '../ui.tsx'
import { TxRow } from './Transactions.tsx'

// Visits are tracked for the whole app, not per screen: moving between tabs is not a new visit.
const visible = () => document.visibilityState === 'visible'
const track = () => {
  const v = readVisit()
  if (v) saveVisit(visible() ? resume(v, Date.now()) : { ...v, active: Date.now() })
}
if (visible()) track()
document.addEventListener('visibilitychange', track)

const FIRST = 10

/** One quiet line on the home screen: what was added to the sheet since the last visit. Opens to the list. */
export function WhatsNew({ txs, loadedAt, today, cats, onOpen }: { txs: Tx[]; loadedAt: number; today: string; cats: string[]; onOpen: (t: Tx) => void }) {
  const [back, setBack] = useState(0)
  const [all, setAll] = useState(false)
  useEffect(() => {
    const on = () => { if (visible()) setBack((n) => n + 1) }
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])
  const { base, news } = useMemo(() => {
    const base = readVisit()?.base ?? null
    return { base, news: newsSince(base, txs, today) }
  }, [txs, today, back])
  useEffect(() => {
    // Data that arrived in the background was not seen yet.
    if (visible()) saveVisit(show(readVisit(), markerOf(txs, loadedAt), Date.now()))
  }, [txs, loadedAt, back])

  if (!base || !news) return null
  const { list, count, total, incomeCount, income } = news
  const sum = Math.round(total)
  const shown = all ? list : list.slice(0, FIRST)
  return (
    <details class="card why whats-new">
      <summary>
        <span class="whats-new-text">
          {sinceLabel(base.at, Date.now())}{' '}
          {count > 0 && <>{count === 1 ? 'נוספה עסקה אחת' : `נוספו ${count} עסקאות`}, {sum < 0 && 'זיכוי של '}<b><Money value={sum} /></b></>}
          {incomeCount > 0 && <>{count > 0 ? ' ועוד ' : incomeCount === 1 ? 'נוספה ' : 'נוספו '}{incomeCount === 1 ? 'הכנסה אחת' : `${incomeCount} הכנסות`}, <b><Money value={Math.round(income)} /></b></>}
        </span>
        <Icon name="chevron" size={18} />
      </summary>
      <ul class="tx-list">
        {shown.map((t, i) => (
          <>
            {t.date !== shown[i - 1]?.date && <li class="whats-new-day">{dayLabel(t.date, today)}</li>}
            <TxRow tx={t} cats={cats} onClick={() => onOpen(t)} />
          </>
        ))}
      </ul>
      {list.length > shown.length && <button class="btn link" onClick={() => setAll(true)}>הצג את כל ה-{list.length}</button>}
    </details>
  )
}
