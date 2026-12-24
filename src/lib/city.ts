// "העיר שלך": the last 12 months as a city. A merchant is a building, a category is a neighbourhood,
// and the money that was left grows the park. Pure logic, no DOM and no 3D here.
import { INCOME, NON_SPENDING, addMonths, displayName, isSpending, merchantKey, monthKey, upTo, type Tx } from './model.ts'
import { bankAsOf, findRecurring } from './recurring.ts'
import { kindOf, volumeOf, type Kind } from './kinds.ts'

export const CITY_MONTHS = 12
export const MAX_DISTRICTS = 8
export const MAX_BUILDINGS = 12 // in one neighbourhood
export const MAX_TREES = 90
export const LIT_DAYS = 35 // windows stay lit this long after a charge
export const SMALL = 'קטגוריות קטנות'
const DAY = 86400000

export type Building = {
  id: string
  merchant: string | null // null for the building that holds the smallest merchants together
  name: string
  category: string
  district: number
  guess: Kind // the building that fits its name or category; the user can pick another
  monthly: boolean
  bank: boolean // its charges come from the bank file, so nothing is known after the file's last day
  charges: { day: number; amount: number; sum: number }[] // positive = money out; sum = so far
  peak: number // the most it ever reached; its plot
}
export type District = { name: string; total: number }
export type City = {
  start: string
  days: number // the last day's index is days - 1
  districts: District[]
  buildings: Building[]
  spent: number[] // total spending so far, per day
  saved: number[] | null // money left so far, per day; null when income isn't known
  savedTo: string // the last day the money left is known for
  treeValue: number
  bankDay: number // index of the last day in the bank file, -1 without one
}

const parse = (iso: string) => Date.parse(iso + 'T00:00:00Z')
export const dayIndex = (start: string, date: string) => Math.round((parse(date) - parse(start)) / DAY)
export const dateAt = (start: string, day: number) => new Date(parse(start) + day * DAY).toISOString().slice(0, 10)

/** Running total per day. */
function running(rows: { day: number; amount: number }[], days: number): number[] {
  const out = new Array<number>(days).fill(0)
  for (const r of rows) out[r.day] += r.amount
  for (let i = 1; i < days; i++) out[i] += out[i - 1]
  return out
}

function charges(list: Tx[], start: string): Building['charges'] {
  let sum = 0
  return list
    .map((t) => ({ day: dayIndex(start, t.date), amount: -t.amount }))
    .sort((a, b) => a.day - b.day)
    .map((c) => ({ ...c, sum: (sum += c.amount) }))
}

/**
 * Money left, from full months only: ones where both the cards and the bank file have data.
 * A month without either would look like pure saving or pure loss. After the bank file's last day it stays as it was.
 */
function savings(txs: Tx[], start: string, days: number, bankTo: string | null): number[] | null {
  if (!bankTo) return null
  const cards = txs.filter((t) => t.source === 'card')
  const oldest = (list: Tx[]) => list.reduce((m, t) => (!m || t.date < m ? t.date : m), '')
  const cardFrom = oldest(cards)
  const bankFrom = oldest(txs.filter((t) => t.source === 'bank'))
  const full = (m: string) => (!cardFrom || cardFrom <= `${m}-07`) && bankFrom <= `${m}-10`
  const known = txs.filter((t) => t.date >= start && t.date <= bankTo && full(monthKey(t.date)))
  if (!known.some((t) => t.category === INCOME)) return null
  return running(
    known.filter((t) => t.category === INCOME || !NON_SPENDING.has(t.category)).map((t) => ({ day: dayIndex(start, t.date), amount: t.amount })),
    days,
  )
}

/** The city as of today, or null when there is no spending to show. */
export function buildCity(all: Tx[], today: string): City | null {
  const past = upTo(all, today)
  const from = `${addMonths(monthKey(today), 1 - CITY_MONTHS)}-01`
  const txs = past.filter((t) => t.date >= from && isSpending(t))
  if (!txs.length) return null
  // With a short history the city starts in its first month, not with empty land.
  const start = `${monthKey(txs.reduce((m, t) => (t.date < m ? t.date : m), today))}-01`
  const days = dayIndex(start, today) + 1
  const monthly = new Set(findRecurring(past, today).filter((r) => r.active).map((r) => r.merchant))

  const groups = new Map<string, Tx[]>()
  for (const t of txs) {
    const key = `${t.category}\n${merchantKey(t)}`
    groups.set(key, [...(groups.get(key) ?? []), t])
  }
  const made = [...groups].map(([id, list]) => {
    const c = charges(list, start)
    const latest = list.reduce((a, b) => (b.date > a.date ? b : a))
    return {
      id, list, charges: c, category: latest.category, merchant: merchantKey(latest), name: displayName(latest.description) || latest.category,
      guess: kindOf(latest.description, latest.category, latest.claude), monthly: monthly.has(latest.merchant), bank: list.every((t) => t.source === 'bank'),
      peak: Math.max(...c.map((x) => x.sum)), total: c[c.length - 1].sum,
    }
  }).filter((b) => b.peak >= 1) // only refunds: nothing was built

  const totals = new Map<string, number>()
  for (const b of made) totals.set(b.category, (totals.get(b.category) ?? 0) + b.total)
  const order = [...totals].sort((a, b) => b[1] - a[1])
  const own = order.length > MAX_DISTRICTS ? order.slice(0, MAX_DISTRICTS - 1) : order
  const rest = order.slice(own.length)
  const districts: District[] = own.map(([name, total]) => ({ name, total }))
  if (rest.length) districts.push({ name: SMALL, total: rest.reduce((s, [, t]) => s + t, 0) })
  if (!districts.length) return null

  const buildings: Building[] = []
  districts.forEach((d, district) => {
    const inside = made.filter((b) => (rest.length && district === districts.length - 1 ? rest.some(([c]) => c === b.category) : b.category === d.name)).sort((a, b) => b.peak - a.peak)
    const big = inside.length > MAX_BUILDINGS ? inside.slice(0, MAX_BUILDINGS - 1) : inside
    const small = inside.slice(big.length)
    for (const { id, merchant, name, category, guess, monthly, bank, charges, peak } of big) buildings.push({ id, merchant, name, category, district, guess, monthly, bank, charges, peak })
    if (small.length) {
      const c = charges(small.flatMap((b) => b.list), start)
      buildings.push({ id: `${d.name}\n*`, merchant: null, name: `עוד ${small.length} בתי עסק קטנים`, category: d.name, district, guess: 'tower', monthly: false, bank: small.every((b) => b.bank), charges: c, peak: Math.max(1, ...c.map((x) => x.sum)) })
    }
  })

  const bankTo = bankAsOf(past, today)
  const saved = savings(past, start, days, bankTo)
  const most = Math.max(0, ...(saved ?? []))
  return {
    start, days, districts, buildings,
    spent: running(txs.map((t) => ({ day: dayIndex(start, t.date), amount: -t.amount })), days),
    saved,
    savedTo: bankTo ?? '',
    treeValue: [500, 1000, 2000, 5000, 10000].find((v) => most / v <= MAX_TREES) ?? Math.ceil(most / MAX_TREES),
    bankDay: bankTo ? dayIndex(start, bankTo) : -1,
  }
}

export type At = { total: number; count: number; last: number }

/** A building on one day: what was spent there so far, in how many charges, and the day of the latest. */
export function at(b: Building, day: number): At {
  let lo = 0
  let hi = b.charges.length
  while (lo < hi) {
    const k = (lo + hi) >> 1
    if (b.charges[k].day <= day) lo = k + 1
    else hi = k
  }
  return lo ? { total: b.charges[lo - 1].sum, count: lo, last: b.charges[lo - 1].day } : { total: 0, count: 0, last: -1 }
}

/** Days without a charge. For a bank merchant the days after the file's end don't count: nothing is known about them. */
export const quietDays = (c: City, b: Building, day: number, now: At) => Math.max(0, (b.bank ? Math.min(day, c.bankDay) : day) - now.last)

export const treesOn = (c: City, day: number) => (c.saved ? Math.max(0, Math.min(MAX_TREES, Math.floor(c.saved[day] / c.treeValue))) : 0)

/** Spending at a building per calendar month, up to a day. */
export function perMonth(c: City, b: Building, day: number): { month: string; total: number }[] {
  const first = monthKey(c.start)
  const count = Array.from({ length: CITY_MONTHS }, (_, i) => addMonths(first, i)).filter((m) => `${m}-01` <= dateAt(c.start, c.days - 1))
  const sums = new Map<string, number>()
  for (const x of b.charges) if (x.day <= day) { const m = monthKey(dateAt(c.start, x.day)); sums.set(m, (sums.get(m) ?? 0) + x.amount) }
  return count.map((month) => ({ month, total: sums.get(month) ?? 0 }))
}

export const BLOCK = 46
export const YARD = BLOCK - 5
const WIDEST = 15 // also keeps the tallest building under the top of the screen
const SMALLEST = 3
export type Plot = { x: number; z: number; side: number }

/**
 * Where buildings stand, relative to the middle of their block, and how wide they are.
 * More money, bigger building. The width follows the fourth root, so small merchants stay big enough to recognise.
 * All of them shrink together until the fullest block fits. In a block the biggest stand at the back.
 */
export function layout(c: City, kinds: Kind[]): { plots: Plot[]; size: (i: number, now: At) => number } {
  const bulk = (i: number, total: number) => (Math.max(1, total) / volumeOf(kinds[i])) ** 0.25
  const all = c.buildings.map((b, i) => ({ i, district: b.district, bulk: bulk(i, b.peak) }))
  let scale = WIDEST / Math.max(...all.map((b) => b.bulk))
  for (let least = SMALLEST; ; scale *= 0.97, least *= 0.99) {
    const side = (b: { bulk: number }) => Math.max(least, scale * b.bulk)
    const plots: Plot[] = []
    let fits = true
    for (let d = 0; d < c.districts.length; d++) {
      const list = all.filter((b) => b.district === d).sort((a, b) => b.bulk - a.bulk)
      const perRow = Math.ceil(Math.sqrt(list.length))
      const rows = Array.from({ length: Math.ceil(list.length / perRow) }, (_, r) => list.slice(r * perRow, (r + 1) * perRow))
      const depth = rows.reduce((s, r) => s + side(r[0]) + 1.4, 0)
      const width = (r: typeof list) => r.reduce((s, b) => s + side(b) + 1, 0)
      if (depth > YARD || rows.some((r) => width(r) > YARD)) fits = false
      let z = -YARD / 2
      for (const r of rows) {
        const deep = side(r[0]) + 1.4 + (YARD - depth) / rows.length
        const gap = 1 + (YARD - width(r)) / r.length
        let x = -YARD / 2
        for (const b of r) {
          const s = side(b)
          plots[b.i] = { x: x + (s + gap) / 2, z: z + deep / 2, side: s }
          x += s + gap
        }
        z += deep
      }
    }
    if (fits) return { plots, size: (i, now) => (now.count ? Math.max(least, scale * bulk(i, now.total)) : 0) }
  }
}
