// "הכסף הפנוי": how much of the next months' money is already taken, and when some of it frees up.
// Pure logic, no DOM. Everything here is an estimate; the screen rounds it with `roundEst`.
import { INSTALLMENT, NON_SPENDING, addMonths, displayName, isSpending, monthKey, monthlyFlow, spend, upTo, type Tx } from './model.ts'
import { bankAsOf, bankIsStale, findInstallments, findRecurring, type Installment, type Recurring } from './recurring.ts'

export const FORWARD_MONTHS = 6
const LOOK_BACK = 6 // how many past months may serve as a basis
const BASIS = 3 // how many of them are used

export type ForwardMonth = {
  month: string
  fixed: number // subscriptions and bills
  installments: number
  flexible: number // everything else
  free: number | null // null without income or budget; negative when there isn't enough
}
export type FreeUp = { month: string; amount: number; names: string[] }
export type Forward = {
  basis: 'income' | 'budget' | null
  income: number | null // typical income, or the budget
  incomeMonths: string[] // months behind the typical income
  flexible: number
  flexibleMonths: string[] // months behind the typical flexible spending
  bank: 'ok' | 'none' | 'stale' | 'no-income' // why the income is or isn't known
  items: Recurring[] // the active ones, same as on the recurring screen
  unknown: Recurring[] // from a bank file that is too old: not counted
  plans: Installment[]
  frees: FreeUp[]
  now: { month: string; fixed: number; charged: string[]; installments: number; flexible: number } // already out this month
}

export function median(xs: number[]): number {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

/** Nearest ₪10: these are estimates. One step for all sizes, so income minus the parts still adds up on screen. */
export const roundEst = (n: number) => Math.round(n / 10) * 10 || 0

/** Yearly saving of the subscriptions switched off in the simulation. */
export const yearlySaving = (items: Recurring[], off: ReadonlySet<string>) =>
  items.filter((r) => off.has(r.merchant)).reduce((s, r) => s + r.amount, 0) * 12

/**
 * Bank charges that are missing from the numbers: the biggest one by name and how many more there are,
 * or no name at all when there was never a bank file. null when nothing is left out.
 */
export function leftOut(f: Pick<Forward, 'bank' | 'unknown'>): { name: string | null; more: number } | null {
  if (f.unknown.length) return { name: f.unknown[0].name, more: f.unknown.length - 1 }
  return f.bank === 'none' ? { name: null, more: 0 } : null
}

/** First month a plan still has to be paid in. */
const firstUnpaid = (p: Installment) => addMonths(p.endMonth, p.paid - p.total + 1)

/** What a plan costs in one month. A first payment that is still due can be bigger than the rest. */
function paymentIn(p: Installment, month: string): number {
  const first = firstUnpaid(p)
  if (month < first || month > p.endMonth) return 0
  return p.paid === 0 && month === first ? p.remaining - (p.total - 1) * p.amount : p.amount
}

/**
 * Typical income of the covered months. A salary paid on 30/10 instead of 1/11 leaves November empty and
 * October double, so empty months count too. Of two months the lower one wins (the other may hold a bonus),
 * unless it is empty: then the pair is averaged.
 */
function typicalIncome(xs: number[]): number {
  return xs.length === 2 && Math.min(...xs) > 0 ? Math.min(...xs) : median(xs)
}

const oldestOf = (txs: Tx[]) => txs.reduce((m, t) => (!m || t.date < m ? t.date : m), '')

/**
 * The basis for the view, or `{ short }` (how many full months there are) when there are fewer than 2.
 *
 * A past month is used only when it is full: the card history starts by its 7th, and for income the bank
 * file covers it too. Income and flexible spending then come from the same months, so a month without
 * its bank file can't make spending look smaller than it is.
 */
export function forward(all: Tx[], today: string, budget: number | null): Forward | { short: number } {
  const cur = monthKey(today)
  const txs = upTo(all, today)
  const isPayment = (t: Tx) => INSTALLMENT.test(t.memo)
  const inMonth = (m: string) => txs.filter((t) => monthKey(t.date) === m)

  const cards = txs.filter((t) => t.source === 'card')
  const start = oldestOf(cards.length ? cards : txs)
  const flow = monthlyFlow(txs, addMonths(cur, -1), LOOK_BACK).reverse() // newest first
  const full = flow.filter((f) => start && start <= `${f.month}-07` && f.expenses > 0)
  if (full.length < 2) return { short: full.length }

  const bank = txs.filter((t) => t.source === 'bank')
  const bankFrom = oldestOf(bank)
  const bankTo = bankAsOf(txs, today)
  const stale = bankTo !== null && bankIsStale(bankTo, today)
  const covered = full.filter((f) => bankTo && !stale && bankFrom <= `${f.month}-10` && bankTo >= `${f.month}-20`).slice(0, BASIS)
  const typical = typicalIncome(covered.map((f) => f.income))
  const paid = typical > 0 ? covered : []
  const basis = paid.length ? 'income' : budget ? 'budget' : null
  const flexFrom = paid.length ? paid : full.slice(0, BASIS)

  // Every charge that is recurring (also of subscriptions that stopped) or part of a plan isn't flexible.
  const found = findRecurring(txs, today)
  // `history` is only the latest once-a-month run, so older charges of the same bill are matched by amount.
  const amounts = new Map(found.map((r) => [r.merchant, r.history.map((h) => h.amount)]))
  const isFixed = (t: Tx) =>
    t.amount < 0 && !isPayment(t) && !!amounts.get(t.merchant)?.some((a) => Math.abs(-t.amount - a) <= a * 0.15)
  const flexibleIn = (m: string) => Math.max(0, spend(inMonth(m).filter((t) => !isPayment(t) && !isFixed(t))))

  const items = found.filter((r) => r.active)
  const plans = findInstallments(all, today)
    .filter((p) => !NON_SPENDING.has(p.category))
    .sort((a, b) => (a.endMonth < b.endMonth ? -1 : a.endMonth > b.endMonth ? 1 : b.amount - a.amount))

  const month = inMonth(cur)
  const payments = month.filter((t) => isPayment(t) && isSpending(t))

  // What frees up: the month after a plan's last payment. Plans that made their last payment this month
  // are no longer in `plans`, so they are read from the rows.
  const ending: { month: string; amount: number; name: string }[] = plans.map((p) => ({ month: addMonths(p.endMonth, 1), amount: p.amount, name: p.name }))
  for (const t of payments) {
    const [, n, total] = t.memo.match(INSTALLMENT)!
    if (n === total && t.amount < 0) ending.push({ month: addMonths(cur, 1), amount: -t.amount, name: displayName(t.description) })
  }
  const frees: FreeUp[] = []
  for (let i = 1; i < FORWARD_MONTHS; i++) {
    const m = addMonths(cur, i)
    const list = ending.filter((e) => e.month === m).sort((a, b) => b.amount - a.amount)
    if (list.length) frees.push({ month: m, amount: list.reduce((s, e) => s + e.amount, 0), names: [...new Set(list.map((e) => e.name))] })
  }

  const chargedNow = month.filter(isFixed)
  return {
    basis,
    income: paid.length ? typical : budget || null,
    incomeMonths: paid.map((f) => f.month),
    flexible: median(flexFrom.map((f) => flexibleIn(f.month))),
    flexibleMonths: flexFrom.map((f) => f.month),
    bank: paid.length ? 'ok' : !bankTo ? 'none' : stale ? 'stale' : 'no-income',
    items,
    unknown: found.filter((r) => r.unknown),
    plans,
    frees,
    now: {
      month: cur,
      fixed: spend(chargedNow),
      charged: chargedNow.map((t) => t.merchant),
      installments: Math.max(0, spend(payments)),
      flexible: flexibleIn(cur),
    },
  }
}

/**
 * This month and the next 5. Free = income - fixed - installments - flexible.
 *
 * This month is a whole month too, not "what's left from today": what already went out, plus what is still
 * expected. A subscription counts once: its real charge if it already came, otherwise the usual one, whether it
 * is still expected or was probably charged on a day the bank file doesn't reach yet.
 * A plan's payment is either in the rows (paid) or still unpaid, never both. Flexible is the typical amount,
 * or what was already spent when that is more.
 *
 * `off` holds the subscriptions switched off in the simulation. That starts next month: this month's
 * charges mostly happened.
 */
export function forwardMonths(f: Forward, off: ReadonlySet<string> = new Set()): ForwardMonth[] {
  return Array.from({ length: FORWARD_MONTHS }, (_, i) => {
    const month = addMonths(f.now.month, i)
    const items = i === 0 ? f.items.filter((r) => !f.now.charged.includes(r.merchant)) : f.items.filter((r) => !off.has(r.merchant))
    const fixed = items.reduce((s, r) => s + r.amount, i === 0 ? f.now.fixed : 0)
    const installments = f.plans.reduce((s, p) => s + paymentIn(p, month), i === 0 ? f.now.installments : 0)
    const flexible = i === 0 ? Math.max(f.flexible, f.now.flexible) : f.flexible
    return { month, fixed, installments, flexible, free: f.income === null ? null : f.income - fixed - installments - flexible }
  })
}
