import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CARD_PAYMENT, DEFAULT_SETTINGS, OTHER, rowsToTxs, type Tx } from '../src/lib/model.ts'
import { back, choose, requeue, restore, skip, startTriage, suggestCategory, triageItems, triageSummary, type TriageItem } from '../src/lib/triage.ts'

const HEADER = ['date', 'amount', 'description', 'memo', 'category', 'account', 'hash']
const txs = (rows: [string, number, string, string?][], rules: [string, string][] = []): Tx[] =>
  rowsToTxs([HEADER, ...rows.map(([date, amount, name, cat = ''], i) => [date, amount, name, '', cat, '1', `h${i}`])], new Map(rules))

test('triage lists money-out merchants in "other", biggest total first', () => {
  const list = txs([
    ['01/12/2026', -30, 'חנות א'],
    ['05/12/2026', -40, 'חנות א'],
    ['03/12/2026', -100, 'חנות ב'],
    ['03/12/2026', -500, 'שופרסל'],
    ['03/12/2026', 900, 'חנות ג'],
    ['03/12/2026', -900, ''],
  ])
  assert.deepEqual(triageItems(list, []), [
    { key: 'חנות ב', name: 'חנות ב', count: 1, total: 100, last: '2026-12-03', before: undefined },
    { key: 'חנות א', name: 'חנות א', count: 2, total: 70, last: '2026-12-05', before: undefined },
  ])
})

test('triage skips a merchant left in "other" on purpose, and offers one whose category was deleted', () => {
  const rows: [string, number, string][] = [['01/12/2026', -30, 'חנות א'], ['01/12/2026', -20, 'חנות ב']]
  const list = txs(rows).map((t) => ({ ...t, category: OTHER }))
  assert.deepEqual(triageItems(list, [['חנות א', OTHER], ['חנות ב', 'נמחקה']]).map((x) => [x.key, x.before]), [['חנות ב', 'נמחקה']])
  // Only the money-in rule says "other": the charges are still offered.
  assert.equal(triageItems(list, [['+חנות א', OTHER]]).length, 2)
})

test('suggestion: a majority of at least two merchants with the same card category', () => {
  const list = txs([['01/12/2026', -1, 'חדש', 'שונות'], ...['א', 'ב', 'ג', 'ד'].map((n): [string, number, string, string] => ['01/12/2026', -1, n, 'שונות']), ['01/12/2026', -1, 'ה', 'אחרת'], ['01/12/2026', -1, 'ריק']])
  const guess = (rules: [string, string][], key = 'חדש') => suggestCategory(key, list, rules, DEFAULT_SETTINGS)
  assert.equal(guess([['א', 'בילויים'], ['ב', 'בילויים']]), 'בילויים')
  assert.equal(guess([['א', 'בילויים'], ['ב', 'בילויים'], ['ג', 'בריאות']]), 'בילויים')
  assert.equal(guess([['א', 'בילויים']]), null)
  assert.equal(guess([['א', 'בילויים'], ['ה', 'בילויים']]), null)
  assert.equal(guess([['א', 'בילויים'], ['ב', 'בילויים'], ['ג', 'בריאות'], ['ד', OTHER]]), null) // half is not a majority
  assert.equal(guess([['א', OTHER], ['ב', OTHER]]), null)
  assert.equal(guess([['א', CARD_PAYMENT], ['ב', CARD_PAYMENT]]), null)
  assert.equal(guess([['א', 'נמחקה'], ['ב', 'נמחקה']]), null)
  assert.equal(guess([['א', 'בילויים'], ['ב', 'בילויים']], 'ריק'), null)
  const renamed = { ...DEFAULT_SETTINGS, aliases: { 'ישן': 'בילויים' } }
  assert.equal(suggestCategory('חדש', list, [['א', 'ישן'], ['ב', 'בילויים']], renamed), 'בילויים')
})

const item = (key: string, total: number): TriageItem => ({ key, name: key, count: 1, total, last: '2026-12-01' })
const start = () => startTriage([item('a', 30), item('b', 20), item('c', 10)])
const shown = (s: ReturnType<typeof start>) => s.items[s.at]?.key

test('a run: choose, leave in "other", skip, and the summary', () => {
  let s = choose(choose(start(), { category: 'בריאות' }), { category: OTHER })
  s = skip(skip(s))
  assert.equal(shown(s), undefined)
  assert.deepEqual(triageSummary(s), { moved: 1, amount: 30, left: 1, skipped: 1 })
})

test('back returns to the previous merchant and drops its choice', () => {
  const s = back(choose(start(), { category: 'בריאות' }))
  assert.equal(shown(s), 'a')
  assert.equal(s.choices.size, 0)
  assert.equal(back(s), s)
})

test('a failed save puts the merchant at the end and keeps the one on screen', () => {
  const choice = { category: 'בריאות' }
  let s = requeue(choose(start(), choice), 'a', choice)
  assert.deepEqual([shown(s), s.items.map((x) => x.key).join(''), s.choices.size, s.failed.has('a')], ['b', 'bca', 0, true])
  s = skip(skip(s))
  assert.equal(shown(s), 'a')
  assert.equal(choose(s, choice).failed.size, 0)
  // From the summary it comes back on screen; an outdated failure changes nothing.
  const last = { category: 'בריאות' }
  const end = choose(skip(skip(start())), last)
  assert.equal(shown(requeue(end, 'c', last)), 'c')
  assert.equal(requeue(end, 'c', choice), end)
})

test('a failed undo brings the choice back unless there is a newer one', () => {
  const choice = { category: 'בריאות' }
  const s = back(choose(start(), choice))
  assert.equal(restore(s, 'a', choice).choices.get('a'), choice)
  const newer = choose(s, { category: 'ביטוחים' })
  assert.equal(restore(newer, 'a', choice), newer)
})
