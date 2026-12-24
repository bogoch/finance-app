// Free questions about the money. Claude turns the question into a few lookups, the app runs them here on the
// device, and Claude words the answer from the results. Claude never adds up anything: a number in its text that
// the app did not compute is caught, and the app's own wording is shown instead.
import { INCOME, OTHER, addMonths, bankFreshness, categorize, categoryResolver, displayName, fmt, isSpending, merchantKey, monthKey, normalizeMerchant, upTo, type Settings, type Tx } from './model.ts'
import { KINDS, isKind, kindOf } from './kinds.ts'
import { storedToken } from './google.ts'

export const QUESTIONS_URL = 'https://finance-merchants.beitar-alerts.workers.dev/questions'
export const MAX_QUESTION = 300
const MAX_MERCHANTS = 500 // the most the server takes; the newest ones win
const MAX_NAME = 80
const MAX_ROWS = 12
const NO_MERCHANT = 'בלי שם'

export type Group = 'none' | 'month' | 'category' | 'merchant' | 'weekday' | 'largest' | 'latest'

/** One lookup, as the server returns it. Merchants are names from the list that was sent. */
export type Lookup = {
  label: string
  type: 'spending' | 'income'
  scope: 'all' | 'only' | 'except'
  categories: string[]
  merchants: string[]
  words: string[]
  from: string // YYYY-MM-DD, or empty for "since the first transaction"
  to: string // or empty for "until today"
  average: boolean // he asked what it costs per month
  over: number // only transactions of at least this much; 0 = all
  group: Group
}

export type Row = { name: string; secret?: boolean; amount: number; count: number; date?: string }

export type Result = {
  label: string
  type: Lookup['type']
  from: string
  to: string
  total: number
  txs: Tx[]
  group: Group
  rows: Row[]
  more: number // rows that were left out
  average: { perMonth: number; months: number } | null // over the full calendar months in the range
}

/** A merchant whose name stays on the device: bank rows and transfers can carry a person's name. */
export function privateMerchants(txs: Tx[], s: Settings): Set<string> {
  const transfers = categoryResolver(s)('העברות')
  const out = new Set<string>()
  for (const t of txs) {
    if (t.source === 'bank' || (t.category === transfers && transfers !== OTHER) || categorize(t, new Map()) === 'העברות') out.add(merchantKey(t))
  }
  return out
}

/** The card merchants Claude can choose from, newest first, each with its category and what the city says it is. */
export function merchantList(txs: Tx[], s: Settings): { name: string; category: string; kind: string }[] {
  const secret = privateMerchants(txs, s)
  const out = new Map<string, { name: string; category: string; kind: string }>()
  for (const t of txs) {
    const key = merchantKey(t)
    if (out.has(key) || secret.has(key) || !isSpending(t) || !t.merchant || key.length > MAX_NAME) continue
    const own = s.buildingKinds[key]
    const kind = isKind(own) ? own : kindOf(t.description, t.category, t.claude)
    out.set(key, { name: t.merchant, category: t.category, kind: kind === 'tower' ? '' : kind === 'burger' ? 'מסעדה או משלוחים' : KINDS[kind] }) // in the city, Wolt is a hamburger too
    if (out.size === MAX_MERCHANTS) break
  }
  return [...out.values()]
}

const firstDate = (txs: Tx[]) => txs.reduce((d, t) => (t.date < d ? t.date : d), txs[0]?.date ?? '')
const lastDay = (month: string) => new Date(Date.parse(`${addMonths(month, 1)}-01`) - 86400000).toISOString().slice(0, 10)
const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת']

export function runLookup(all: Tx[], q: Lookup, secret: Set<string>, today: string): Result {
  const txs = upTo(all, today)
  const first = firstDate(txs) || today
  const from = q.from > first ? q.from : first
  const to = q.to && q.to < today ? q.to : today
  const merchants = new Set(q.merchants)
  const words = q.words.map((w) => w.trim().toLowerCase()).filter((w) => w.length > 1)
  const named = (t: Tx) =>
    q.categories.includes(t.category) || merchants.has(merchantKey(t)) ||
    words.some((w) => t.description.toLowerCase().includes(w) || normalizeMerchant(t.description).includes(w) || t.memo.toLowerCase().includes(w))
  const income = q.type === 'income'
  const list = txs.filter((t) =>
    t.date >= from && t.date <= to &&
    (income ? t.category === INCOME : isSpending(t)) &&
    (q.scope === 'all' || named(t) === (q.scope === 'only')) &&
    (!(q.over > 0) || (income ? t.amount : -t.amount) >= q.over))
  const money = (t: Tx) => (income ? t.amount : -t.amount)
  const sum = (l: Tx[]) => l.reduce((s, t) => s + money(t), 0)

  let rows: Row[] = []
  const nameOf = (t: Tx): Pick<Row, 'name' | 'secret'> => ({ name: displayName(t.description) || NO_MERCHANT, ...(secret.has(merchantKey(t)) && { secret: true }) })
  if (q.group === 'largest' || q.group === 'latest') {
    // Refunds are not purchases, so they are in the total but not here.
    const bought = list.filter((t) => money(t) > 0)
    if (q.group === 'largest') bought.sort((a, b) => money(b) - money(a))
    rows = bought.map((t) => ({ ...nameOf(t), amount: money(t), count: 1, date: t.date }))
  } else if (q.group !== 'none') {
    const groups = new Map<string, Tx[]>()
    const keyOf = (t: Tx) =>
      q.group === 'month' ? monthKey(t.date) : q.group === 'category' ? t.category : q.group === 'weekday' ? String(new Date(t.date + 'T12:00:00Z').getUTCDay()) : merchantKey(t)
    // A month or a weekday with nothing in it is an answer too.
    if (q.group === 'month') for (let m = monthKey(from); m <= monthKey(to); m = addMonths(m, 1)) groups.set(m, [])
    if (q.group === 'weekday') DAYS.forEach((_, i) => groups.set(String(i), []))
    for (const t of list) {
      const k = keyOf(t)
      const mine = groups.get(k)
      if (mine) mine.push(t)
      else groups.set(k, [t])
    }
    rows = [...groups].map(([k, l]) => ({
      ...(q.group === 'merchant' ? nameOf(l[0]) : { name: q.group === 'weekday' ? `יום ${DAYS[Number(k)]}` : k }),
      amount: sum(l),
      count: l.length,
    }))
    if (q.group === 'month') rows = rows.reverse()
    else if (q.group !== 'weekday') rows.sort((a, b) => b.amount - a.amount)
  }

  // The first month in the sheet and the current one are usually cut, so an average over them would be too low.
  let average: Result['average'] = null
  const full: string[] = []
  for (let m = monthKey(from); m <= monthKey(to); m = addMonths(m, 1)) {
    if (`${m}-01` >= from && lastDay(m) <= to) full.push(m)
  }
  if (q.average && full.length > 1) average = { months: full.length, perMonth: sum(list.filter((t) => full.includes(monthKey(t.date)))) / full.length }

  const limit = q.group === 'month' ? 24 : MAX_ROWS
  return { label: q.label, type: q.type, from, to, total: sum(list) || 0, txs: list, group: q.group, rows: rows.slice(0, limit), more: Math.max(0, rows.length - limit), average }
}

/** What the user should know about the data behind an answer. */
export function notesFor(all: Tx[], results: Result[], lookups: Lookup[], today: string): string[] {
  const txs = upTo(all, today)
  const out: string[] = []
  const first = firstDate(txs)
  if (first && lookups.some((q) => q.from && q.from < first)) out.push(`העסקאות באפליקציה מתחילות ב-${dmy(first)}, אז נספר רק משם.`)
  const bank = bankFreshness(txs, today)
  const bankMatters = lookups.some((q, i) => q.type === 'income' || q.scope !== 'only' || results[i].txs.some((t) => t.source === 'bank'))
  if (bankMatters && !bank) out.push('עוד לא הועלה קובץ מהבנק, אז הכנסות וחיובים מהבנק לא נספרו.')
  else if (bankMatters && bank && results.some((r) => r.to > bank.last && Date.parse(r.to) - Date.parse(bank.last) > 7 * 86400000)) {
    out.push(`נתוני הבנק מגיעים עד ${dmy(bank.last)}. מה שירד או נכנס בבנק אחרי זה לא נספר.`)
  }
  return out
}

// "1 ביוני 2026": Claude can take 1/6 for January 6.
const inWords = (iso: string) => new Date(iso.length === 7 ? `${iso}-01` : iso).toLocaleDateString('he-IL', { timeZone: 'UTC', year: 'numeric', month: 'long', ...(iso.length > 7 && { day: 'numeric' }) })

export const dmy = (iso: string) => iso.split('-').map(Number).reverse().join('/')

/** Rows that are single transactions, not sums. */
export const isSingle = (r: Result) => r.group === 'largest' || r.group === 'latest'

/** The results as Claude gets them: rounded, with a stand-in for every name that stays on the device. */
export function forClaude(results: Result[]) {
  const names: string[] = []
  const hide = (name: string) => {
    if (!names.includes(name)) names.push(name)
    return `[שם ${names.indexOf(name) + 1}]`
  }
  const sent = results.map((r) => ({
    label: r.label,
    type: r.type,
    from: inWords(r.from),
    to: inWords(r.to),
    // Next to single transactions the sum only invites a sentence nobody asked for.
    ...(!isSingle(r) && { total: Math.round(r.total), transactions: r.txs.length }),
    ...(r.average && { averagePerMonth: Math.round(r.average.perMonth), fullMonthsInAverage: r.average.months }),
    ...(r.group !== 'none' && {
      by: r.group,
      rows: r.rows.map((x) => ({
        name: x.secret ? hide(x.name) : r.group === 'month' ? inWords(x.name) : x.name,
        amount: Math.round(x.amount),
        ...(x.date ? { date: inWords(x.date) } : { transactions: x.count }),
      })),
      ...(r.more > 0 && !isSingle(r) && { rowsNotShown: r.more }),
    }),
  }))
  const [a, b] = sent
  const compare = b && a.total !== undefined && b.total !== undefined && {
    difference: Math.abs(a.total - b.total),
    bigger: a.total === b.total ? 'equal' : a.total > b.total ? a.label : b.label,
    ...(b.total > 0 && a.total > 0 && a.type === b.type && { percentChangeFromSecondToFirst: Math.round(((a.total - b.total) / b.total) * 100) }),
  }
  return { sent: { results: sent, ...(compare && { compareFirstTwo: compare }) }, reveal: (text: string) => text.replace(/\[שם (\d+)\]/g, (all, n) => names[n - 1] ?? all) }
}

const numbersIn = (text: string) => (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => Number(n.replace(/,/g, '')))

const MONEY = ['total', 'amount', 'averagePerMonth', 'difference']

/** Whether every number in Claude's text is one the app computed, or one from the question. After ₪ it must be a sum, not a date or a count. */
export function numbersAreOurs(text: string, sent: unknown, question: string): boolean {
  const ok = new Set(numbersIn(question))
  const sums = new Set(ok)
  const walk = (v: unknown, key = '') => {
    if (typeof v === 'number') {
      ok.add(Math.abs(v))
      if (MONEY.includes(key)) sums.add(Math.abs(v))
    } else if (typeof v === 'string') numbersIn(v).forEach((n) => ok.add(n))
    else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => walk(x, k))
  }
  walk(sent)
  const money = [...text.matchAll(/₪\s?-?(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s?(?:₪|שקל|ש"ח)/g)].flatMap((m) => numbersIn(m[1] ?? m[2]))
  return numbersIn(text).every((n) => ok.has(n)) && money.every((n) => sums.has(n))
}

/** The app's own answer, for when Claude's can't be used. */
export const plainAnswer = (results: Result[]) =>
  results.map((r) => isSingle(r) && r.rows.length ? `${r.label}: ${r.rows[0].name}, ₪${fmt(Math.round(r.rows[0].amount))}, ${inWords(r.rows[0].date!)}.` : `${r.label}: ${r.total < 0 ? 'מינוס ' : ''}₪${fmt(Math.abs(Math.round(r.total)))} (${r.txs.length === 1 ? 'עסקה אחת' : `${r.txs.length} עסקאות`}).`).join('\n')

export type Answer = { text: string; results: Result[]; notes: string[] }

async function post(path: string, body: unknown, fetcher: typeof fetch) {
  const token = storedToken()
  if (!token) throw new Error('sign_in')
  const res = await fetcher(`${QUESTIONS_URL}/${path}`, {
    method: 'POST',
    signal: AbortSignal.timeout(60_000),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => null)
  if (!res.ok) throw new Error(String(json?.error ?? res.status))
  return json
}

/** `earlier` are the last questions of this conversation, so "ומה עם מאי?" is understood. */
export async function askQuestion(question: string, earlier: string[], txs: Tx[], settings: Settings, today: string, fetcher: typeof fetch = (...a) => fetch(...a)): Promise<Answer> {
  const list = merchantList(txs, settings)
  const plan = await post('plan', {
    question,
    earlier: earlier.slice(-3),
    today,
    first: firstDate(upTo(txs, today)) || today,
    categories: [...new Set([...settings.categories, OTHER])],
    merchants: list.map((m) => [m.name, m.category, m.kind]),
  }, fetcher)
  if (!Array.isArray(plan?.lookups)) throw new Error('bad_answer')
  const lookups: Lookup[] = plan.lookups
  if (!lookups.length) return { text: String(plan.reply || 'את זה אני לא יכול לחשב מהעסקאות.'), results: [], notes: [] }

  const secret = privateMerchants(txs, settings)
  const results = lookups.map((q) => runLookup(txs, q, secret, today))
  const notes = notesFor(txs, results, lookups, today)
  const { sent, reveal } = forClaude(results)
  let text = plainAnswer(results)
  try {
    const said = await post('answer', { question, earlier: earlier.slice(-3), today: inWords(today), ...sent }, fetcher)
    if (typeof said?.text === 'string' && said.text.trim() && numbersAreOurs(said.text, sent, question)) text = reveal(said.text.trim())
  } catch (e) {
    console.error(e) // the sums are already here, so they are shown without Claude's wording
  }
  return { text, results, notes }
}
