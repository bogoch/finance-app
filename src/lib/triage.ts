// Quick categorising: which merchants are still in "other", and the state of one run through them.
import { NON_SPENDING, OTHER, categoryResolver, displayName, ruleKey, type Settings, type Tx } from './model.ts'

export type TriageItem = {
  key: string // the merchant's rule key
  name: string
  count: number
  total: number
  last: string // date of the newest charge
  before?: string // the rule it had, such as one to a category that was deleted since
}

/** Merchants with charges in "other", biggest total first. A merchant whose rule says "other" was left there on purpose. */
export function triageItems(txs: Tx[], rules: [string, string][]): TriageItem[] {
  const own = new Map(rules)
  const items = new Map<string, TriageItem>()
  for (const t of txs) {
    const key = ruleKey(t)
    if (t.category !== OTHER || t.amount >= 0 || !key || own.get(key) === OTHER) continue
    const it = items.get(key) ?? { key, name: '', count: 0, total: 0, last: '', before: own.get(key) }
    it.count++
    it.total -= t.amount
    if (t.date > it.last) {
      it.last = t.date
      it.name = displayName(t.description)
    }
    items.set(key, it)
  }
  return [...items.values()].sort((a, b) => b.total - a.total)
}

/**
 * A guess for a merchant: what the user chose for most of the merchants with the same card category.
 * Needs at least two of them. "Other" counts as a choice but is never the guess.
 */
export function suggestCategory(key: string, txs: Tx[], rules: [string, string][], settings: Settings): string | null {
  const cardCategory = txs.find((t) => ruleKey(t) === key && t.cardCategory)?.cardCategory
  if (!cardCategory) return null
  const own = new Map(rules)
  const resolve = categoryResolver(settings)
  const alike = new Set(txs.filter((t) => t.amount < 0 && t.cardCategory === cardCategory).map(ruleKey))
  alike.delete(key)
  const votes = new Map<string, number>()
  let all = 0
  for (const k of alike) {
    const rule = own.get(k)
    if (!rule) continue
    const category = resolve(rule)
    if (category === OTHER && rule !== OTHER) continue // its category was deleted
    all++
    votes.set(category, (votes.get(category) ?? 0) + 1)
  }
  for (const [category, n] of votes) {
    if (n >= 2 && n * 2 > all && category !== OTHER && !NON_SPENDING.has(category)) return category
  }
  return null
}

export type Choice = { category: string }
export type Triage = {
  items: TriageItem[] // in the order they are shown
  at: number // items.length = the summary
  choices: Map<string, Choice>
  failed: Set<string> // came back because the save failed
}

export const startTriage = (items: TriageItem[]): Triage => ({ items, at: 0, choices: new Map(), failed: new Set() })

const without = (s: Triage, key: string) => {
  const choices = new Map(s.choices)
  const failed = new Set(s.failed)
  choices.delete(key)
  failed.delete(key)
  return { choices, failed }
}

export function choose(s: Triage, choice: Choice): Triage {
  const { key } = s.items[s.at]
  const next = without(s, key)
  next.choices.set(key, choice)
  return { ...s, ...next, at: s.at + 1 }
}

export const skip = (s: Triage): Triage => ({ ...s, at: Math.min(s.at + 1, s.items.length) })

/** Back to the previous merchant, without the choice made for it. */
export const back = (s: Triage): Triage => (s.at ? { ...s, ...without(s, s.items[s.at - 1].key), at: s.at - 1 } : s)

/** The save failed: the merchant goes to the end of the line, and the one on screen stays there. */
export function requeue(s: Triage, key: string, choice: Choice): Triage {
  const i = s.items.findIndex((x) => x.key === key)
  if (i < 0 || s.choices.get(key) !== choice) return s
  const { choices, failed } = without(s, key)
  failed.add(key)
  return { items: [...s.items.filter((x) => x.key !== key), s.items[i]], at: i < s.at ? s.at - 1 : s.at, choices, failed }
}

/** An undo failed, so the choice still stands. */
export const restore = (s: Triage, key: string, choice: Choice): Triage =>
  s.choices.has(key) ? s : { ...s, choices: new Map(s.choices).set(key, choice) }

export function triageSummary(s: Triage) {
  const of = (left: boolean) => s.items.filter((x) => s.choices.has(x.key) && (s.choices.get(x.key)!.category === OTHER) === left)
  const moved = of(false)
  return {
    moved: moved.length,
    amount: moved.reduce((sum, x) => sum + x.total, 0),
    left: of(true).length,
    skipped: s.items.length - s.choices.size,
  }
}
