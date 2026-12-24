// Loads everything from the sheet, keeps a local cache, and writes changes back.
import { batchGet, append, ensureTab, overwrite, storedToken, AuthError } from './google.ts'
import { DEFAULT_SETTINGS, NON_SPENDING, OTHER, categoryResolver, currentBudgets, rowsToTxs, parseDate, type MerchantGuess, type Settings, type Tx } from './model.ts'
import { VISIT_KEY } from './visit.ts'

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
  localStorage.removeItem(VISIT_KEY)
  latest = null
}

// The newest data in this tab. Writes build on it, not on the data the screen had when it was tapped.
let latest: Data | null = null

export function cached(): Data | null {
  try {
    if (!latest) {
      const d: Data | null = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null')
      latest = d && { ...d, settings: { ...DEFAULT_SETTINGS, ...d.settings } } // saved by an older version: some settings are missing
    }
  } catch {
    /* broken cache: load again */
  }
  return latest
}

function commit(d: Data): Data {
  latest = d
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(d))
  } catch {
    /* storage full: skip cache */
  }
  return d
}

// Everything that writes to the sheet goes through this queue, one job at a time.
let tail: Promise<unknown> = Promise.resolve()
let queued = 0 // jobs waiting or running
let jobs = 0 // jobs ever started, so a load can tell that a write happened meanwhile

export function enqueue<T>(job: () => Promise<T>): Promise<T> {
  batch = null
  queued++
  jobs++
  const p = tail.then(job).finally(() => queued--)
  tail = p.catch(() => {}) // a failed write must not block the next one
  return p
}

/** Resolves when no write is waiting or running. */
export async function writesDone() {
  while (queued) await tail
}

// Only plain name-to-name pairs are kept: "other" and the non-spending names always mean themselves.
function parseAliases(v: unknown): Record<string, string> {
  try {
    const o = JSON.parse(String(v))
    if (!o || typeof o !== 'object' || Array.isArray(o)) return {}
    const fixed = (c: string) => c === OTHER || NON_SPENDING.has(c)
    return Object.fromEntries(Object.entries(o).filter((e): e is [string, string] => typeof e[1] === 'string' && !!e[1] && !fixed(e[0]) && !fixed(e[1])))
  } catch {
    return {}
  }
}

function parseKinds(v: unknown): Record<string, string> {
  try {
    const o = JSON.parse(String(v))
    if (!o || typeof o !== 'object' || Array.isArray(o)) return {}
    return Object.fromEntries(Object.entries(o).filter((e): e is [string, string] => typeof e[1] === 'string'))
  } catch {
    return {}
  }
}

function parseGuesses(v: unknown): Record<string, MerchantGuess> {
  try {
    const o = JSON.parse(String(v))
    if (!o || typeof o !== 'object' || Array.isArray(o)) return {}
    const ok = (g: unknown): g is MerchantGuess => Array.isArray(g) && g.length === 2 && g.every((x) => typeof x === 'string') && !NON_SPENDING.has(g[0])
    return Object.fromEntries(Object.entries(o).filter((e): e is [string, MerchantGuess] => ok(e[1])))
  } catch {
    return {}
  }
}

function parseNames(v: unknown): string[] {
  try {
    const list = JSON.parse(String(v))
    return Array.isArray(list) ? [...new Set(list.filter((x) => typeof x === 'string'))] : []
  } catch {
    return []
  }
}

function parseSettings(rows: unknown[][]): Settings {
  const s: Settings = { ...DEFAULT_SETTINGS }
  let budgets: unknown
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
    if (k === 'aliases') s.aliases = parseAliases(v)
    if (k === 'notRecurring') s.notRecurring = parseNames(v)
    if (k === 'buildingKinds') s.buildingKinds = parseKinds(v)
    if (k === 'merchantGuesses') s.merchantGuesses = parseGuesses(v)
    if (k === 'categoryBudgets') {
      try {
        budgets = JSON.parse(String(v))
      } catch {
        /* no budgets */
      }
    }
  }
  s.categoryBudgets = currentBudgets(budgets, s) // needs the categories and aliases, which may come later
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

async function read(sheetId: string): Promise<Data> {
  const token = storedToken()
  if (!token) throw new AuthError('צריך להתחבר.')
  const r = await batchGet(token, sheetId, ['_moneyman!A:L', '_rules!A:B', '_settings!A:B', '_dismissed!A:A', '_status!A:B'])
  if (!r._moneyman) throw new Error('לא מצאתי בגיליון לשונית בשם _moneyman.')
  return {
    rows: r._moneyman,
    rules: (r._rules ?? []).slice(1).filter((x) => x[0] && x[1]).map((x) => [String(x[0]), String(x[1])]),
    settings: parseSettings(r._settings ?? []),
    dismissed: (r._dismissed ?? []).slice(1).map((x) => String(x[0])),
    lastRun: lastRunFrom(r._status, r._moneyman),
    loadedAt: Date.now(),
  }
}

let reads = 0
let newest = 0 // number of the latest-started read that was kept

/** Reads the sheet. A read that overlapped a write, or was overtaken by a newer read, may hold old values and is repeated. */
export async function load(sheetId: string): Promise<Data> {
  if (!queued) {
    const before = jobs
    const n = ++reads
    const d = await read(sheetId)
    if (jobs === before && n > newest) {
      newest = n
      return commit(d)
    }
  }
  return enqueue(async () => commit(await read(sheetId)))
}

export function txsOf(d: Data): Tx[] {
  const resolve = categoryResolver(d.settings)
  const hidden = new Set(d.settings.notRecurring)
  return rowsToTxs(d.rows, new Map(d.rules), d.settings.merchantGuesses).map((t) => ({
    ...t, category: resolve(t.category), notRecurring: hidden.has(t.merchant),
    ...(t.claude && { claude: { ...t.claude, category: resolve(t.claude.category) } }),
  }))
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

// Rule changes that wait for their turn, so quick taps become one write.
let batch: { sheetId: string; changes: Map<string, string | null>; saved: Promise<Data> } | null = null

/**
 * Saves several rules at once; null deletes one. Calls made before the write starts join it, and succeed or
 * fail together with it. Any other job closes the batch, so changes are always written in the order they were made.
 */
export function saveRules(sheetId: string, d: Data, changes: [merchant: string, category: string | null][]): Promise<Data> {
  if (batch?.sheetId !== sheetId) {
    const mine = new Map<string, string | null>()
    const close = () => {
      if (batch?.changes === mine) batch = null
    }
    const saved = enqueue(async () => {
      const fresh = await freshRules(sheetId)
      close()
      const set = [...mine].filter((c): c is [string, string] => c[1] !== null)
      const rules = [...fresh.filter(([m]) => !mine.has(m)), ...set]
      await ensureTab(token(), sheetId, '_rules', ['merchant', 'category'])
      await overwrite(token(), sheetId, '_rules', [['merchant', 'category'], ...rules])
      return commit({ ...(latest ?? d), rules })
    }).finally(close)
    batch = { sheetId, changes: mine, saved }
  }
  for (const [merchant, category] of changes) batch!.changes.set(merchant, category)
  return batch!.saved
}

export const saveRule = (sheetId: string, d: Data, merchant: string, category: string): Promise<Data> => saveRules(sheetId, d, [[merchant, category]])

export const deleteRule = (sheetId: string, d: Data, merchant: string): Promise<Data> => saveRules(sheetId, d, [[merchant, null]])

/** The saved rule of a merchant, if any. */
export const ruleOf = (d: Data, merchant: string) => d.rules.filter(([m]) => m === merchant).pop()?.[1]

/** Categories that were renamed in place between two versions of the list: old name to new name. */
function renames(from: string[], to: string[]): Map<string, string> {
  if (from.length !== to.length) return new Map()
  return new Map(from.flatMap((c, i): [string, string][] => (!to.includes(c) && !from.includes(to[i]) ? [[c, to[i]]] : [])))
}

/**
 * The alias map after some renames. Every older name points straight at the current one, so a middle
 * name can be used again for something else. A name that is in the list is not an alias.
 */
function nextAliases(now: Settings, renamed: Map<string, string>, list: string[]): Record<string, string> {
  const map = new Map(Object.entries(now.aliases).filter(([old]) => !now.categories.includes(old)))
  for (const [from, to] of renamed) {
    for (const [old, target] of map) if (target === from) map.set(old, to)
    map.set(from, to)
  }
  return Object.fromEntries([...map].filter(([old]) => !list.includes(old)))
}

/**
 * New content for the _settings tab: the changed keys are updated in place, every other row stays as it is.
 * patch.categoryBudgets holds only the categories to change (0 removes), so two devices don't undo each other.
 * shownCategories is the list the user edited; categories added or removed in the sheet since then are kept that way.
 */
export function mergeSettings(rows: unknown[][], patch: Partial<Settings>, shownCategories: string[]): unknown[][] {
  const now = parseSettings(rows)
  const next = { ...now, ...patch }
  if (patch.categories) {
    const theirs = renames(shownCategories, now.categories)
    const resolve = categoryResolver(now)
    for (const c of shownCategories) {
      const name = resolve(c) // renamed elsewhere, also when the list changed in other ways
      if (name !== OTHER && !shownCategories.includes(name)) theirs.set(c, name)
    }
    const mine = renames(shownCategories, patch.categories)
    const list = [...new Set(patch.categories.map((c) => theirs.get(c) ?? c))]
      .filter((c) => now.categories.includes(c) || !shownCategories.includes(c))
    // Renamed again before the first rename was saved: the last name wins.
    const replaced = [...mine.keys()].map((c) => theirs.get(c))
    const added = now.categories.filter((c) => !shownCategories.includes(c) && !list.includes(c) && !replaced.includes(c))
    const at = list.indexOf(OTHER)
    list.splice(at < 0 ? list.length : at, 0, ...added)
    next.categories = list
    const renamed = new Map(mine)
    for (const [c, to] of mine) if (theirs.has(c)) renamed.set(theirs.get(c)!, to)
    next.aliases = nextAliases(now, renamed, list)
  }
  const current = categoryResolver(next)
  const budgets = new Map(Object.entries(now.categoryBudgets))
  for (const [c, amount] of Object.entries(patch.categoryBudgets ?? {})) {
    const name = current(c) // the category may have been renamed or deleted on another device
    if (name !== OTHER || c === OTHER) budgets.set(name, amount)
  }
  next.categoryBudgets = currentBudgets(Object.fromEntries(budgets), next)
  const values = new Map<unknown, unknown>([
    ['budget', next.budget ?? ''],
    ['alertThreshold', next.alertThreshold],
    ['categories', JSON.stringify(next.categories)],
  ])
  // Written only when they changed: most sheets never need these rows.
  if (JSON.stringify(next.aliases) !== JSON.stringify(now.aliases)) values.set('aliases', JSON.stringify(next.aliases))
  if (JSON.stringify(next.notRecurring) !== JSON.stringify(now.notRecurring)) values.set('notRecurring', JSON.stringify(next.notRecurring))
  if (JSON.stringify(next.categoryBudgets) !== JSON.stringify(now.categoryBudgets)) values.set('categoryBudgets', JSON.stringify(next.categoryBudgets))
  if (JSON.stringify(next.buildingKinds) !== JSON.stringify(now.buildingKinds)) values.set('buildingKinds', JSON.stringify(next.buildingKinds))
  if (JSON.stringify(next.merchantGuesses) !== JSON.stringify(now.merchantGuesses)) values.set('merchantGuesses', JSON.stringify(next.merchantGuesses))
  const [header = ['key', 'value'], ...body] = rows
  const out = body.map((r) => (values.has(r[0]) ? [r[0], values.get(r[0]), ...r.slice(2)] : r))
  for (const [k, v] of values) if (!body.some((r) => r[0] === k)) out.push([k, v])
  return [header, ...out]
}

/** `patch` can be a function of the settings in the sheet right now, for a change to a part of one. */
export function saveSettings(sheetId: string, d: Data, patch: Partial<Settings> | ((now: Settings) => Partial<Settings>)): Promise<Data> {
  return enqueue(async () => {
    await ensureTab(token(), sheetId, '_settings', ['key', 'value'])
    const current = (await batchGet(token(), sheetId, ['_settings!A:Z']))._settings
    if (!current) throw new Error('לא הצלחתי לקרוא את ההגדרות מהגיליון. נסה שוב.')
    const rows = mergeSettings(current, typeof patch === 'function' ? patch(parseSettings(current)) : patch, d.settings.categories)
    await overwrite(token(), sheetId, '_settings', rows as (string | number)[][])
    return commit({ ...(latest ?? d), settings: parseSettings(rows) })
  })
}

/** The settings after the user says whether a merchant is a monthly charge. */
export const withRecurring = (s: Settings, merchant: string, recurring: boolean): Settings => {
  const others = s.notRecurring.filter((m) => m !== merchant)
  return { ...s, notRecurring: recurring ? others : [...others, merchant] }
}

export const saveRecurring = (sheetId: string, d: Data, merchant: string, recurring: boolean): Promise<Data> =>
  saveSettings(sheetId, d, (now) => ({ notRecurring: withRecurring(now, merchant, recurring).notRecurring }))

/** The building the user picked for a merchant in the city. null goes back to the guess. */
export const saveKind = (sheetId: string, d: Data, merchant: string, kind: string | null): Promise<Data> =>
  saveSettings(sheetId, d, (now) => {
    const { [merchant]: _, ...others } = now.buildingKinds
    return { buildingKinds: kind ? { ...others, [merchant]: kind } : others }
  })

// Google Sheets refuses a cell of more than 50,000 characters, and with it the whole save.
export const GUESSES_LIMIT = 45_000
export const guessesFull = (s: Settings) => JSON.stringify(s.merchantGuesses).length > GUESSES_LIMIT

/** Adds what Claude chose. The user's rules and picked buildings are kept elsewhere and always win. */
export const saveGuesses = (sheetId: string, d: Data, found: Record<string, MerchantGuess>): Promise<Data> =>
  saveSettings(sheetId, d, (now) => ({ merchantGuesses: { ...now.merchantGuesses, ...found } }))

export function dismiss(sheetId: string, d: Data, id: string): Promise<Data> {
  return enqueue(async () => {
    if ((latest ?? d).dismissed.includes(id)) return latest ?? d // second tap on the same alert
    await ensureTab(token(), sheetId, '_dismissed', ['alert'])
    await append(token(), sheetId, '_dismissed', [[id]])
    const cur = latest ?? d
    return commit({ ...cur, dismissed: [...cur.dismissed, id] })
  })
}

/** Appends bank rows that are not in the sheet yet. Returns how many were added. */
export function addBankRows(sheetId: string, rows: (string | number)[][]): Promise<{ data: Data; added: number; skipped: number }> {
  return enqueue(async () => {
    // Compare against the sheet as it is now (another device may have uploaded the same file).
    const d = await read(sheetId)
    const hashIdx = (d.rows[0] ?? []).indexOf('hash')
    const seen = new Set(d.rows.slice(1).map((r) => String(r[hashIdx] ?? '')))
    const fresh = rows.filter((r) => {
      const h = String(r[6])
      if (seen.has(h)) return false
      seen.add(h)
      return true
    })
    if (fresh.length) await append(token(), sheetId, '_moneyman', fresh)
    const data = commit({ ...d, rows: [...d.rows, ...fresh.map((r) => r.slice(0, 12))] })
    return { data, added: fresh.length, skipped: rows.length - fresh.length }
  })
}
