// "What came in since you last opened the app". The marker is kept on this device only, in localStorage.
import { CARD_PAYMENT, INCOME, isSpending, spend, upTo, type Tx } from './model.ts'

export const VISIT_KEY = 'fa.visit'
const NEW_VISIT_MS = 30 * 60_000

/**
 * What the sheet held at some moment. "scraped at" is only a day and the scraper runs twice a day,
 * so the rows of the newest day are kept by id.
 */
export type Marker = { at: number; day: string; ids: string[] }
/** base: what was there before this visit. seen: what was shown so far. active: last time the app was in use. */
export type Visit = { base: Marker | null; seen: Marker; active: number }

export function markerOf(txs: Tx[], loadedAt: number): Marker {
  const day = txs.reduce((d, t) => (t.added > d ? t.added : d), '')
  return { at: loadedAt, day, ids: txs.filter((t) => t.added === day).map((t) => t.id) }
}

/** Opening the app or coming back to it: after half an hour away it is a new visit. */
export const resume = (v: Visit, now: number): Visit => ({ ...v, base: now - v.active >= NEW_VISIT_MS ? v.seen : v.base, active: now })

/** The screen showed this data. Older data (another tab) doesn't move the marker back. */
export function show(v: Visit | null, m: Marker, now: number): Visit {
  if (!v) return { base: null, seen: m, active: now }
  return { ...v, seen: m.at < v.seen.at ? v.seen : m, active: now }
}

export type News = { list: Tx[]; count: number; total: number; incomeCount: number; income: number }

/** Rows added to the sheet since the marker, whatever their date. Null when there are none. */
export function newsSince(base: Marker | null, txs: Tx[], today: string): News | null {
  if (!base) return null
  const old = new Set(base.ids)
  const list = upTo(txs, today).filter((t) => t.category !== CARD_PAYMENT && t.added !== '' && (t.added > base.day || (t.added === base.day && !old.has(t.id))))
  if (!list.length) return null
  const income = list.filter((t) => t.category === INCOME)
  return { list, count: list.filter(isSpending).length, total: spend(list), incomeCount: income.length, income: income.reduce((s, t) => s + t.amount, 0) }
}

const WEEKDAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת']

/** "מאז אתמול", "מאז יום ראשון", "מאז 3/12". */
export function sinceLabel(at: number, now: number): string {
  const a = new Date(at)
  const midnight = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  const days = (midnight(new Date(now)) - midnight(a)) / 86400000
  if (days <= 0) return `מאז ${String(a.getHours()).padStart(2, '0')}:${String(a.getMinutes()).padStart(2, '0')}`
  if (days === 1) return 'מאז אתמול'
  if (days === 2) return 'מאז שלשום'
  if (days < 7) return `מאז יום ${WEEKDAYS[a.getDay()]}`
  return `מאז ${a.getDate()}/${a.getMonth() + 1}`
}

export function readVisit(): Visit | null {
  try {
    const v = JSON.parse(localStorage.getItem(VISIT_KEY) ?? 'null')
    return v && Array.isArray(v.seen?.ids) ? v : null
  } catch {
    return null
  }
}

export function saveVisit(v: Visit) {
  try {
    localStorage.setItem(VISIT_KEY, JSON.stringify(v))
  } catch {
    /* storage full or blocked: the older marker stays */
  }
}
