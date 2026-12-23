import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { addBankRows, cached, clearAll, deleteRule, dismiss, enqueue, load, mergeSettings, saveKind, saveRecurring, saveRule, saveSettings, txsOf, withRecurring, type Data, saveRules } from '../src/lib/store.ts'
import { parseBankSheet, toSheetRows } from '../src/lib/bank.ts'
import { expectedCharges, findRecurring, hiddenRecurring } from '../src/lib/recurring.ts'
import { startScrape } from '../src/lib/github.ts'
import { CARD_PAYMENT, DEFAULT_SETTINGS, INCOME, OTHER, categoryNameError, categoryResolver, displayName, findAlerts, normalizeMerchant, renameError, spend, type Settings } from '../src/lib/model.ts'

// A tiny in-memory Google Sheet behind fetch. `before` runs ahead of each reply and may delay or fail it.
let sheet: Record<string, unknown[][]>
let before: (method: string, path: string) => Promise<void> | void
const mem = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) },
})
// Like the real one: a request whose signal aborts is rejected with the signal's reason.
globalThis.fetch = ((url: string, init: RequestInit = {}) =>
  Promise.race([answer(url, init), new Promise((_, no) => init.signal?.addEventListener('abort', () => no(init.signal!.reason)))])) as typeof fetch
async function answer(url: string, init: RequestInit) {
  const u = new URL(url)
  const path = decodeURIComponent(u.pathname.replace('/v4/spreadsheets/ID', ''))
  const method = init.method ?? 'GET'
  const body = init.body ? JSON.parse(String(init.body)) : null
  const tab = path.match(/^\/values\/(.+)!/)?.[1] ?? ''
  // The reply is taken from the sheet when the request arrives; `before` then holds the answer back.
  let out: unknown = {}
  if (path === '') out = { sheets: Object.keys(sheet).map((title) => ({ properties: { title } })) }
  else if (path === ':batchUpdate') {
    const title = body.requests[0].addSheet.properties.title
    if (sheet[title]) return new Response('{}', { status: 400 })
    sheet[title] = []
  } else if (path.endsWith(':batchGet')) out = { valueRanges: u.searchParams.getAll('ranges').map((r) => ({ values: structuredClone(sheet[r.split('!')[0]]) })) }
  else if (path.endsWith(':append')) sheet[tab].push(...body.values)
  else if (path.endsWith(':clear')) sheet[tab].splice(Number(path.match(/!A(\d+)/)![1]) - 1)
  else if (method === 'GET') out = sheet[tab].length ? { values: sheet[tab] } : {}
  else if (method === 'PUT') body.values.forEach((r: unknown[], i: number) => (sheet[tab][i] = r))
  const reply = JSON.stringify(out)
  await before(method, path)
  return new Response(reply)
}

const HEADER = ['date', 'amount', 'description', 'memo', 'category', 'account', 'hash', 'comment', 'scraped at', 'scraped by', 'identifier', 'chargedCurrency']
const tick = (ms = 5) => new Promise<void>((r) => setTimeout(r, ms))

beforeEach(() => {
  clearAll()
  mem.set('fa.token', JSON.stringify({ access_token: 'fake', expires_at: Date.now() + 3600_000 }))
  sheet = { _moneyman: [HEADER] }
  before = () => {}
})

test('queue runs jobs one at a time, in order, and survives a failed one', async () => {
  const log: string[] = []
  const job = (name: string, fail = false) => async () => {
    log.push(`${name}+`)
    await tick()
    log.push(`${name}-`)
    if (fail) throw new Error(name)
    return name
  }
  const all = await Promise.allSettled([enqueue(job('a')), enqueue(job('b', true)), enqueue(job('c'))])
  assert.deepEqual(log, ['a+', 'a-', 'b+', 'b-', 'c+', 'c-'])
  assert.deepEqual(all.map((r) => r.status), ['fulfilled', 'rejected', 'fulfilled'])
})

test('two quick dismissals from the same screen data are both kept, and a repeated one is written once', async () => {
  const d = await load('ID')
  const [, , last] = await Promise.all([dismiss('ID', d, 'a'), dismiss('ID', d, 'b'), dismiss('ID', d, 'a')])
  assert.deepEqual(last.dismissed, ['a', 'b'])
  assert.deepEqual(cached()!.dismissed, ['a', 'b'])
  assert.deepEqual(sheet._dismissed, [['alert'], ['a'], ['b']])
})

test('different writes from the same screen data do not undo each other', async () => {
  const d = await load('ID')
  await Promise.all([saveRule('ID', d, 'm1', 'סופר'), dismiss('ID', d, 'a'), saveSettings('ID', d, { budget: 5000 }), saveRule('ID', d, 'm2', 'דלק'), deleteRule('ID', d, 'm1')])
  const c = cached()!
  assert.deepEqual(c.rules, [['m2', 'דלק']])
  assert.deepEqual(c.dismissed, ['a'])
  assert.equal(c.settings.budget, 5000)
  const fresh = await load('ID')
  assert.deepEqual([fresh.rules, fresh.dismissed, fresh.settings], [c.rules, c.dismissed, c.settings])
})

const countRuleWrites = () => {
  const n = { puts: 0 }
  before = (method, path) => {
    if (method === 'PUT' && path.includes('_rules')) n.puts++
    return tick(2)
  }
  return n
}

test('quick rule changes share a write and keep rules saved on another device', async () => {
  const d = await load('ID')
  sheet._rules = [['merchant', 'category'], ['theirs', 'דלק'], ['m1', 'ישן']]
  const n = countRuleWrites()
  const saves = Array.from({ length: 5 }, (_, i) => saveRules('ID', d, [[`m${i}`, 'סופר']]))
  await tick(10) // the first write is on its way by now
  for (let i = 5; i < 10; i++) saves.push(saveRules('ID', d, [[`m${i}`, 'סופר']]))
  saves.push(saveRules('ID', d, [['m9', null]]))
  await Promise.all(saves)
  assert.ok(n.puts <= 2, `${n.puts} writes`)
  assert.deepEqual(cached()!.rules, [['theirs', 'דלק'], ...Array.from({ length: 9 }, (_, i) => [`m${i}`, 'סופר'])])
  assert.deepEqual(sheet._rules.slice(1), cached()!.rules)
})

test('a rule change does not jump ahead of a job that was queued before it', async () => {
  const d = await load('ID')
  const seen: unknown[] = []
  const a = saveRules('ID', d, [['m', 'סופר']])
  const between = enqueue(async () => seen.push(...cached()!.rules))
  const b = saveRules('ID', d, [['m', 'דלק']])
  await Promise.all([a, between, b])
  assert.deepEqual(seen, [['m', 'סופר']])
  assert.deepEqual(cached()!.rules, [['m', 'דלק']])
})

test('a failed batch rejects every change in it, and the next change starts a new one', async () => {
  const d = await load('ID')
  let fail = true
  before = () => {
    if (fail) throw new TypeError('network')
  }
  const res = await Promise.allSettled([saveRules('ID', d, [['a', 'סופר']]), saveRules('ID', d, [['b', 'סופר']])])
  assert.deepEqual(res.map((r) => r.status), ['rejected', 'rejected'])
  fail = false
  assert.deepEqual((await saveRules('ID', d, [['c', 'דלק']])).rules, [['c', 'דלק']])
})

test('a slow refresh that started before a write does not bring back the old values', async () => {
  const d = await load('ID')
  let release = () => {}
  const held = new Promise<void>((r) => (release = r))
  let first = true
  before = (_, path) => {
    if (!path.endsWith(':batchGet') || !first) return
    first = false
    return held
  }
  const refresh = load('ID') // its answer is already old when it arrives
  await tick()
  const bank = toSheetRows([{ date: '2026-12-01', amount: -200, description: 'x', reference: '1', hash: 'h1' }], '2026-12-22')
  await Promise.all([saveRule('ID', d, 'm', 'סופר'), dismiss('ID', d, 'a'), addBankRows('ID', bank)])
  release()
  for (const r of [await refresh, cached()!]) {
    assert.deepEqual(r.rules, [['m', 'סופר']])
    assert.deepEqual(r.dismissed, ['a'])
    assert.equal(r.rows.length, 2)
  }
})

test('a refresh that starts in the middle of a write waits for it', async () => {
  const d = await load('ID')
  before = (method) => (method === 'POST' ? tick(20) : undefined)
  const write = dismiss('ID', d, 'a')
  await tick()
  assert.deepEqual((await load('ID')).dismissed, ['a'])
  await write
  assert.deepEqual(cached()!.dismissed, ['a'])
})

test('the same bank file uploaded twice in parallel is added once', async () => {
  const file = [['תאריך', 'תיאור', 'אסמכתא', 'חובה', 'זכות'], ['01/12/2026', 'כספומט', '77', 200, ''], ['01/12/2026', 'כספומט', '77', 200, '']]
  const rows = toSheetRows(parseBankSheet(file), '2026-12-22')
  const res = await Promise.all([addBankRows('ID', rows), addBankRows('ID', rows)])
  assert.deepEqual(res.map((r) => [r.added, r.skipped]), [[2, 0], [0, 2]])
  assert.equal(sheet._moneyman.length, 3)
})

test('identical bank rows in one file get numbered hashes, and the first keeps the plain one', () => {
  const head = ['תאריך', 'תיאור', 'אסמכתא', 'חובה', 'זכות']
  const row = ['01/12/2026', 'כספומט', '77', 200, '']
  const one = parseBankSheet([head, row])[0].hash
  assert.equal(one.includes('#'), false)
  const other = ['02/12/2026', 'כספומט', '77', 200, '']
  const hashes = parseBankSheet([head, row, other, row, row]).map((r) => r.hash)
  assert.deepEqual([hashes[0], hashes[2], hashes[3]], [one, `${one}#2`, `${one}#3`])
  assert.equal(hashes[1].includes('#'), false)
})

test('settings merge keeps unknown keys and only touches what changed', () => {
  const rows = [['key', 'value'], ['future', 'x', 'note'], ['budget', 4000], ['alertThreshold', 700]]
  const cats = JSON.stringify(DEFAULT_SETTINGS.categories)
  assert.deepEqual(mergeSettings(rows, { budget: null }, DEFAULT_SETTINGS.categories), [
    ['key', 'value'], ['future', 'x', 'note'], ['budget', ''], ['alertThreshold', 700], ['categories', cats],
  ])
  assert.deepEqual(mergeSettings([], { budget: 1 }, [])[0], ['key', 'value'])
})

test('settings merge keeps categories added or removed since the screen was drawn', () => {
  const merge = (now: string[], next: string[], shown: string[]) =>
    JSON.parse(String(mergeSettings([['key', 'value'], ['categories', JSON.stringify(now)]], { categories: next }, shown).find((r) => r[0] === 'categories')![1]))
  assert.deepEqual(merge(['א', 'ב', 'חדש', 'אחר'], ['ב', 'אחר'], ['א', 'ב', 'אחר']), ['ב', 'חדש', 'אחר'])
  assert.deepEqual(merge(['ב', 'אחר'], ['א', 'ב', 'ג', 'אחר'], ['א', 'ב', 'אחר']), ['ב', 'ג', 'אחר'])
  assert.deepEqual(merge(['א', 'ב', 'אחר'], ['ב', 'א', 'אחר'], ['א', 'ב', 'אחר']), ['ב', 'א', 'אחר'])
})

test('saving settings fails without writing when the tab cannot be read again', async () => {
  const d = await load('ID')
  sheet._settings = [['key', 'value'], ['future', 'x'], ['budget', 4000]]
  const writes: string[] = []
  before = (method, path) => {
    if (method !== 'GET') writes.push(path)
    if (path.endsWith(':batchGet')) throw new TypeError('network')
  }
  await assert.rejects(saveSettings('ID', d, { budget: 1 }))
  assert.deepEqual(writes, [])
  assert.deepEqual(sheet._settings[2], ['budget', 4000])
})

test('two quick renames keep their places, and renaming the same category twice keeps the last name', () => {
  const merge = (now: string[], next: string[], shown: string[]) =>
    JSON.parse(String(mergeSettings([['key', 'value'], ['categories', JSON.stringify(now)]], { categories: next }, shown).find((r) => r[0] === 'categories')![1]))
  const shown = ['א', 'ב', 'ג', 'אחר']
  assert.deepEqual(merge(['א1', 'ב', 'ג', 'אחר'], ['א', 'ב1', 'ג', 'אחר'], shown), ['א1', 'ב1', 'ג', 'אחר'])
  assert.deepEqual(merge(['א1', 'ב', 'ג', 'אחר'], ['א2', 'ב', 'ג', 'אחר'], shown), ['א2', 'ב', 'ג', 'אחר'])
})

test('a request that never answers times out, and later writes go through', async (t) => {
  const d = await load('ID')
  const asked: number[] = []
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    asked.push(ms)
    const c = new AbortController()
    setTimeout(() => c.abort(new DOMException('timeout', 'TimeoutError')), 20)
    return c.signal
  })
  let hang = true
  before = () => {
    if (!hang) return
    hang = false // only one request hangs
    return new Promise(() => {})
  }
  const stuck = dismiss('ID', d, 'a')
  const next = dismiss('ID', d, 'b')
  await assert.rejects(stuck, /הגיליון לא הגיב בזמן/)
  assert.deepEqual((await next).dismissed, ['b'])
  assert.ok(asked.every((ms) => ms === 45_000))
  hang = true
  mem.set('fa.ghToken', 'fake')
  await assert.rejects(startScrape(), /GitHub לא הגיב בזמן/)
  mem.delete('fa.ghToken')
})

test('a slow older refresh does not overwrite a newer one', async () => {
  let release = () => {}
  const held = new Promise<void>((r) => (release = r))
  let first = true
  before = (_, path) => {
    if (!path.endsWith(':batchGet') || !first) return
    first = false
    return held
  }
  const old = load('ID')
  await tick()
  sheet._moneyman.push(['01/12/2026', -5])
  assert.equal((await load('ID')).rows.length, 2)
  release()
  assert.equal((await old).rows.length, 2)
  assert.equal(cached()!.rows.length, 2)
})

test('a tab left without a header gets one before the first row', async () => {
  const d = await load('ID')
  sheet._dismissed = []
  await dismiss('ID', d, 'a')
  await dismiss('ID', d, 'b')
  assert.deepEqual(sheet._dismissed, [['alert'], ['a'], ['b']])
  assert.deepEqual((await load('ID')).dismissed, ['a', 'b'])
})

// Renaming categories. Synthetic card rows: one by keyword, one by card hint, one by the user's rule.
const cardRow = (description: string, category = '') => ['01/12/2026', -50, description, '', category, '1', description, '', '', 'x', '', '']
const catsOf = (d: Data) => Object.fromEntries(txsOf(d).map((t) => [t.description, t.category]))
const rename = async (from: string, to: string, d = cached()!) =>
  saveSettings('ID', d, { categories: d.settings.categories.map((c) => (c === from ? to : c)) })
const setting = (key: string) => sheet._settings.find((r) => r[0] === key)?.[1]
const KEYWORD = 'שופרסל', HINT = 'גן אירועים', RULE = 'חנות של דנה'
const threeRows = () => {
  sheet._moneyman = [HEADER, cardRow(KEYWORD), cardRow(HINT, 'מסעדות'), cardRow(RULE)]
  sheet._rules = [['merchant', 'category'], [normalizeMerchant(RULE), 'סופר ומכולת']]
}

test('renaming a category keeps its transactions, and leaves the rules as they were', async () => {
  threeRows()
  await load('ID')
  const rules = structuredClone(sheet._rules)
  await rename('סופר ומכולת', 'אוכל לבית')
  await rename('אוכל בחוץ', 'מסעדות')
  for (const d of [cached()!, await load('ID')]) assert.deepEqual(catsOf(d), { [KEYWORD]: 'אוכל לבית', [HINT]: 'מסעדות', [RULE]: 'אוכל לבית' })
  assert.deepEqual(sheet._rules, rules)
  assert.deepEqual(JSON.parse(String(setting('aliases'))), { 'סופר ומכולת': 'אוכל לבית', 'אוכל בחוץ': 'מסעדות' })
  assert.ok(sheet._settings.every((r) => r.length === 2))
})

test('renaming twice follows the last name, and renaming back clears the old alias', async () => {
  threeRows()
  await load('ID')
  await rename('סופר ומכולת', 'ב')
  await saveRule('ID', cached()!, normalizeMerchant(HINT), 'ב')
  await rename('ב', 'ג')
  assert.deepEqual(catsOf(cached()!), { [KEYWORD]: 'ג', [HINT]: 'ג', [RULE]: 'ג' })
  await rename('ג', 'סופר ומכולת')
  assert.deepEqual(catsOf(cached()!), { [KEYWORD]: 'סופר ומכולת', [HINT]: 'סופר ומכולת', [RULE]: 'סופר ומכולת' })
  assert.equal(Object.hasOwn(cached()!.settings.aliases, 'סופר ומכולת'), false)
})

test('a new category named like a middle name of a chain does not take over the older names', async () => {
  threeRows()
  await load('ID')
  await rename('סופר ומכולת', 'ב')
  await rename('ב', 'ג')
  await saveSettings('ID', cached()!, { categories: ['ב', ...cached()!.settings.categories] })
  assert.equal(catsOf(cached()!)[KEYWORD], 'ג')
  assert.deepEqual(cached()!.settings.aliases, { 'סופר ומכולת': 'ג' })
})

test('deleting a renamed category sends its transactions to other', async () => {
  threeRows()
  await load('ID')
  await rename('סופר ומכולת', 'ב')
  await saveSettings('ID', cached()!, { categories: cached()!.settings.categories.filter((c) => c !== 'ב') })
  assert.deepEqual(catsOf(cached()!), { [KEYWORD]: OTHER, [HINT]: 'אוכל בחוץ', [RULE]: OTHER })
})

test('a new category with an old built-in name means itself, also after it is deleted', async () => {
  threeRows()
  await load('ID')
  await rename('סופר ומכולת', 'ב')
  await saveSettings('ID', cached()!, { categories: ['סופר ומכולת', ...cached()!.settings.categories] })
  assert.equal(catsOf(cached()!)[KEYWORD], 'סופר ומכולת')
  assert.equal(setting('aliases'), '{}')
  await saveSettings('ID', cached()!, { categories: cached()!.settings.categories.filter((c) => c !== 'סופר ומכולת') })
  assert.equal(catsOf(cached()!)[KEYWORD], OTHER)
})

test('two renames of the same category from the same screen data end at the last name', async () => {
  threeRows()
  const d = await load('ID')
  await Promise.all([rename('סופר ומכולת', 'ב', d), rename('אוכל בחוץ', 'ד', d), rename('סופר ומכולת', 'ג', d)])
  assert.deepEqual(catsOf(cached()!), { [KEYWORD]: 'ג', [HINT]: 'ד', [RULE]: 'ג' })
  assert.deepEqual(cached()!.settings.aliases, { 'סופר ומכולת': 'ג', 'ב': 'ג', 'אוכל בחוץ': 'ד' })
})

test('a rename from an old screen, after another device renamed and added, keeps one category', async () => {
  threeRows()
  const d = await load('ID')
  await rename('סופר ומכולת', 'ב', d)
  await saveSettings('ID', cached()!, { categories: ['חדש', ...cached()!.settings.categories] })
  await rename('סופר ומכולת', 'ג', d)
  const { categories } = cached()!.settings
  assert.deepEqual([categories.includes('ב'), categories.includes('ג'), categories.includes('חדש')], [false, true, true])
  assert.equal(catsOf(cached()!)[KEYWORD], 'ג')
})

test('aliases: the list wins, cycles and dead ends go to other', () => {
  const resolve = categoryResolver({ ...DEFAULT_SETTINGS, categories: ['א', 'ג', OTHER], aliases: { 'א': 'ג', '1': '2', '2': 'ג', x: 'y', y: 'x', z: 'gone' } })
  assert.deepEqual(['א', '1', 'x', 'z', 'constructor', CARD_PAYMENT].map(resolve), ['א', 'ג', OTHER, OTHER, OTHER, CARD_PAYMENT])
})

test('broken aliases in the sheet or an old cache are ignored', async () => {
  threeRows()
  for (const bad of ['', '{', 'null', '[]', '["a"]', '5', '"x"', '{"סופר ומכולת":{"a":1},"אוכל בחוץ":"","__proto__":"x"}', JSON.stringify({ [OTHER]: 'ביטוחים', [INCOME]: 'ביטוחים', 'סופר ומכולת': INCOME })]) {
    sheet._settings = [['key', 'value'], ['aliases', bad]]
    const d = await load('ID')
    assert.deepEqual(catsOf(d), { [KEYWORD]: 'סופר ומכולת', [HINT]: 'אוכל בחוץ', [RULE]: 'סופר ומכולת' }, bad)
    assert.equal(d.settings.aliases[OTHER], undefined)
    await saveSettings('ID', d, { budget: 7 })
    assert.equal(setting('aliases'), bad) // untouched by an unrelated save
    await rename('סופר ומכולת', 'ב')
    assert.equal(catsOf(cached()!)[KEYWORD], 'ב', bad)
  }
  const { aliases: _, ...old } = cached()!.settings
  assert.equal(txsOf({ ...cached()!, settings: old as Settings }).length, 3)
})

test('category names that cannot be used', () => {
  const list = ['א', 'ב ג', OTHER]
  assert.equal(categoryNameError('חדש', list), null)
  assert.ok(categoryNameError('  ', list))
  for (const n of ['א', ' א ', 'ב  ג', OTHER, INCOME, CARD_PAYMENT]) assert.ok(categoryNameError(n, list), n)
  assert.equal(categoryNameError(' א ', list, 'א'), null) // its own name
})

test('a rename cannot take a name whose transactions belong to another category', async () => {
  threeRows()
  await load('ID')
  await rename('סופר ומכולת', 'ב')
  await rename('ב', 'ג')
  const s = cached()!.settings
  for (const n of ['סופר ומכולת', ' סופר  ומכולת ', 'ב']) {
    assert.match(renameError(n, s, 'אוכל בחוץ')!, /היה של "ג"/)
    assert.equal(renameError(n, s, 'ג'), null) // back to its own old name
    assert.equal(categoryNameError(n, s.categories), null) // a new category may still use it
  }
  assert.equal(renameError('חדש', s, 'אוכל בחוץ'), null)
  assert.ok(renameError('ביטוחים', s, 'אוכל בחוץ'))
  const deleted = { ...s, categories: s.categories.filter((c) => c !== 'ג') }
  assert.equal(renameError('ב', deleted, 'אוכל בחוץ'), null)
})

test('undoing a category choice puts back the earlier rule, or no rule', async () => {
  sheet._rules = [['merchant', 'category'], ['a', 'one']]
  const d = await load('ID')
  await saveRule('ID', d, 'a', 'two')
  await saveRule('ID', d, 'a', 'one')
  await saveRule('ID', d, 'b', 'two')
  // The earlier rule is read in the queue, so it already includes an undo that was still being saved.
  const undo = deleteRule('ID', d, 'b')
  const before = await enqueue(async () => cached()!.rules.find(([k]) => k === 'b'))
  await undo
  assert.equal(before, undefined)
  assert.deepEqual(sheet._rules, [['merchant', 'category'], ['a', 'one']])
})

test('not a subscription: saved under one settings key, reversible, other rows stay', async () => {
  threeRows()
  sheet._settings = [['key', 'value'], ['futureKey', 'x', 'note'], ['budget', 900]]
  const d = await load('ID')
  await Promise.all([saveRecurring('ID', d, 'a', false), saveRecurring('ID', d, 'b', false), saveSettings('ID', d, { budget: 7 })])
  assert.equal(setting('notRecurring'), '["a","b"]')
  assert.deepEqual((await load('ID')).settings.notRecurring, ['a', 'b'])
  await saveRecurring('ID', d, 'a', true) // from old screen data
  await saveRecurring('ID', d, 'b', false) // again: no duplicate
  assert.equal(setting('notRecurring'), '["b"]')
  assert.deepEqual(sheet._settings.slice(0, 3), [['key', 'value'], ['futureKey', 'x', 'note'], ['budget', 7]])
})

test('not a subscription: broken values are ignored and left alone by other saves', async () => {
  threeRows()
  for (const [bad, want] of [['', []], ['{', []], ['null', []], ['{"a":1}', []], ['5', []], ['"a"', []], ['["a",1,null,["b"],"a"]', ['a']]] as [string, string[]][]) {
    sheet._settings = [['key', 'value'], ['notRecurring', bad]]
    const d = await load('ID')
    assert.deepEqual(d.settings.notRecurring, want, bad)
    assert.equal(txsOf(d).length, 3)
    await saveSettings('ID', d, { budget: 7 })
    assert.equal(setting('notRecurring'), bad)
  }
})

test('not a subscription: a failed save leaves the saved data as it was', async () => {
  threeRows()
  const d = await load('ID')
  before = (method) => { if (method !== 'GET') throw new TypeError('Failed to fetch') }
  await assert.rejects(saveRecurring('ID', d, 'a', false))
  assert.deepEqual(cached()!.settings.notRecurring, [])
})

test('not a subscription: leaves recurring, forecast and price alerts, but not the spending', () => {
  const row = (date: string, amount: number, name: string) => [date, amount, name, '', '', '1111', `${date}-${name}`, '', '', 'moneyman', '', '']
  const rows = [HEADER, ...['05/09/2026', '05/10/2026', '05/11/2026'].flatMap((date) => [row(date, -100, 'חנות 12345'), row(date, -50, 'NETFLIX')]),
    row('05/12/2026', -112, 'חנות 12345'), row('28/11/2026', -10, 'קפה')]
  const data = (settings: Settings): Data => ({ rows, rules: [], settings, dismissed: [], lastRun: null, loadedAt: 0 })
  const on = txsOf(data(DEFAULT_SETTINGS))
  const shop = normalizeMerchant('חנות 12345')
  const hidden = withRecurring(DEFAULT_SETTINGS, shop, false)
  const off = txsOf(data(hidden))
  const names = (txs: typeof on) => findRecurring(txs, '2026-12-06').map((r) => r.merchant).sort()
  const price = (txs: typeof on) => findAlerts(txs, '2026-12-06', 5000).filter((a) => a.kind === 'price').length
  assert.deepEqual([names(on), price(on)], [['netflix', shop].sort(), 1])
  assert.deepEqual([names(off), price(off)], [['netflix'], 0])
  const expected = (txs: typeof on) => expectedCharges(findRecurring(txs.filter((t) => t.date < '2026-12-01'), '2026-12-02'), '2026-12-02').map((r) => r.merchant).sort()
  assert.deepEqual([expected(on), expected(off)], [['netflix', shop].sort(), ['netflix']])
  assert.equal(spend(off), spend(on))
  assert.deepEqual(hiddenRecurring(off, hidden.notRecurring), [{ merchant: shop, name: displayName('חנות 12345') }])
  assert.deepEqual(names(txsOf(data(withRecurring(hidden, shop, true)))), names(on))
})

test('a cache from before "not a subscription" still loads', async () => {
  const { notRecurring: _, ...settings } = DEFAULT_SETTINGS
  mem.set('fa.cache', JSON.stringify({ rows: [HEADER], rules: [], settings, dismissed: [], lastRun: null, loadedAt: 0 }))
  assert.deepEqual(cached()!.settings.notRecurring, [])
})

const setBudget = (category: string, amount: number, d = cached()!) => saveSettings('ID', d, { categoryBudgets: { [category]: amount } })

test('category budgets are written only when used, and removed with 0', async () => {
  threeRows()
  await load('ID')
  await saveSettings('ID', cached()!, { budget: 5000 })
  assert.equal(setting('categoryBudgets'), undefined)
  await setBudget('אוכל בחוץ', 800)
  assert.equal(setting('categoryBudgets'), '{"אוכל בחוץ":800}')
  assert.deepEqual((await load('ID')).settings.categoryBudgets, { 'אוכל בחוץ': 800 })
  await setBudget('אוכל בחוץ', 0)
  assert.equal(setting('categoryBudgets'), '{}')
  assert.equal(setting('budget'), 5000)
})

test('budgets set on two devices from the same old screen are both kept', async () => {
  threeRows()
  const d = await load('ID')
  await Promise.all([setBudget('אוכל בחוץ', 800, d), setBudget('ביטוחים', 300, d), setBudget(OTHER, 100, d)])
  await setBudget('ביטוחים', 0, d)
  assert.deepEqual(cached()!.settings.categoryBudgets, { 'אוכל בחוץ': 800, [OTHER]: 100 })
})

test('a budget follows renames, also when it is set under the old name', async () => {
  threeRows()
  const d = await load('ID')
  await setBudget('אוכל בחוץ', 800)
  await rename('אוכל בחוץ', 'מסעדות')
  assert.equal(setting('categoryBudgets'), '{"מסעדות":800}')
  await setBudget('אוכל בחוץ', 900, d)
  assert.deepEqual(cached()!.settings.categoryBudgets, { 'מסעדות': 900 })
  // A new category that takes the old name starts without a budget.
  await saveSettings('ID', cached()!, { categories: ['אוכל בחוץ', ...cached()!.settings.categories] })
  assert.deepEqual((await load('ID')).settings.categoryBudgets, { 'מסעדות': 900 })
})

test('a budget is dropped with its category and does not move to other', async () => {
  threeRows()
  const d = await load('ID')
  await setBudget('אוכל בחוץ', 800)
  await saveSettings('ID', cached()!, { categories: cached()!.settings.categories.filter((c) => c !== 'אוכל בחוץ') })
  assert.equal(setting('categoryBudgets'), '{}')
  await setBudget('אוכל בחוץ', 900, d) // from a screen that still shows it
  assert.deepEqual(cached()!.settings.categoryBudgets, {})
})

test('broken category budgets are ignored, and an unrelated save leaves them alone', async () => {
  threeRows()
  for (const bad of ['', '{', 'null', '[800]', '5', '{"אוכל בחוץ":-5,"ביטוחים":"x","בריאות":null,"מנויים":{"a":1},"בילויים":1e999,"constructor":5,"__proto__":5}', JSON.stringify({ [INCOME]: 5 })]) {
    sheet._settings = [['key', 'value'], ['categoryBudgets', bad]]
    const d = await load('ID')
    assert.deepEqual(d.settings.categoryBudgets, {}, bad)
    await saveSettings('ID', d, { budget: 7 })
    assert.equal(setting('categoryBudgets'), bad)
  }
  sheet._settings = [['key', 'value'], ['categoryBudgets', '{"אוכל בחוץ":"800","ביטוחים":-1}']]
  assert.deepEqual((await load('ID')).settings.categoryBudgets, { 'אוכל בחוץ': 800 })
})

test('picked buildings: one settings key, back to the guess removes it, broken values are ignored', async () => {
  threeRows()
  sheet._settings = [['key', 'value'], ['budget', 900]]
  const d = await load('ID')
  await saveSettings('ID', d, { budget: 7 })
  assert.equal(setting('buildingKinds'), undefined)
  await Promise.all([saveKind('ID', d, 'a', 'bank'), saveKind('ID', d, 'b', 'fuel')])
  assert.deepEqual((await load('ID')).settings.buildingKinds, { a: 'bank', b: 'fuel' })
  await saveKind('ID', d, 'a', null)
  assert.equal(setting('buildingKinds'), '{"b":"fuel"}')
  for (const bad of ['', '{', 'null', '[]', '5']) {
    sheet._settings = [['key', 'value'], ['buildingKinds', bad]]
    assert.deepEqual((await load('ID')).settings.buildingKinds, {}, bad)
  }
})
