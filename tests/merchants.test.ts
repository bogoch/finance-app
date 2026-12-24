import { test } from 'node:test'
import assert from 'node:assert/strict'
import { askMerchants, unknownMerchants } from '../src/lib/merchants.ts'
import { KINDS, kindOf } from '../src/lib/kinds.ts'
import { DEFAULT_CATEGORIES, DEFAULT_SETTINGS, INCOME, OTHER, rowsToTxs, type MerchantGuess } from '../src/lib/model.ts'
import { mergeSettings, txsOf, type Data } from '../src/lib/store.ts'
// @ts-expect-error plain JavaScript, deployed as it is
import { MAX_NAMES, handle } from '../worker/index.js'

const HEADER = ['date', 'amount', 'description', 'category', 'account', 'hash', 'scraped by']
const row = (description: string, amount = -50, category = '', by = 'card') => ['2026-12-01', amount, description, category, '1', description + amount, by]
const data = (rows: unknown[][], more: Partial<Data['settings']> = {}, rules: [string, string][] = []): Data =>
  ({ rows: [HEADER, ...rows], rules, settings: { ...DEFAULT_SETTINGS, ...more }, dismissed: [], lastRun: null, loadedAt: 0 })
const unknown = (d: Data) => unknownMerchants(d, txsOf(d)).sort()

test('only card merchants the app cannot place are asked about', () => {
  const rows = [
    row('ארומה תל אביב'), // name gives both
    row('שופרסל דיל'), // category known, building only from the category
    row('בוטיק נועה'), row('בוטיק נועה', -80),
    row('זיכוי בלבד', 30),
    row('יוסי כהן', -900, '', 'bank-upload'),
    row('paybox יוסי כהן'),
    row('12345678'),
    row('החזר לדנה'), // the user's own rule says transfers
  ]
  const rules: [string, string][] = [['החזר לדנה', 'העברות']]
  assert.deepEqual(unknown(data(rows, {}, rules)), ['בוטיק נועה', 'שופרסל דיל'].sort())
  assert.deepEqual(unknown(data(rows, { merchantGuesses: { 'בוטיק נועה': [OTHER, 'tower'], 'שופרסל דיל': ['סופר ומכולת', 'super'] } }, rules)), [])
  // Both chosen by the user: nothing to ask, also when the choice is "other"
  assert.deepEqual(unknown(data([row('בוטיק נועה')], { buildingKinds: { 'בוטיק נועה': 'fashion' } }, [['בוטיק נועה', OTHER]])), [])
})

test('category: own rule, then keyword, then card hint, then Claude', () => {
  const guess: Record<string, MerchantGuess> = { 'בוטיק נועה': ['קניות אונליין', 'fashion'], 'ארומה': ['בריאות', 'pharm'] }
  const cat = (r: unknown[], rules: [string, string][] = []) => rowsToTxs([HEADER, r], new Map(rules), guess)[0]
  assert.equal(cat(row('בוטיק נועה')).category, 'קניות אונליין')
  assert.equal(cat(row('בוטיק נועה')).claude!.used, true)
  assert.equal(cat(row('בוטיק נועה'), [['בוטיק נועה', 'בילויים']]).category, 'בילויים')
  assert.equal(cat(row('בוטיק נועה'), [['בוטיק נועה', OTHER]]).category, OTHER)
  assert.equal(cat(row('בוטיק נועה', -50, 'מסעדות')).category, 'אוכל בחוץ')
  assert.equal(cat(row('ארומה')).category, 'אוכל בחוץ')
  assert.equal(cat(row('ארומה')).claude!.used, false)
  assert.equal(cat(row('בוטיק נועה', 50, '', 'bank-upload')).category, INCOME)
})

test('a guess follows a renamed category, and falls to other when it was deleted', () => {
  const merchantGuesses: Record<string, MerchantGuess> = { 'בוטיק נועה': ['בילויים', 'fashion'] }
  const categories = DEFAULT_CATEGORIES.map((c) => (c === 'בילויים' ? 'כיף' : c))
  assert.equal(txsOf(data([row('בוטיק נועה')], { merchantGuesses, categories, aliases: { 'בילויים': 'כיף' } }))[0].category, 'כיף')
  assert.equal(txsOf(data([row('בוטיק נועה')], { merchantGuesses, categories }))[0].category, OTHER)
})

test('building: name, then Claude when it agrees on the category, then the category', () => {
  assert.equal(kindOf('אבו חסן', 'אוכל בחוץ', { category: 'אוכל בחוץ', kind: 'falafel' }), 'falafel')
  assert.equal(kindOf('אבו חסן', 'אוכל בחוץ', { category: 'בילויים', kind: 'stage' }), 'food')
  assert.equal(kindOf('אבו חסן', 'אוכל בחוץ', { category: 'אוכל בחוץ', kind: 'tower' }), 'food')
  assert.equal(kindOf('אבו חסן', 'בילויים', { category: OTHER, kind: 'bar' }), 'bar')
  assert.equal(kindOf('ארומה', 'אוכל בחוץ', { category: 'אוכל בחוץ', kind: 'pizza' }), 'cafe')
  assert.equal(kindOf('אבו חסן', OTHER, { category: OTHER, kind: 'constructor' }), 'tower')
})

test('guesses are one settings row, written only when there are any; broken ones are ignored', () => {
  const rows = [['key', 'value'], ['budget', 5]]
  assert.ok(!mergeSettings(rows, { budget: 6 }, DEFAULT_CATEGORIES).some((r) => r[0] === 'merchantGuesses'))
  const saved = mergeSettings(rows, { merchantGuesses: { a: ['בריאות', 'clinic'] } }, DEFAULT_CATEGORIES)
  assert.deepEqual(saved.find((r) => r[0] === 'merchantGuesses'), ['merchantGuesses', '{"a":["בריאות","clinic"]}'])
})

// The server
const env = (answer: unknown = null) => {
  const asked: any[] = []
  return { asked, GOOGLE_CLIENT_ID: 'app', ALLOWED_EMAIL: 'Me@example.com', CLAUDE: { ask: async (r: unknown) => (asked.push(r), answer) } }
}
const google = (info: object | null, status = info ? 200 : 400) => async () => new Response(JSON.stringify(info ?? {}), { status })
const ME = { aud: 'app', email: 'me@example.com', email_verified: 'true' }
const good = { names: ['a', 'b', 'c'], categories: ['בריאות', OTHER], kinds: { tower: 'רגיל', clinic: 'מרפאה' } }
const post = (body: unknown = good, headers: Record<string, string> = {}) =>
  new Request('https://x/merchants', { method: 'POST', headers: { authorization: 'Bearer t', origin: 'https://bogoch.github.io', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) })

test('server: only the owner, signed in to this app, reaches Claude', async () => {
  for (const [info, status] of [
    [null, 401],
    [{ ...ME, aud: 'another app' }, 401],
    [{ ...ME, email: 'other@example.com' }, 403],
    [{ ...ME, email_verified: 'false' }, 403],
    [{ aud: 'app' }, 403],
  ] as const) {
    const e = env()
    assert.equal((await handle(post(), e, google(info))).status, status, JSON.stringify(info))
    assert.equal(e.asked.length, 0)
  }
  const none = env()
  assert.equal((await handle(post(good, { authorization: '' }), none, google(ME))).status, 401)
  assert.equal((await handle(post(), { ...none, ALLOWED_EMAIL: undefined }, google({ ...ME, email: '' }))).status, 403)
  assert.equal((await handle(post(), { ...none, GOOGLE_CLIENT_ID: undefined }, google({ email: ME.email, email_verified: 'true' }))).status, 401)
  assert.equal((await handle(post(), none, google({}, 500))).status, 503)
  assert.equal(none.asked.length, 0)
})

test('server: answers in the order of the names, and drops what is not on the lists', async () => {
  const e = env({ ok: true, json: { merchants: [{ n: 3, category: 'בריאות', kind: 'clinic' }, { n: 1, category: 'המצאה', kind: 'clinic' }] } })
  const res = await handle(post(), e, google(ME))
  assert.deepEqual(await res.json(), { merchants: [null, null, { category: 'בריאות', kind: 'clinic' }] })
  assert.equal(res.headers.get('access-control-allow-origin'), 'https://bogoch.github.io')
  assert.equal(e.asked[0].app, 'finance-app')
})

test('server: bad requests, a big body and a failed Claude call', async () => {
  const e = env({ ok: false, error: 'app_daily_cap' })
  for (const bad of ['{', '{}', { ...good, names: [] }, { ...good, names: Array(MAX_NAMES + 1).fill('a') }, { ...good, names: [5] }, { ...good, names: ['x'.repeat(81)] }, { ...good, kinds: [] }]) {
    assert.equal((await handle(post(bad), e, google(ME))).status, 400, JSON.stringify(bad).slice(0, 60))
  }
  assert.equal((await handle(post('x'.repeat(30_000)), e, google(ME))).status, 413)
  assert.equal(e.asked.length, 0)
  const res = await handle(post(), e, google(ME))
  assert.deepEqual([res.status, await res.json()], [502, { error: 'app_daily_cap' }])
  const other = await handle(new Request('https://x/merchants', { method: 'OPTIONS', headers: { origin: 'https://evil.example' } }), e)
  assert.equal(other.headers.get('access-control-allow-origin'), null)
})

test('the app sends only names, categories and buildings, and saves what Claude skipped as "other"', async () => {
  ;(globalThis as any).localStorage = { getItem: () => JSON.stringify({ access_token: 't', expires_at: Date.now() + 3600_000 }) }
  let sent: any
  globalThis.fetch = (async (_: string, init: RequestInit) => {
    sent = JSON.parse(String(init.body))
    return Response.json({ merchants: [{ category: 'בריאות', kind: 'clinic' }, null] })
  }) as typeof fetch
  assert.deepEqual(await askMerchants(['a', 'b'], ['בריאות']), { a: ['בריאות', 'clinic'], b: [OTHER, 'tower'] })
  assert.deepEqual(sent, { names: ['a', 'b'], categories: ['בריאות', OTHER], kinds: KINDS })
  globalThis.fetch = (async () => Response.json({ error: 'app_daily_cap' }, { status: 502 })) as typeof fetch
  await assert.rejects(askMerchants(['a'], []), /app_daily_cap/)
})
