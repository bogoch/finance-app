import { test } from 'node:test'
import assert from 'node:assert/strict'
import { askQuestion, forClaude, merchantList, notesFor, numbersAreOurs, runLookup, privateMerchants, type Lookup } from '../src/lib/questions.ts'
import { DEFAULT_SETTINGS, rowsToTxs } from '../src/lib/model.ts'
// @ts-expect-error plain JavaScript, deployed as it is
import { handle } from '../worker/index.js'

const HEADER = ['date', 'amount', 'description', 'memo', 'category', 'account', 'hash', 'scraped by']
let n = 0
const row = (date: string, amount: number, description: string, by = 'card') => [date, amount, description, '', '', '1', `h${n++}`, by]
const TODAY = '2026-12-24'
const txs = rowsToTxs([HEADER,
  row('2026-10-10', -100, 'פז רמת גן'),
  row('2026-11-05', -200, 'פז רמת גן'),
  row('2026-11-06', 50, 'פז רמת גן'), // refund
  row('2026-11-20', -80, 'WOLT'),
  row('2026-12-03', -40, 'WOLT'),
  row('2026-12-28', -999, 'WOLT'), // listed for later this month
  row('2026-11-12', -150, 'PAYBOX דנה לוי'),
  row('2026-11-01', -4000, 'שכר דירה משה כהן', 'bank-upload'),
  row('2026-11-09', 9000, 'משכורת', 'bank-upload'),
], new Map())
const list = merchantList(txs, DEFAULT_SETTINGS)
const secret = privateMerchants(txs, DEFAULT_SETTINGS)
const lookup = (more: Partial<Lookup> = {}): Lookup => ({ label: 'x', type: 'spending', scope: 'all', categories: [], merchants: [], words: [], from: '', to: '', over: 0, average: false, group: 'none', ...more })
const run = (more: Partial<Lookup> = {}) => runLookup(txs, lookup(more), secret, TODAY)

test('bank rows and transfers are never on the list of merchants', () => {
  assert.deepEqual(list.map((m) => m.name).sort(), ['wolt', 'פז רמת גן'])
  assert.equal(list.find((m) => m.name === 'פז רמת גן')!.kind, 'תחנת דלק')
})

test('sums: refunds are subtracted, later charges and income are left out', () => {
  assert.equal(run().total, 100 + 200 - 50 + 80 + 40 + 150 + 4000)
  assert.equal(run({ type: 'income' }).total, 9000)
  assert.equal(run({ scope: 'only', merchants: ['פז רמת גן'] }).total, 250)
  assert.equal(run({ scope: 'only', words: ['דנה'] }).total, 150)
  assert.equal(run({ scope: 'except', categories: ['דיור וחשבונות'] }).total, 520)
  assert.equal(run({ scope: 'only', categories: ['אוכל בחוץ'], words: ['wolt'] }).total, 120) // matched twice, counted once
  assert.equal(run({ over: 200 }).total, 4200)
  assert.equal(run({ from: '2026-11-20', to: '2026-12-31' }).total, 120)
  assert.equal(run({ scope: 'only', words: ['אין כזה'] }).total, 0)
})

test('average: only full months, so the cut first and current months do not lower it', () => {
  assert.deepEqual(run({ average: true, from: '2026-10-10', scope: 'only', words: ['wolt'] }).average, null) // November alone
  const more = rowsToTxs([HEADER, row('2026-08-15', -500, 'WOLT'), row('2026-09-02', -60, 'WOLT'), row('2026-11-02', -90, 'WOLT'), row('2026-12-02', -70, 'WOLT')], new Map())
  assert.deepEqual(runLookup(more, lookup({ average: true }), new Set(), TODAY).average, { months: 3, perMonth: 50 })
})

test('groups', () => {
  assert.deepEqual(run({ group: 'month', scope: 'only', words: ['wolt'] }).rows.map((r) => [r.name, r.amount]), [['2026-12', 40], ['2026-11', 80], ['2026-10', 0]])
  assert.deepEqual(run({ group: 'largest', scope: 'except', categories: ['דיור וחשבונות'] }).rows.map((r) => r.amount), [200, 150, 100, 80, 40])
  assert.equal(run({ group: 'latest' }).rows[0].date, '2026-12-03')
  assert.equal(run({ group: 'weekday' }).rows.length, 7)
})

test('names from the bank and from transfers are replaced before sending, and put back in the answer', () => {
  const { sent, reveal } = forClaude([run({ group: 'merchant' })])
  const json = JSON.stringify(sent)
  assert.ok(!/דנה|משה|PAYBOX/.test(json), json)
  assert.ok(json.includes('WOLT'))
  assert.equal(reveal('הכי הרבה ל[שם 1], ואז ל[שם 9]'), 'הכי הרבה לשכר דירה משה כהן, ואז ל[שם 9]')
})

test('a number the app did not compute is caught', () => {
  assert.equal(forClaude([run({ from: '2026-11-01', to: '2026-11-30' })]).sent.results[0].from, '1 בנובמבר 2026')
  const { sent } = forClaude([run({ label: 'סך הכל', from: '2026-11-01' }), run({ label: 'קודם', to: '2026-10-31' })])
  assert.ok(numbersAreOurs('הוצאת ₪4,420, מאז 1 בנובמבר. קודם ₪100.', sent, ''))
  assert.ok(numbersAreOurs('הפרש של ₪4,320', sent, ''))
  assert.ok(!numbersAreOurs('הוצאת ₪4,421', sent, ''))
  assert.ok(!numbersAreOurs('בממוצע ₪2,210', sent, ''))
  assert.ok(!numbersAreOurs('הוצאת ₪2,026', sent, '')) // a year is not a sum
  assert.ok(numbersAreOurs('מעל 777', sent, 'כמה מעל 777?'))
})

test('notes: data that starts later than asked, and a bank file that ends early', () => {
  const notes = (q: Partial<Lookup>) => notesFor(txs, [run(q)], [lookup(q)], TODAY)
  assert.equal(notes({}).length, 1)
  assert.match(notes({})[0], /9\/11\/2026/)
  assert.equal(notes({ from: '2026-01-01', scope: 'only', words: ['wolt'] }).length, 1)
  assert.match(notes({ from: '2026-01-01', scope: 'only', words: ['wolt'] })[0], /10\/10\/2026/)
  assert.deepEqual(notes({ to: '2026-11-10' }), [])
})

// The app and the server together, with a stand-in for Claude
const ME = { aud: 'app', email: 'me@example.com', email_verified: 'true' }
const answers = (plan: unknown, said: unknown) => {
  ;(globalThis as any).localStorage = { getItem: () => JSON.stringify({ access_token: 't', expires_at: Date.now() + 3600_000 }) }
  const asked: any[] = []
  const env = { GOOGLE_CLIENT_ID: 'app', ALLOWED_EMAIL: 'me@example.com', CLAUDE: { ask: async (r: any) => { asked.push(r); const json = asked.length === 1 ? plan : said; return json ? { ok: true, json } : { ok: false, error: 'app_daily_cap' } } } }
  const fetcher = ((url: string, init: RequestInit) => handle(new Request(url, { ...init, signal: undefined }), env, async () => Response.json(ME))) as typeof fetch
  return { asked, ask: (q: string, earlier: string[] = []) => askQuestion(q, earlier, txs, DEFAULT_SETTINGS, TODAY, fetcher) }
}
const wolt = () => ({ ...lookup({ label: 'וולט', scope: 'only' }), merchants: ['wolt'] })

test('a question from start to end', async () => {
  const c = answers({ lookups: [wolt()], reply: '' }, { text: 'הוצאת ₪120 על וולט.' })
  const a = await c.ask('כמה וולט?', ['כמה פיצה?'])
  assert.equal(a.text, 'הוצאת ₪120 על וולט.')
  assert.equal(a.results[0].txs.length, 2)
  assert.deepEqual(c.asked.map((r) => [r.app, r.model]), [['finance-app', 'haiku'], ['finance-app', 'haiku']])
  assert.ok(c.asked[0].prompt.includes('כמה פיצה?'))
  assert.ok(!/דנה|משה/.test(JSON.stringify(c.asked)))
})

test('a wrong number or a failed second call: the app words the answer itself', async () => {
  for (const said of [{ text: 'הוצאת ₪121 על וולט.' }, null]) {
    const a = await answers({ lookups: [wolt()], reply: '' }, said).ask('כמה וולט?')
    assert.equal(a.text, 'וולט: ₪120 (2 עסקאות).')
  }
})

test('single transactions: no sum is sent, and the app can word them itself', async () => {
  const c = answers({ lookups: [{ ...wolt(), group: 'latest' }], reply: '' }, { text: 'לפני 77 ימים.' })
  assert.equal((await c.ask('מתי הזמנתי וולט?')).text, 'וולט: WOLT, ₪40, 3 בדצמבר 2026.')
  assert.ok(!c.asked[1].prompt.includes('"total"'))
})

test('nothing to look up, or nothing that matches', async () => {
  const none = await answers({ lookups: [], reply: 'אפשר לשאול על הוצאות.' }, null).ask('מה השעה?')
  assert.deepEqual([none.text, none.results], ['אפשר לשאול על הוצאות.', []])
  // "only" with no match must not turn into the sum of everything
  const empty = await answers({ lookups: [{ ...wolt(), merchants: ['סוסים'] }], reply: '' }, null).ask('כמה על סוסים?')
  assert.equal(empty.results[0].total, 0)
  const nothing = await answers({ lookups: [{ ...wolt(), merchants: [] }], reply: '' }, null).ask('כמה על סוסים?')
  assert.equal(nothing.results.length, 0)
  await assert.rejects(answers(null, null).ask('כמה?'), /app_daily_cap/)
})

test('server: questions need the owner too, and a valid body', async () => {
  const env = { GOOGLE_CLIENT_ID: 'app', ALLOWED_EMAIL: 'me@example.com', CLAUDE: { ask: async () => { throw new Error('must not be called') } } }
  const post = (path: string, body: unknown, who: object) => handle(new Request(`https://x/questions/${path}`, { method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify(body) }), env, async () => Response.json(who))
  assert.equal((await post('plan', {}, { ...ME, email: 'other@example.com' })).status, 403)
  for (const body of [null, {}, { question: 'x'.repeat(301), earlier: [] }]) {
    assert.equal((await post('plan', body, ME)).status, 400)
    assert.equal((await post('answer', body, ME)).status, 400)
  }
  assert.equal((await post('constructor', {}, ME)).status, 404)
})
