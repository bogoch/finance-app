// Merchants the app can't recognise by itself: which ones to ask Claude about, and the asking.
// Only names of card merchants and the lists to choose from are sent: no amounts, dates, accounts or bank rows.
import { KINDS, isKind, kindByName } from './kinds.ts'
import { NON_SPENDING, OTHER, categoryResolver, type MerchantGuess, type Tx } from './model.ts'
import { storedToken } from './google.ts'
import type { Data } from './store.ts'

export const MERCHANTS_URL = 'https://finance-merchants.beitar-alerts.workers.dev/merchants'
export const BATCH = 40 // the most the server takes at once
const MAX_NAME = 80

/** Card merchants with a missing category or an unknown building that Claude hasn't been asked about, newest first. */
export function unknownMerchants(d: Data, txs: Tx[]): string[] {
  const { merchantGuesses, buildingKinds } = d.settings
  const rules = new Map(d.rules)
  const transfers = categoryResolver(d.settings)('העברות')
  const out = new Set<string>()
  const done = new Set<string>()
  for (const t of txs) {
    const m = t.merchant
    if (t.source !== 'card' || t.amount >= 0 || m.length < 2 || m.length > MAX_NAME || done.has(m)) continue
    done.add(m)
    // The name of a transfer can be the name of a person.
    if (Object.hasOwn(merchantGuesses, m) || NON_SPENDING.has(t.category) || (t.category === transfers && transfers !== OTHER)) continue
    const noCategory = t.category === OTHER && !rules.has(m)
    const noKind = !kindByName(t.description) && !isKind(buildingKinds[m])
    if (noCategory || noKind) out.add(m)
  }
  return [...out]
}

/** Asks Claude about up to BATCH names. A name it couldn't place is saved as "other", so it isn't asked again. */
export async function askMerchants(names: string[], categories: string[]): Promise<Record<string, MerchantGuess>> {
  const token = storedToken()
  if (!token) throw new Error('sign_in')
  const res = await fetch(MERCHANTS_URL, {
    method: 'POST',
    signal: AbortSignal.timeout(60_000),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ names, categories: [...new Set([...categories, OTHER])], kinds: KINDS }),
  })
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new Error(String(body?.error ?? res.status))
  if (!Array.isArray(body?.merchants) || body.merchants.length !== names.length) throw new Error('bad_answer')
  return Object.fromEntries(names.map((name, i): [string, MerchantGuess] => {
    const { category, kind } = body.merchants[i] ?? {}
    return [name, [typeof category === 'string' ? category : OTHER, isKind(kind) ? kind : 'tower']]
  }))
}
