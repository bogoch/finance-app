// Loads everything from the sheet, keeps a local cache, and writes changes back.
import { batchGet, append, ensureTab, overwrite, storedToken, AuthError } from './google.ts'
import { DEFAULT_SETTINGS, NON_SPENDING, OTHER, rowsToTxs, parseDate, type Settings, type Tx } from './model.ts'

const SHEET_KEY = 'fa.sheetId'
const CACHE_KEY = 'fa.cache'

export type Data = {
  rows: unknown[][] // raw _moneyman rows, header first
  rules: [string, string][]
  settings: Settings
  dismissed: string[]
  lastRun: string | null // ISO timestamp of the last scrape
  loadedAt: number
}

export const getSheetId = () => localStorage.getItem(SHEET_KEY)
export const setSheetId = (id: string) => localStorage.setItem(SHEET_KEY, id)
export const clearAll = () => {
  localStorage.removeItem(SHEET_KEY)
  localStorage.removeItem(CACHE_KEY)
}

export function cached(): Data | null {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null')
  } catch {
    return null
  }
}

function saveCache(d: Data) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(d))
  } catch {
    /* storage full: skip cache */
  }
}

function parseSettings(rows: unknown[][]): Settings {
  const s: Settings = { ...DEFAULT_SETTINGS }
  for (const [k, v] of rows.slice(1)) {
    if (k === 'budget') s.budget = Number(v) > 0 ? Number(v) : null
    if (k === 'alertThreshold' && Number(v) > 0) s.alertThreshold = Number(v)
    if (k === 'categories') {
      try {
        const list = JSON.parse(String(v))
        if (Array.isArray(list) && list.length) s.categories = list.map(String)
      } catch {
        /* keep defaults */
      }
    }
  }
  return s
}

function lastRunFrom(status: unknown[][] | undefined, rows: unknown[][]): string | null {
  const fromStatus = status?.find((r) => r[0] === 'last_run')?.[1]
  if (fromStatus) return String(fromStatus)
  // Fallback: newest "scraped at" date in the data (date only).
  const idx = (rows[0] ?? []).indexOf('scraped at')
  const by = (rows[0] ?? []).indexOf('scraped by')
  let best: string | null = null
  for (const r of rows.slice(1)) {
    if (r[by] === 'bank-upload') continue
    const d = parseDate(r[idx])
    if (d && (!best || d > best)) best = d
  }
  return best
}

export async function load(sheetId: string): Promise<Data> {
  const token = storedToken()
  if (!token) throw new AuthError('צריך להתחבר.')
  const r = await batchGet(token, sheetId, ['_moneyman!A:L', '_rules!A:B', '_settings!A:B', '_dismissed!A:A', '_status!A:B'])
  if (!r._moneyman) throw new Error('לא מצאתי בגיליון לשונית בשם _moneyman.')
  const d: Data = {
    rows: r._moneyman,
    rules: (r._rules ?? []).slice(1).filter((x) => x[0] && x[1]).map((x) => [String(x[0]), String(x[1])]),
    settings: parseSettings(r._settings ?? []),
    dismissed: (r._dismissed ?? []).slice(1).map((x) => String(x[0])),
    lastRun: lastRunFrom(r._status, r._moneyman),
    loadedAt: Date.now(),
  }
  saveCache(d)
  return d
}

export function txsOf(d: Data): Tx[] {
  // A category that is not in the user's list (deleted, or a newer built-in one) falls back to "other".
  const known = new Set([...d.settings.categories, ...NON_SPENDING])
  return rowsToTxs(d.rows, new Map(d.rules)).map((t) => (known.has(t.category) ? t : { ...t, category: OTHER }))
}

function token() {
  const t = storedToken()
  if (!t) throw new AuthError('צריך להתחבר שוב.')
  return t
}

// Re-reads the rules tab before writing, so a rule saved on another device isn't lost.
async function freshRules(sheetId: string): Promise<[string, string][]> {
  const r = await batchGet(token(), sheetId, ['_rules!A:B'])
  return (r._rules ?? []).slice(1).filter((x) => x[0] && x[1]).map((x) => [String(x[0]), String(x[1])])
}

export async function saveRule(sheetId: string, d: Data, merchant: string, category: string): Promise<Data> {
  const rules = (await freshRules(sheetId)).filter(([m]) => m !== merchant)
  rules.push([merchant, category])
  await ensureTab(token(), sheetId, '_rules', ['merchant', 'category'])
  await overwrite(token(), sheetId, '_rules', [['merchant', 'category'], ...rules])
  const nd = { ...d, rules }
  saveCache(nd)
  return nd
}

export async function deleteRule(sheetId: string, d: Data, merchant: string): Promise<Data> {
  const rules = (await freshRules(sheetId)).filter(([m]) => m !== merchant)
  await ensureTab(token(), sheetId, '_rules', ['merchant', 'category'])
  await overwrite(token(), sheetId, '_rules', [['merchant', 'category'], ...rules])
  const nd = { ...d, rules }
  saveCache(nd)
  return nd
}

export async function saveSettings(sheetId: string, d: Data, settings: Settings): Promise<Data> {
  await ensureTab(token(), sheetId, '_settings', ['key', 'value'])
  await overwrite(token(), sheetId, '_settings', [
    ['key', 'value'],
    ['budget', settings.budget ?? ''],
    ['alertThreshold', settings.alertThreshold],
    ['categories', JSON.stringify(settings.categories)],
  ])
  const nd = { ...d, settings }
  saveCache(nd)
  return nd
}

export async function dismiss(sheetId: string, d: Data, id: string): Promise<Data> {
  await ensureTab(token(), sheetId, '_dismissed', ['alert'])
  await append(token(), sheetId, '_dismissed', [[id]])
  const nd = { ...d, dismissed: [...d.dismissed, id] }
  saveCache(nd)
  return nd
}

/** Appends bank rows that are not in the sheet yet. Returns how many were added. */
export async function addBankRows(sheetId: string, d: Data, rows: (string | number)[][]): Promise<{ data: Data; added: number; skipped: number }> {
  // Compare against the sheet as it is now (another device may have uploaded the same file).
  const latest = await load(sheetId)
  d = { ...latest, settings: d.settings }
  const hashIdx = (d.rows[0] ?? []).indexOf('hash')
  const existing = new Set(d.rows.slice(1).map((r) => String(r[hashIdx] ?? '')))
  const seenNow = new Set<string>()
  const fresh = rows.filter((r) => {
    const h = String(r[6])
    if (existing.has(h) || seenNow.has(h)) return false
    seenNow.add(h)
    return true
  })
  if (fresh.length) await append(token(), sheetId, '_moneyman', fresh)
  const nd = { ...d, rows: [...d.rows, ...fresh.map((r) => r.slice(0, 12))] }
  saveCache(nd)
  return { data: nd, added: fresh.length, skipped: rows.length - fresh.length }
}
