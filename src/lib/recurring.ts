// Detects recurring charges (subscriptions, insurance, phone bills) and installment plans.
import { INSTALLMENT, addMonths, daySpread, daysBetween, daysInMonth, displayName, isSpending, monthKey, singleChargeRun, upTo, type Tx } from './model.ts'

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
  late: boolean // the expected date passed, and newer data from the same card or bank doesn't have the charge
  unknown: boolean // from the bank, still coming in its last file, but that file is too old to call it active
  assumed: boolean // probably charged earlier this month, but the bank file doesn't reach that day yet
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

// How long after its expected date a charge is still waited for.
const LATE_DAYS = 10

// The bank file is uploaded about once a month. Up to 3 missed uploads we still assume its charges go on.
const BANK_STALE_DAYS = 100

/**
 * How far the bank data reaches: the date of its newest row, or null without any.
 * Bank rows only arrive with an uploaded file, so what is missing after this date says nothing.
 */
export function bankAsOf(txs: Tx[], today: string): string | null {
  return upTo(txs, today).reduce<string | null>((d, t) => (t.source === 'bank' && (!d || t.date > d) ? t.date : d), null)
}

/** The bank file is so old that nothing can be claimed from it, neither charges nor income. */
export const bankIsStale = (asOf: string, today: string) => daysBetween(asOf, today) > BANK_STALE_DAYS

function nextDate(last: string, day: number): string {
  const m = addMonths(monthKey(last), 1)
  return `${m}-${String(Math.min(day, daysInMonth(m))).padStart(2, '0')}`
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}

/**
 * A merchant counts as recurring when it charged exactly once a month for at least 2 months
 * in a row (3 if the amounts vary), on about the same day, and the amounts stay within 15%.
 * Whether it is still active is judged as of today for cards, and as of the last bank row for the bank
 * (unless that row is already past the expected date).
 */
export function findRecurring(all: Tx[], today: string): Recurring[] {
  const by = new Map<string, Tx[]>()
  const newest = new Map<string, string>() // latest transaction date per card
  for (const t of upTo(all, today)) {
    if (t.date > (newest.get(t.account) ?? '')) newest.set(t.account, t.date)
    if (t.amount >= 0 || !isSpending(t) || INSTALLMENT.test(t.memo)) continue
    by.set(t.merchant, [...(by.get(t.merchant) ?? []), t])
  }
  const bankDate = bankAsOf(all, today)
  const out: Recurring[] = []
  for (const [merchant, list] of by) {
    const charges = singleChargeRun(list)
    if (charges.length < 2) continue
    const amounts = charges.map((t) => -t.amount)
    const lo = Math.min(...amounts)
    const hi = Math.max(...amounts)
    const spread = (hi - lo) / lo
    if (spread > 0.15) continue
    if (charges.length < 3 && spread > 0.02) continue
    const days = charges.map((t) => Number(t.date.slice(8, 10)))
    if (daySpread(days) > 6) continue
    // Tiny one-off amounts that happen to repeat (a coffee once a month) are not bills.
    if (hi < 5) continue
    const last = charges[charges.length - 1]
    const day = median(days)
    let next = nextDate(last.date, day)
    // A bank charge is judged by the day its file reaches, not by today: only the file can show it stopped.
    const asOf = last.source === 'bank' && bankDate ? bankDate : today
    const overdue = next < asOf && daysBetween(next, asOf) <= LATE_DAYS
    const coming = daysBetween(last.date, asOf) <= 40 || overdue
    const unknown = coming && bankIsStale(asOf, today)
    let assumed = false
    // Dates the bank file doesn't reach yet were probably charged: wait for the first one from today on.
    // One missing inside the file can still come for 10 days, like a card charge.
    if (asOf < today && coming && (next >= asOf || daysBetween(next, today) > LATE_DAYS)) {
      while (next < today) {
        if (next >= asOf && monthKey(next) === monthKey(today)) assumed = true
        next = nextDate(next, day)
      }
    }
    out.push({
      merchant,
      name: displayName(last.description),
      category: last.category,
      amount: -last.amount,
      previous: charges.length > 1 ? -charges[charges.length - 2].amount : null,
      day,
      months: charges.length,
      last: last.date,
      next,
      active: coming && !unknown,
      late: !unknown && overdue && newest.get(last.account)! > next,
      unknown,
      assumed: assumed && !unknown,
      history: charges.map((t) => ({ date: t.date, amount: -t.amount })),
    })
  }
  return out.sort((a, b) => Number(b.active) - Number(a.active) || b.amount - a.amount)
}

/** The merchants the user took out of the monthly charges, named by their latest transaction, last hidden first. */
export function hiddenRecurring(txs: Tx[], merchants: string[]): { merchant: string; name: string }[] {
  const latest = new Map<string, Tx>()
  for (const t of txs) if (t.date > (latest.get(t.merchant)?.date ?? '')) latest.set(t.merchant, t)
  return [...merchants].reverse().map((merchant) => ({ merchant, name: displayName(latest.get(merchant)?.description ?? merchant) || 'ללא שם' }))
}

/** Charges still to come this month, soonest first. One that is up to 10 days late stays in the list. */
export function expectedCharges(items: Recurring[], today: string): Recurring[] {
  return items
    .filter((r) => r.active && (r.next >= today ? monthKey(r.next) === monthKey(today) : daysBetween(r.next, today) <= LATE_DAYS))
    .sort((a, b) => (a.next < b.next ? -1 : 1))
}

type Payment = { t: Tx; paid: number; total: number }
type Plan = { start: string; payments: Payment[] }

/** The same day `n` months later (31/1 + 1 = 28/2). */
function shiftMonths(date: string, n: number): string {
  const m = addMonths(monthKey(date), n)
  return `${m}-${String(Math.min(Number(date.slice(8, 10)), daysInMonth(m))).padStart(2, '0')}`
}

/**
 * How far apart the amounts of two payments of one plan are, or null when they can't be one plan.
 * The first payment can be much bigger than the rest, and the last one smaller or a bit odd.
 */
function amountGap(before: Payment, after: Payment): number | null {
  const a = -before.t.amount
  const b = -after.t.amount
  const off = Math.abs(a - b) / Math.min(a, b)
  const last = after.paid === after.total
  if (a > b && (last || before.paid === 1)) return off
  return off > (last ? 1 : 0.05) ? null : off
}

/**
 * How badly a payment fits a plan of the same shop and length (lower is better), or null when it
 * belongs to another plan: that payment number is already there, the plan started in another month
 * (up to 6 days of drift are fine), or the amount is clearly different.
 */
function misfit(plan: Plan, p: Payment, start: string): number | null {
  if (plan.payments.some((x) => x.paid === p.paid)) return null
  const days = daysBetween(plan.start, start)
  if (monthKey(plan.start) !== monthKey(start) && days > 6) return null
  const off = amountGap(plan.payments[plan.payments.length - 1], p)
  return off === null ? null : days + off * 100
}

/**
 * Installment plans ("תשלום 8 מתוך 10") that are still running: latest state per plan, without
 * finished plans and without ones whose next payment is more than 45 days overdue.
 */
export function findInstallments(txs: Tx[], today: string): Installment[] {
  const groups = new Map<string, Payment[]>()
  for (const t of txs) {
    const m = t.memo.match(INSTALLMENT)
    if (!m || t.amount >= 0) continue
    const key = `${t.merchant}|${m[2]}`
    groups.set(key, [...(groups.get(key) ?? []), { t, paid: Number(m[1]), total: Number(m[2]) }])
  }
  const out: Installment[] = []
  for (const [group, payments] of groups) {
    const plans: Plan[] = []
    for (const p of payments.sort((a, b) => a.paid - b.paid || (a.t.date < b.t.date ? -1 : 1))) {
      const start = shiftMonths(p.t.date, 1 - p.paid)
      let best: Plan | null = null
      let bestScore = Infinity
      for (const plan of plans) {
        const score = misfit(plan, p, start)
        if (score !== null && score < bestScore) [best, bestScore] = [plan, score]
      }
      if (best) best.payments.push(p)
      else plans.push({ start, payments: [p] })
    }
    const continued = new Set<Plan>()
    plans.forEach((plan, i) => {
      // A postponed payment moves the start, so the rest of the plan looks like a new one: keep only that.
      const end = plan.payments[plan.payments.length - 1]
      const rest = plans.find((o) => {
        const p = o.payments[0]
        return !continued.has(o) && p.paid === end.paid + 1 && p.t.date > shiftMonths(end.t.date, 1) && amountGap(end, p) !== null
      })
      if (rest) {
        continued.add(rest)
        return
      }
      const done = plan.payments.filter((p) => p.t.date <= today)
      // Only future payments listed so far: the plan is known but nothing was paid yet.
      const { t, paid: number, total } = done[done.length - 1] ?? plan.payments[0]
      const paid = done.length ? number : number - 1
      if (paid >= total) return
      const next = shiftMonths(t.date, 1)
      if (next < today && daysBetween(next, today) > 45) return
      // Payments already listed for later dates are exact; the others cost like the next listed one.
      const ahead = plan.payments.filter((p) => p.paid > paid)
      const amount = -(ahead.find((p) => p.paid > 1)?.t ?? t).amount
      out.push({
        key: `${group}|${plan.start}|${i}`,
        name: displayName(t.description),
        category: t.category,
        amount,
        paid,
        total,
        remaining: ahead.reduce((s, p) => s - p.t.amount, 0) + (total - paid - ahead.length) * amount,
        last: t.date,
        endMonth: addMonths(monthKey(t.date), total - number),
      })
    })
  }
  return out.sort((a, b) => b.remaining - a.remaining)
}
