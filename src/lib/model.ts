// Pure data logic: parsing sheet rows, categories, aggregates, alerts.
// No DOM or network here, so it can be unit-tested with node.

export type Tx = {
  id: string
  date: string // YYYY-MM-DD
  amount: number // negative = money out
  description: string
  memo: string
  cardCategory: string
  account: string
  merchant: string // normalized description, the key for category rules
  source: 'card' | 'bank'
  category: string
  added: string // the day the row was added to the sheet, YYYY-MM-DD; empty when unknown
  time: number | null // exact purchase time when the card company sends one (ms)
  notRecurring?: boolean // the user said this merchant is not a monthly charge
  claude?: { category: string; kind: string; used: boolean } // what Claude chose for this merchant, if it was asked; used = the category comes from it
}

/** What Claude chose for a merchant: its category and its building in the city. */
export type MerchantGuess = [category: string, kind: string]

export type Settings = {
  budget: number | null
  alertThreshold: number
  categories: string[]
  aliases: Record<string, string> // renamed categories: old name to new name
  notRecurring: string[] // merchants the user said are not a monthly charge
  categoryBudgets: Record<string, number> // optional monthly budget per category
  buildingKinds: Record<string, string> // the building the user picked for a merchant in the city
  merchantGuesses: Record<string, MerchantGuess> // what Claude chose, for merchants the app doesn't recognise
}

// Categories that are not spending: excluded from totals and charts.
export const INCOME = 'הכנסה'
export const CARD_PAYMENT = 'חיוב כרטיס'
export const NON_SPENDING = new Set([INCOME, CARD_PAYMENT])
export const OTHER = 'אחר'

/** Categories that can be chosen for a transaction with this amount. */
export const pickable = (categories: string[], amount: number) => [...categories, ...NON_SPENDING].filter((c) => amount > 0 || c !== INCOME)

export const DEFAULT_CATEGORIES = [
  'סופר ומכולת',
  'אוכל בחוץ',
  'רכב ותחבורה',
  'ביטוחים',
  'בריאות',
  'מנויים',
  'קניות אונליין',
  'בילויים',
  'העברות',
  'עמלות',
  'תרומות',
  'דיור וחשבונות',
  OTHER,
]

export const DEFAULT_SETTINGS: Settings = {
  budget: null,
  alertThreshold: 500,
  categories: DEFAULT_CATEGORIES,
  aliases: {},
  notRecurring: [],
  categoryBudgets: {},
  buildingKinds: {},
  merchantGuesses: {},
}

/**
 * Turns the category a rule or keyword gives into one the user has now. The list wins; a name that
 * is not in it follows the renames; one that leads nowhere (deleted, or a newer built-in) is "other".
 */
export function categoryResolver(s: Settings): (category: string) => string {
  const known = new Set([...s.categories, ...NON_SPENDING])
  const aliases = new Map(Object.entries(s.aliases ?? {})) // a cache from an older version has none
  return (category) => {
    const seen = new Set<string>()
    let c: string | undefined = category
    while (c !== undefined && !known.has(c)) {
      if (seen.has(c)) return OTHER
      seen.add(c)
      c = aliases.get(c)
    }
    return c ?? OTHER
  }
}

/**
 * The category budgets under the names the user has now: a renamed category keeps its budget, a deleted
 * one loses it. Anything that is not a positive amount is ignored.
 */
export function currentBudgets(budgets: unknown, s: Settings): Record<string, number> {
  if (!budgets || typeof budgets !== 'object' || Array.isArray(budgets)) return {}
  const resolve = categoryResolver(s)
  const out = new Map<string, number>()
  for (const [category, v] of Object.entries(budgets)) {
    const amount = typeof v === 'number' || typeof v === 'string' ? Math.round(Number(v)) : 0
    const name = resolve(category)
    const mine = name === category
    if (!(amount > 0) || !Number.isFinite(amount) || !s.categories.includes(name) || (name === OTHER && !mine)) continue
    if (mine || !out.has(name)) out.set(name, amount) // the current name wins over an old one
  }
  return Object.fromEntries(out)
}

export const cleanCategoryName = (name: string) => name.trim().replace(/\s+/g, ' ')

/** Why a name can't be used for a category (`own` is its current name when renaming), or null. */
export function categoryNameError(name: string, categories: string[], own?: string): string | null {
  const n = cleanCategoryName(name)
  if (!n) return 'צריך לכתוב שם.'
  if (n === own) return null
  if (n === OTHER || NON_SPENDING.has(n)) return `השם "${n}" שמור לאפליקציה.`
  return categories.includes(n) ? 'כבר יש קטגוריה בשם הזה.' : null
}

/** Same for a rename, which also can't take a name whose transactions now belong to another category. */
export function renameError(name: string, s: Settings, own: string): string | null {
  const error = categoryNameError(name, s.categories, own)
  if (error) return error
  const owner = categoryResolver(s)(cleanCategoryName(name))
  return owner !== OTHER && owner !== own ? `השם הזה היה של "${owner}". בחר שם אחר.` : null
}

// Built-in keyword rules, checked after the user's own rules.
const KEYWORDS: [string, string[]][] = [
  // Names that contain a word of another category come first.
  ['בריאות', ['סופר-פארם', 'סופר פארם', 'super-pharm']],
  ['דיור וחשבונות', ['סופרגז']],
  ['מנויים', ['רמי לוי תקשורת', 'רמי לוי סלולר']],
  ['סופר ומכולת', ['רמי לוי', 'שופרסל', 'סופר', 'מרקט', 'מכולת', 'ויקטורי', 'יוחננוף', 'אושר עד', 'טיב טעם', 'מזויינס', 'חנות המפעל', 'am:pm', 'am pm', 'ampm', 'yango deli', 'קרפור', 'carrefour', 'יינות ביתן', 'חצי חינם', 'מחסני השוק', 'קשת טעמים']],
  ['אוכל בחוץ', ['מסעד', 'קפה', 'פיצה', 'דומינוס', 'בורגר', 'כוורת', 'חלביה', 'סושי', 'wolt', 'וולט', 'תן ביס', '10bis', 'בלנד', 'תרבוש', 'ארומה', 'aroma espresso', 'קופיקס', 'cofix', 'לנדוור', 'מקדונלד', 'mcdonald', 'kfc', 'שווארמה', 'פלאפל', 'חומוס', 'גלידה', 'מאפיי', 'רולדין', 'סיבוס', 'cibus', 'uber eats', 'uber *eats', 'uber* eats', 'ubereats']],
  ['רכב ותחבורה', ['דלק', 'פז ', 'פז-', 'yellow', 'סונול', 'דור אלון', 'פנגו', 'מוביט', 'רב קו', 'רכבת', 'חניון', 'גט טקסי', 'gett', 'מ.התחבורה', 'סלופארק', 'cellopark', 'אחוזות החוף', 'מנהרות הכרמל', 'yango', 'uber']],
  ['ביטוחים', ['ביטוח', 'שומרה', 'איילון', 'הראל', 'מגדל', 'הפניקס', 'מנורה', 'כלל ']],
  ['בריאות', ['מכבי', 'כללית', 'מאוחדת', 'לאומית', 'פארם', 'אופטיקה', 'רופא', 'מרפאה', 'סופר-פארם']],
  ['מנויים', ['google', 'anthropic', 'claude', 'netflix', 'נטפליקס', 'spotify', 'ספוטיפיי', 'disney', 'דיסני', 'apple.com', 'icloud', 'hot mobile', 'הוט ', 'פרטנר', 'סלקום', 'פלאפון', 'openai', 'youtube', 'chatgpt', 'microsoft', 'adobe', 'dropbox', 'github', 'linkedin', 'בזק בינלאומי', 'בזק החברה', 'גולן טלקום']],
  ['קניות אונליין', ['amazon', 'amzn', 'aliexpress', 'indiegogo', 'ebay', 'shein', 'temu', 'kkstore', 'whop', 'iherb', 'asos', 'etsy']],
  ['בילויים', ['כרטיסים', 'סינמה', 'יס פלאנט', 'פאדל', 'הופעה', 'תיאטרון', 'באבא יאגה', 'קולנוע', 'תאטרון', 'מוזיאון', 'eventim']],
  ['העברות', ['bit', 'ביט', 'paybox', 'פייבוקס', 'העברה']],
  ['עמלות', ['דמי כרטיס', 'עמלה', 'דמי ניהול', 'ריבית']],
  ['תרומות', ['האגודה למען החייל', 'עמותה', 'תרומה']],
  ['דיור וחשבונות', ['שכר דירה', 'שכירות', 'ארנונה', 'חברת החשמל', 'חברת חשמל', 'תאגיד מים', 'אמישראגז', 'פזגז', 'ועד בית', 'עירית', 'עיריית', 'משכנתא', 'מי אביבים', 'הגיחון']],
]

// Hints from the category Visa Cal sends.
const CARD_CATEGORY_HINTS: Record<string, string> = {
  'מסעדות': 'אוכל בחוץ',
  'אנרגיה': 'רכב ותחבורה',
  'רפואה ובריאות': 'בריאות',
  'עמותות ותרומות': 'תרומות',
  'פנאי בילוי': 'בילויים',
  'משחקי מזל': 'בילויים',
  'אופנה': 'קניות אונליין',
  'ביטוח': 'ביטוחים',
  'תקשורת': 'מנויים',
}

export function normalizeMerchant(description: string): string {
  let s = description.trim().replace(/\s+/g, ' ')
  // "AMAZON MKTPL*123A45BC6" -> "AMAZON MKTPL"
  s = s.replace(/\*.*$/, '')
  // drop long digit runs and trailing reference codes
  s = s.replace(/\b[A-Z0-9]*\d[A-Z0-9]{4,}\b/gi, '').replace(/\d{3,}/g, '')
  return s.replace(/\s+/g, ' ').trim().toLowerCase()
}

// Latin keywords must start a word ("bit" must not match "orbit"); Hebrew ones match anywhere,
// since Hebrew merchant names often glue prefixes and suffixes to the word.
function hasWord(text: string, word: string): boolean {
  const w = word.toLowerCase().trim()
  if (!/^[a-z0-9 .\-]+$/.test(w)) return text.includes(w)
  const esc = w.replace(/[.\-]/g, (c) => '\\' + c)
  return new RegExp(`(^|[^a-z])${esc}`).test(text)
}

const CARD_BILL = /^(ישראכרט|כאל|כ\.א\.ל|לאומי קארד|מקס|max|ויזה|אמריקן|דיינרס|כרטיסי אשראי)/i

/**
 * Key of the user's rule for a transaction: "merchant" for money out, "+merchant" for money in,
 * so categorising a transfer you sent doesn't touch the ones you received.
 */
export function ruleKey(tx: Pick<Tx, 'merchant' | 'amount'>): string {
  return tx.amount > 0 && tx.merchant ? '+' + tx.merchant : tx.merchant
}

/** The other way round, for showing a saved rule. */
export function parseRuleKey(key: string): { merchant: string; moneyIn: boolean } {
  const moneyIn = key.startsWith('+')
  return { merchant: moneyIn ? key.slice(1) : key, moneyIn }
}

// The user's rule that applies to a transaction, if any.
function ownRule(tx: Pick<Tx, 'merchant' | 'source' | 'amount'>, rules: Map<string, string>): string | undefined {
  const plain = rules.get(tx.merchant)
  if (tx.amount <= 0) return plain === INCOME ? undefined : plain // older rules could mark purchases as income
  const own = rules.get(ruleKey(tx))
  if (own) return own
  // Without a money-in rule, the merchant's plain rule covers a card refund going back to its
  // spending category, or a bank credit that isn't spending.
  return plain && NON_SPENDING.has(plain) === (tx.source === 'bank') ? plain : undefined
}

export function categorize(
  tx: Pick<Tx, 'merchant' | 'description' | 'cardCategory' | 'source' | 'amount'>,
  rules: Map<string, string>,
  guess?: string,
): string {
  // Card bills in the bank file are always "card payment", even if a rule says otherwise:
  // the card transactions themselves are already counted.
  if (tx.source === 'bank' && CARD_BILL.test(tx.description.trim())) return CARD_PAYMENT
  const own = ownRule(tx, rules)
  if (own) return own
  const d = tx.description.toLowerCase()
  if (tx.source === 'bank' && tx.amount > 0) return INCOME
  for (const [cat, words] of KEYWORDS) {
    if (words.some((w) => hasWord(d, w))) return cat
  }
  if (tx.cardCategory) {
    if (CARD_CATEGORY_HINTS[tx.cardCategory]) return CARD_CATEGORY_HINTS[tx.cardCategory]
    if (tx.cardCategory === 'מזון ומשקאות') return 'סופר ומכולת'
  }
  return guess ?? OTHER
}

// "04/12/2026" or "2026-12-04" or a Sheets serial number -> "2026-12-04"
export function parseDate(v: unknown): string | null {
  if (typeof v === 'number' && isFinite(v)) {
    const ms = Math.round((v - 25569) * 86400000)
    return new Date(ms).toISOString().slice(0, 10)
  }
  const s = String(v ?? '').trim()
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  return null
}

// moneyman's hash starts with the transaction's ISO time. Times at exactly local midnight
// (21:00 or 22:00 UTC) mean the card company sent a date only.
function timeFromHash(hash: string): number | null {
  const m = hash.match(/^(\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2}):\d{2}(?:\.\d+)?Z)_/)
  if (!m) return null
  if ((m[2] === '21' || m[2] === '22') && m[3] === '00') return null
  const t = Date.parse(m[1])
  return isFinite(t) ? t : null
}

export function rowsToTxs(values: unknown[][], rules: Map<string, string>, guesses: Record<string, MerchantGuess> = {}): Tx[] {
  if (!values.length) return []
  const header = values[0].map((h) => String(h).trim())
  const col = (name: string) => header.indexOf(name)
  const c = {
    date: col('date'),
    amount: col('amount'),
    description: col('description'),
    memo: col('memo'),
    category: col('category'),
    account: col('account'),
    hash: col('hash'),
    by: col('scraped by'),
    added: col('scraped at'),
  }
  const out: Tx[] = []
  values.slice(1).forEach((r, i) => {
    const date = parseDate(r[c.date])
    const amount = Number(r[c.amount])
    if (!date || !isFinite(amount)) return
    const description = String(r[c.description] ?? '')
    const source: Tx['source'] = String(r[c.by] ?? '') === 'bank-upload' ? 'bank' : 'card'
    const base = {
      id: String(r[c.hash] ?? '') || `row-${i + 2}`,
      date,
      amount,
      description,
      memo: String(r[c.memo] ?? ''),
      cardCategory: String(r[c.category] ?? ''),
      account: String(r[c.account] ?? ''),
      merchant: normalizeMerchant(description),
      source,
      added: parseDate(r[c.added]) ?? '',
      time: timeFromHash(String(r[c.hash] ?? '')),
    }
    const guess = Object.hasOwn(guesses, base.merchant) ? guesses[base.merchant] : undefined
    const known = categorize(base, rules)
    const category = guess ? categorize(base, rules, guess[0]) : known
    out.push({ ...base, category, ...(guess && { claude: { category: guess[0], kind: guess[1], used: category !== known } }) })
  })
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.time ?? 0) - (a.time ?? 0)))
}

export const isSpending = (t: Tx) => !NON_SPENDING.has(t.category)

/** Net spending (positive number). Card refunds reduce it. */
export function spend(txs: Tx[]): number {
  return -txs.filter(isSpending).reduce((s, t) => s + t.amount, 0)
}

export const monthKey = (date: string) => date.slice(0, 7)

/** Rows that already happened. Card companies also send payments dated later this month or next month. */
export const upTo = (txs: Tx[], today: string) => txs.filter((t) => t.date <= today)

export function addMonths(key: string, n: number): string {
  const [y, m] = key.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return d.toISOString().slice(0, 7)
}

/** Month-to-date vs the same day-of-month last month. */
export function monthToDate(txs: Tx[], today: string) {
  const cur = monthKey(today)
  const prev = addMonths(cur, -1)
  const day = today.slice(8, 10)
  const thisMonth = upTo(txs, today).filter((t) => monthKey(t.date) === cur)
  const lastSameTime = txs.filter((t) => monthKey(t.date) === prev && t.date.slice(8, 10) <= day)
  const now = spend(thisMonth)
  const before = spend(lastSameTime)
  const change = before > 0 ? (now - before) / before : null
  return { now, before, change, thisMonth, lastSameTime }
}

/** Identifies a merchant's transactions; falls back to the description when the name is only digits or codes. */
export const merchantKey = (t: Pick<Tx, 'merchant' | 'description'>) => t.merchant || t.description.trim().toLowerCase()

export type Driver = {
  merchant: string // see merchantKey
  name: string
  diff: number // positive = spent more than last month
  /**
   * new / gone: only in this month / only in last month. later: last month it was charged after this day.
   * pending: a monthly charge that hasn't come yet. nodata: from the bank, whose file
   * is missing for the other month (or doesn't reach that day yet).
   */
  kind: 'more' | 'less' | 'new' | 'gone' | 'later' | 'pending' | 'nodata' | 'refund'
}

/**
 * Up to 3 merchants behind the month-to-date gap, biggest first; only ones that push the same way.
 * `fixed`: merchants with an active monthly charge, so one that is merely not charged yet isn't called a saving.
 */
export function explainChange(txs: Tx[], today: string, fixed: Set<string> = new Set()): Driver[] {
  const { now, before, thisMonth, lastSameTime } = monthToDate(txs, today)
  const gap = now - before
  if (before <= 0 || now < 0 || Math.abs(gap) < 100 || Math.abs(gap) < before * 0.1) return []
  const cur = monthKey(today)
  const prev = addMonths(cur, -1)
  const bankUntil = txs.reduce((d, t) => (t.source === 'bank' && t.date <= today && t.date > d ? t.date : d), '')
  const bankLastMonth = txs.some((t) => t.source === 'bank' && monthKey(t.date) === prev)
  const group = (list: Tx[]) => {
    const m = new Map<string, Tx[]>()
    for (const t of list.filter(isSpending)) m.set(merchantKey(t), [...(m.get(merchantKey(t)) ?? []), t])
    return m
  }
  const a = group(thisMonth)
  const b = group(lastSameTime)
  // Charges outside the compared days: later last month, or already listed for later this month.
  const rest = group(txs.filter((t) => t.amount < 0 && ((monthKey(t.date) === prev && !lastSameTime.includes(t)) || (monthKey(t.date) === cur && t.date > today))))

  const kindOf = (merchant: string, diff: number): Driver['kind'] => {
    const mine = a.get(merchant) ?? []
    const last = b.get(merchant) ?? []
    const others = rest.get(merchant) ?? []
    if (diff > 0) {
      if (spend(last) < 0) return 'refund'
      if (last.length) return 'more'
      if (!bankLastMonth && mine.every((t) => t.source === 'bank')) return 'nodata'
      return others.some((t) => monthKey(t.date) === prev) ? 'later' : 'new'
    }
    if (spend(mine) < 0) return 'refund'
    if (mine.length) return 'less'
    if (last.every((t) => t.source === 'bank' && bankUntil < cur + t.date.slice(7))) return 'nodata'
    const nextPayment = last.some((t) => {
      const m = t.memo.match(INSTALLMENT)
      return !!m && Number(m[1]) < Number(m[2]) && daysBetween(t.date, today) <= 40
    })
    return fixed.has(merchant) || nextPayment || others.some((t) => monthKey(t.date) === cur) ? 'pending' : 'gone'
  }

  return [...new Set([...a.keys(), ...b.keys()])]
    .map((merchant) => ({ merchant, diff: spend(a.get(merchant) ?? []) - spend(b.get(merchant) ?? []) }))
    .filter((d) => d.diff * gap > 0 && Math.abs(d.diff) >= Math.abs(gap) * 0.15)
    .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff))
    .slice(0, 3)
    .map((d) => ({ ...d, name: displayName((a.get(d.merchant) ?? b.get(d.merchant)!)[0].description), kind: kindOf(d.merchant, d.diff) }))
}

/** Running total of spending per day of the month: index 0 = day 1. */
export function cumulative(txs: Tx[], month: string, days: number): number[] {
  const perDay = new Array(days).fill(0)
  for (const t of txs) {
    if (monthKey(t.date) !== month || !isSpending(t)) continue
    const d = Number(t.date.slice(8, 10)) - 1
    if (d < days) perDay[d] -= t.amount
  }
  let run = 0
  return perDay.map((v) => (run += v))
}

export const daysInMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

/**
 * Month-end forecast: what's spent so far, plus charges already listed for later this month,
 * plus what last month spent in the rest of the month. A listed charge replaces last month's
 * matching one (the previous payment of the same plan), so it is not counted twice.
 * Falls back to the daily pace so far when there is no last month.
 * `expected`: monthly charges still to come this month. Only ones without a row last month or a listed
 * one are added (a bank charge while the bank file is old); the others are already counted.
 */
export function forecast(txs: Tx[], today: string, expected: { merchant: string; amount: number; next: string }[] = []): number | null {
  const cur = monthKey(today)
  const prev = addMonths(cur, -1)
  const day = Number(today.slice(8, 10))
  const now = cumulative(txs, cur, day)[day - 1] ?? 0
  const known = txs.filter((t) => monthKey(t.date) === cur && t.date > today && isSpending(t))
  const last = txs.filter((t) => monthKey(t.date) === prev)
  // Last month only speaks for the days still ahead: an earlier charge there is not in `rest` below.
  const ahead = day === daysInMonth(cur) ? [] : last.filter((t) => Number(t.date.slice(8, 10)) > day)
  const counted = new Set([...ahead, ...known].map((t) => t.merchant))
  const extra = expected.filter((e) => !counted.has(e.merchant)).reduce((s, e) => s + e.amount, 0)
  const sure = now + spend(known) + extra
  if (day === daysInMonth(cur)) return sure
  if (spend(last) > 0) {
    const rest = ahead.filter(isSpending)
    for (const k of known) {
      // The amount alone is not enough for plans: the first payment is often bigger.
      const plan = rest.findIndex((t) => isNextPayment(t, k))
      const i = plan >= 0 ? plan : rest.findIndex((t) => t.merchant === k.merchant && Math.abs(t.amount - k.amount) <= Math.abs(k.amount) * 0.25)
      if (i >= 0) rest.splice(i, 1)
    }
    return sure + Math.max(0, spend(rest))
  }
  if (day < 5) return null
  return Math.max(sure, (now / day) * daysInMonth(cur))
}

export function byCategory(txs: Tx[]): { category: string; total: number }[] {
  const m = new Map<string, number>()
  for (const t of txs.filter(isSpending)) m.set(t.category, (m.get(t.category) ?? 0) - t.amount)
  return [...m.entries()]
    .map(([category, total]) => ({ category, total }))
    .filter((x) => x.total > 0.005)
    .sort((a, b) => b.total - a.total)
}

export type BudgetLine = { category: string; spent: number; budget: number; over: number }

/** This month's categories: the ones with a budget (also when nothing was spent yet), and the rest. */
export function categoryLines(thisMonth: Tx[], budgets: Record<string, number> = {}) {
  const lines = Object.entries(budgets).map(([category, budget]): BudgetLine => {
    const spent = spend(thisMonth.filter((t) => t.category === category)) || 0 // never -0
    return { category, spent, budget, over: Math.max(0, Math.round(spent) - budget) }
  })
  return {
    budgeted: lines.sort((a, b) => b.spent - a.spent),
    rest: byCategory(thisMonth).filter((c) => !Object.hasOwn(budgets, c.category)),
  }
}

export function monthlyTotals(txs: Tx[], lastMonth: string, count: number) {
  const months = Array.from({ length: count }, (_, i) => addMonths(lastMonth, i - count + 1))
  return months.map((m) => {
    const inMonth = txs.filter((t) => monthKey(t.date) === m)
    return { month: m, total: spend(inMonth), categories: byCategory(inMonth) }
  })
}

/** Income vs spending per month. Income only comes from the bank upload. */
export function monthlyFlow(txs: Tx[], lastMonth: string, count: number) {
  const months = Array.from({ length: count }, (_, i) => addMonths(lastMonth, i - count + 1))
  return months.map((m) => {
    const inMonth = txs.filter((t) => monthKey(t.date) === m)
    const income = inMonth.filter((t) => t.category === INCOME).reduce((s, t) => s + t.amount, 0)
    const expenses = spend(inMonth)
    const hasBank = inMonth.some((t) => t.source === 'bank')
    return { month: m, income, expenses, net: income - expenses, hasBank }
  })
}

/** Wrap-up of last month, shown during the first week of a new month. */
export function lastMonthSummary(txs: Tx[], today: string) {
  if (Number(today.slice(8, 10)) > 7) return null
  const m = addMonths(monthKey(today), -1)
  const [cur, before] = monthlyTotals(txs, m, 2).reverse()
  if (cur.total <= 0) return null
  const top = cur.categories[0]
  const income = txs.filter((t) => monthKey(t.date) === m && t.category === INCOME).reduce((s, t) => s + t.amount, 0)
  // Bank spending of the month before that this month's bank rows don't reach: a lower total would only mean a missing file.
  const bankDay = Math.max(0, ...txs.filter((t) => t.source === 'bank' && monthKey(t.date) >= m).map((t) => (monthKey(t.date) > m ? 31 : Number(t.date.slice(8, 10)))))
  const partial = spend(txs.filter((t) => t.source === 'bank' && isSpending(t) && monthKey(t.date) === addMonths(m, -1) && Number(t.date.slice(8, 10)) > bankDay)) > before.total * 0.05
  return {
    month: m,
    total: cur.total,
    change: before.total > 0 && !partial ? (cur.total - before.total) / before.total : null,
    top: top ? { category: top.category, total: top.total } : null,
    saved: income > 0 && !partial ? income - cur.total : null,
  }
}

/** Purchases without the ones that were fully refunded later, in one refund or in parts. */
function withoutRefunded(txs: Tx[]): Tx[] {
  const close = (a: number, b: number) => Math.abs(a - b) <= b * 0.02
  const refunds = txs.filter((t) => t.amount > 0 && isSpending(t))
  return txs.filter((t) => {
    if (t.amount >= 0 || !isSpending(t)) return false
    // Got back at least everything paid to this shop.
    if (spend(txs.filter((x) => x.merchant === t.merchant && (x.amount < 0 || x.date >= t.date))) < 0.005) return false
    const later = refunds.filter((r) => r.merchant === t.merchant && r.date >= t.date)
    const one = later.find((r) => close(r.amount, -t.amount))
    const used = one ? [one] : close(later.reduce((s, r) => s + r.amount, 0), -t.amount) ? later : []
    for (const r of used) refunds.splice(refunds.indexOf(r), 1)
    return !used.length
  })
}

export type Insight = { icon: string; text: string }

/** A few plain-language facts about this month. */
export function insights(all: Tx[], today: string): Insight[] {
  const txs = upTo(all, today)
  const { now, thisMonth } = monthToDate(txs, today)
  const month = withoutRefunded(thisMonth)
  const out: Insight[] = []
  if (!month.length) return out
  const biggest = month.reduce((a, b) => (b.amount < a.amount ? b : a))
  out.push({ icon: 'top', text: `ההוצאה הגדולה החודש: ₪${fmt(-biggest.amount)} ב-${displayName(biggest.description)}` })
  const counts = new Map<string, Tx[]>()
  for (const t of month) counts.set(t.merchant, [...(counts.get(t.merchant) ?? []), t])
  const [, freq] = [...counts].sort((a, b) => b[1].length - a[1].length)[0]
  if (freq.length >= 3) {
    const sum = freq.reduce((s, t) => s - t.amount, 0)
    out.push({ icon: 'repeat', text: `הכי הרבה ביקורים: ${displayName(freq[0].description)}, ${freq.length} פעמים החודש (₪${fmt(Math.round(sum))})` })
  }
  // Weekday pattern over the last 90 days.
  const recent = txs.filter((t) => daysBetween(t.date, today) <= 90 && t.amount < 0 && isSpending(t))
  if (recent.length >= 20) {
    const per = new Array(7).fill(0)
    for (const t of recent) per[new Date(t.date + 'T12:00:00Z').getUTCDay()] -= t.amount
    const total = per.reduce((a, b) => a + b, 0)
    const top = per.indexOf(Math.max(...per))
    const share = per[top] / total
    if (share >= 0.22) {
      const days = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת']
      out.push({ icon: 'calendar', text: `${Math.round(share * 100)}% מההוצאות שלך ב-3 החודשים האחרונים היו בימי ${days[top]}` })
    }
  }
  const day = Number(today.slice(8, 10))
  if (now > 0) out.push({ icon: 'pace', text: `בממוצע ₪${fmt(Math.round(now / day))} ליום החודש` })
  return out
}

export type Alert = { id: string; kind: 'price' | 'duplicate' | 'large'; text: string; date: string; txId: string }

export const daysBetween = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000

export const INSTALLMENT = /תשלום\s*(\d+)\s*מתוך\s*(\d+)/

export const COMPANIES: Record<string, string> = { visaCal: 'כאל', isracard: 'ישראכרט', max: 'מקס', amex: 'אמריקן אקספרס', otsarHahayal: 'אוצר החייל' }

/** The scraper's company id (visaCal, isracard...), which ends the row's hash. Empty when unknown. */
export const companyOf = (t: Tx): string => t.id.match(/_([a-zA-Z]+)_\d+$/)?.[1] ?? ''

export type QuietCard = { account: string; company: string; days: number }

/**
 * Cards that went quiet while the scraper keeps running, maybe because their login fails.
 * The sheet has no per-card status, so this is a guess from how often each card is usually used.
 */
export function quietAccounts(txs: Tx[], today: string, lastRun: string | null): QuietCard[] {
  // A scraper that didn't run lately is reported on its own.
  if (!lastRun || daysBetween(lastRun.slice(0, 10), today) > 1) return []
  const cards = new Map<string, string[]>()
  const companies = new Map<string, string>()
  for (const t of upTo(txs, today)) {
    // Later installments are listed in advance, so they don't show the card was reached that day.
    if (t.source !== 'card' || !t.account || Number(t.memo.match(INSTALLMENT)?.[1] ?? 1) > 1) continue
    cards.set(t.account, [...(cards.get(t.account) ?? []), t.date])
    if (companyOf(t)) companies.set(t.account, companyOf(t))
  }
  const quiet: QuietCard[] = []
  const seen: QuietCard[] = []
  for (const [account, dates] of cards) {
    const active = [...new Set(dates)].sort()
    const last = active[active.length - 1]
    const card = { account, company: companies.get(account) ?? '', days: daysBetween(last, today) }
    seen.push(card)
    if (dates.length < 8 || daysBetween(active[0], last) < 30) continue
    const gaps = active.slice(1).map((d, i) => daysBetween(active[i], d)).sort((a, b) => a - b)
    const usual = gaps[Math.ceil(gaps.length * 0.9) - 1]
    // Silent for more than 120 days: the card was probably closed.
    if (card.days > Math.max(10, 3 * usual) && card.days <= 120) quiet.push(card)
  }
  // One login serves all of a company's cards: if a newer one isn't quiet, this one is just unused or replaced.
  const loginWorks = (q: QuietCard) => q.company !== '' && seen.some((c) => c.company === q.company && c.days < q.days && !quiet.includes(c))
  return quiet.filter((q) => !loginWorks(q)).sort((a, b) => a.account.localeCompare(b.account))
}

/** One entry per line to show: several quiet cards of one company become one entry, with the latest activity. */
export function quietLines(cards: QuietCard[]): { name: string; whole: boolean; days: number }[] {
  const lines = new Map<string, { name: string; whole: boolean; days: number }>()
  for (const c of cards) {
    const company = COMPANIES[c.company]
    const same = company ? cards.filter((o) => o.company === c.company) : [c]
    const whole = same.length > 1
    const name = whole ? company : c.account
    lines.set(name, { name, whole, days: Math.min(...same.map((o) => o.days)) })
  }
  return [...lines.values()]
}

/** b is the payment right after a in the same installment plan. */
function isNextPayment(a: Tx, b: Tx): boolean {
  const x = a.memo.match(INSTALLMENT)
  const y = b.memo.match(INSTALLMENT)
  return !!x && !!y && a.merchant === b.merchant && x[2] === y[2] && Number(y[1]) === Number(x[1]) + 1
}

/** Shorter merchant name for display: drops order codes like "AMAZON MKTPL*123A45BC6" -> "AMAZON MKTPL". */
export function displayName(desc: string): string {
  let s = desc.trim()
  const star = s.indexOf('*')
  if (star >= 0) {
    const before = s.slice(0, star).trim()
    const after = s.slice(star + 1).trim()
    // "HS *kkstoreclothes" -> the shop is after the star; "AMAZON MKTPL*123A45BC6" -> before it
    s = before.length >= 4 || !after ? before : after
  }
  const words = s.split(/\s+/).filter((w) => !(w.length >= 5 && /\d/.test(w) && /[A-Za-z]/.test(w)))
  // "GOOGLE GOOGLE ONE 01" -> "GOOGLE ONE": repeated words and a short trailing number
  const out = words.filter((w, i) => i === 0 || w.toLowerCase() !== words[i - 1].toLowerCase())
  if (out.length > 1 && /^\d{1,2}$/.test(out[out.length - 1])) out.pop()
  return out.join(' ').trim() || desc.trim()
}

/**
 * Consecutive months, ending at the merchant's latest month, in which it charged exactly once.
 * Earlier months with extra charges don't matter, so one odd month doesn't hide a subscription.
 * Everything that looks for monthly charges starts here, so this is where the user's "not a subscription" applies.
 */
export function singleChargeRun(list: Tx[]): Tx[] {
  if (list.some((t) => t.notRecurring)) return []
  const perMonth = new Map<string, Tx[]>()
  for (const t of list) perMonth.set(monthKey(t.date), [...(perMonth.get(monthKey(t.date)) ?? []), t])
  const months = [...perMonth.keys()].sort()
  const out: Tx[] = []
  let m = months[months.length - 1]
  while (m && perMonth.get(m)?.length === 1) {
    out.unshift(perMonth.get(m)![0])
    m = addMonths(m, -1)
  }
  return out
}

/** How far apart days of the month are, treating the month as a circle (30th and 1st are 1-2 days apart). */
export function daySpread(days: number[]): number {
  const s = [...new Set(days)].sort((a, b) => a - b)
  if (s.length < 2) return 0
  let maxGap = 31 - s[s.length - 1] + s[0]
  for (let i = 1; i < s.length; i++) maxGap = Math.max(maxGap, s[i] - s[i - 1])
  return 31 - maxGap
}

export function findAlerts(all: Tx[], today: string, threshold: number): Alert[] {
  const txs = upTo(all, today)
  const alerts: Alert[] = []
  const recent = txs.filter((t) => daysBetween(t.date, today) <= 45 && t.amount < 0 && isSpending(t))

  // Duplicate charge: same merchant, same amount, same day.
  const seen = new Map<string, Tx[]>()
  for (const t of recent) {
    const k = `${t.merchant}|${t.amount}|${t.date}`
    seen.set(k, [...(seen.get(k) ?? []), t])
  }
  for (const [k, same] of seen) {
    // Two coffees in one day are normal: when exact times are known, only charges within
    // 10 minutes of each other count, and tiny amounts never do.
    const list = same.filter((t, i) => same.some((o, j) => j !== i && (t.time === null || o.time === null || Math.abs(t.time - o.time) <= 600_000)))
    if (list.length > 1 && -list[0].amount >= 20) {
      const t = list[0]
      alerts.push({ id: `dup:${k}`, kind: 'duplicate', date: t.date, txId: t.id, text: `חיוב כפול? ${list.length} חיובים של ₪${fmt(-t.amount)} ב-${displayName(t.description)} באותו יום` })
    }
  }

  // Large charge.
  for (const t of recent) {
    // Rent and other big bills that come every month are expected, not alerts. Neither is a
    // usual big basket. A similar charge less than a week earlier doesn't count: that is a second purchase.
    const regular = txs.some(
      (o) => o.merchant === t.merchant && o.date < t.date && daysBetween(o.date, t.date) >= 7 && daysBetween(o.date, t.date) <= 70 && Math.abs(o.amount - t.amount) <= -t.amount * 0.15,
    )
    if (-t.amount >= threshold && daysBetween(t.date, today) <= 30 && !regular) {
      alerts.push({ id: `large:${t.id}`, kind: 'large', date: t.date, txId: t.id, text: `חיוב גדול: ₪${fmt(-t.amount)} ב-${displayName(t.description)}` })
    }
  }

  // Subscription price went up. Only for real subscriptions: the merchant charged exactly once a
  // month, on about the same day, for at least 2 months in a row at a stable price (within 3%),
  // and the latest charge is at least 5% and ₪3 higher. Shops where you buy different things
  // (a vending machine, a supermarket) never qualify, and neither do installments or small
  // currency-rate wobbles on foreign subscriptions.
  const byMerchant = new Map<string, Tx[]>()
  for (const t of txs.filter((t) => t.amount < 0 && isSpending(t) && !INSTALLMENT.test(t.memo))) {
    byMerchant.set(t.merchant, [...(byMerchant.get(t.merchant) ?? []), t])
  }
  for (const [merchant, list] of byMerchant) {
    const run = singleChargeRun(list)
    if (run.length < 3) continue
    const b = run[run.length - 1]
    if (daysBetween(b.date, today) > 45) continue
    const before = run.slice(0, -1)
    const prices = before.map((t) => -t.amount)
    const lo = Math.min(...prices), hi = Math.max(...prices)
    if ((hi - lo) / lo > 0.03) continue
    if (daySpread(run.map((t) => Number(t.date.slice(8, 10)))) > 6) continue
    const prev = before[before.length - 1]
    if (-b.amount >= hi * 1.05 && -b.amount - hi >= 3) {
      alerts.push({ id: `price:${merchant}:${b.id}`, kind: 'price', date: b.date, txId: b.id, text: `מנוי התייקר: ₪${fmt(-prev.amount)} ← ₪${fmt(-b.amount)} ב-${displayName(b.description)}` })
    }
  }
  return alerts.sort((x, y) => (x.date < y.date ? 1 : -1))
}

export function fmt(n: number): string {
  if (Math.abs(n) < 0.005) n = 0 // never "-0"
  const whole = Math.abs(n) >= 1000 || Number.isInteger(n)
  return n.toLocaleString('he-IL', { maximumFractionDigits: whole ? 0 : 2, minimumFractionDigits: whole ? 0 : 2 })
}

/** A counted noun: Hebrew says "one" in words ("עסקה אחת"), so it gets its own phrase. */
export const count = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`)

/** The badge comparing a month to an average: a percent, "פי N" for huge jumps, "חדש" from practically nothing. */
export function changeLabel(now: number, avg: number): { up: boolean; text: string; ltr: boolean } | null {
  if (avg < 10) return now >= 10 ? { up: true, text: 'חדש', ltr: false } : null
  const diff = (now - avg) / avg
  if (Math.abs(diff) < 0.15) return null
  if (diff > 3) return { up: true, text: `פי ${Math.round(now / avg)}`, ltr: false }
  return { up: diff > 0, text: `${diff > 0 ? '+' : '-'}${Math.round(Math.abs(diff) * 100)}%`, ltr: true }
}

/** A merchant name with any Hebrew in it reads right to left, even when it starts in English. */
export const nameDir = (name: string): 'rtl' | undefined => (/[\u05d0-\u05ea]/.test(name) ? 'rtl' : undefined)

export const BANK_REMIND_DAYS = 35

/** How far the uploaded bank data reaches. null when no bank file was ever uploaded. */
export function bankFreshness(txs: Tx[], today: string): { last: string; count: number; stale: boolean } | null {
  let last = ''
  let count = 0
  for (const t of txs) {
    if (t.source !== 'bank' || t.date > today) continue
    count++
    if (t.date > last) last = t.date
  }
  if (!count) return null
  return { last, count, stale: (Date.parse(today) - Date.parse(last)) / 86400000 > BANK_REMIND_DAYS }
}
