// Detects recurring charges (subscriptions, insurance, phone bills) and installment plans.
import { addMonths, daysBetween, displayName, isSpending, monthKey, type Tx } from './model.ts'

export type Recurring = {
  merchant: string
  name: string
  category: string
  amount: number // latest charge, positive
  previous: number | null // the charge before it, positive
  day: number // typical day of month
  months: number // how many months in a row
  last: string // date of the latest charge
  next: string // expected next charge date
  active: boolean
  history: { date: string; amount: number }[]
}

export type Installment = {
  key: string
  name: string
  category: string
  amount: number // per payment, positive
  paid: number // payment number of the latest charge
  total: number
  remaining: number // money still to pay
  last: string
  endMonth: string // month of the last payment
}

const INSTALLMENT = /תשלום\s*(\d+)\s*מתוך\s*(\d+)/

function nextDate(last: string, day: number): string {
  const m = addMonths(monthKey(last), 1)
  const [y, mo] = m.split('-').map(Number)
  const dim = new Date(Date.UTC(y, mo, 0)).getUTCDate()
  return `${m}-${String(Math.min(day, dim)).padStart(2, '0')}`
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}

/**
 * A merchant counts as recurring when it charged exactly once a month for at least 2 months
 * in a row (3 if the amounts vary), on about the same day, and the amounts stay within 15%.
 */
export function findRecurring(txs: Tx[], today: string): Recurring[] {
  const by = new Map<string, Tx[]>()
  for (const t of txs) {
    if (t.amount >= 0 || !isSpending(t) || INSTALLMENT.test(t.memo)) continue
    by.set(t.merchant, [...(by.get(t.merchant) ?? []), t])
  }
  const out: Recurring[] = []
  for (const [merchant, list] of by) {
    const perMonth = new Map<string, Tx[]>()
    for (const t of list) perMonth.set(monthKey(t.date), [...(perMonth.get(monthKey(t.date)) ?? []), t])
    if ([...perMonth.values()].some((l) => l.length > 1)) continue
    const months = [...perMonth.keys()].sort()
    const lastMonth = months[months.length - 1]
    const run = [lastMonth]
    while (perMonth.has(addMonths(run[0], -1))) run.unshift(addMonths(run[0], -1))
    if (run.length < 2) continue
    const charges = run.map((m) => perMonth.get(m)![0])
    const amounts = charges.map((t) => -t.amount)
    const lo = Math.min(...amounts)
    const hi = Math.max(...amounts)
    const spread = (hi - lo) / lo
    if (spread > 0.15) continue
    if (run.length < 3 && spread > 0.02) continue
    const days = charges.map((t) => Number(t.date.slice(8, 10)))
    if (Math.max(...days) - Math.min(...days) > 6) continue
    // Tiny one-off amounts that happen to repeat (a coffee once a month) are not bills.
    if (hi < 5) continue
    const last = charges[charges.length - 1]
    const day = median(days)
    out.push({
      merchant,
      name: displayName(last.description),
      category: last.category,
      amount: -last.amount,
      previous: charges.length > 1 ? -charges[charges.length - 2].amount : null,
      day,
      months: run.length,
      last: last.date,
      next: nextDate(last.date, day),
      active: daysBetween(last.date, today) <= 40,
      history: charges.map((t) => ({ date: t.date, amount: -t.amount })),
    })
  }
  return out.sort((a, b) => Number(b.active) - Number(a.active) || b.amount - a.amount)
}

/** Installment plans ("תשלום 8 מתוך 10"), latest state per plan, only ones not finished. */
export function findInstallments(txs: Tx[]): Installment[] {
  const latest = new Map<string, { t: Tx; paid: number; total: number }>()
  for (const t of txs) {
    const m = t.memo.match(INSTALLMENT)
    if (!m || t.amount >= 0) continue
    const paid = Number(m[1])
    const total = Number(m[2])
    const key = `${t.merchant}|${total}|${Math.round(-t.amount)}`
    const cur = latest.get(key)
    if (!cur || paid > cur.paid) latest.set(key, { t, paid, total })
  }
  const out: Installment[] = []
  for (const [key, { t, paid, total }] of latest) {
    if (paid >= total) continue
    out.push({
      key,
      name: displayName(t.description),
      category: t.category,
      amount: -t.amount,
      paid,
      total,
      remaining: (total - paid) * -t.amount,
      last: t.date,
      endMonth: addMonths(monthKey(t.date), total - paid),
    })
  }
  return out.sort((a, b) => b.remaining - a.remaining)
}
