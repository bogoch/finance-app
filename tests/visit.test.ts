// Synthetic data only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rowsToTxs } from '../src/lib/model.ts'
import { markerOf, newsSince, resume, show, sinceLabel, type Visit } from '../src/lib/visit.ts'

const H = ['date', 'amount', 'description', 'memo', 'category', 'account', 'hash', 'comment', 'scraped at', 'scraped by']
const row = (hash: string, added: unknown, date = '10/03/2026', amount = -50, desc = 'חנות', by = 'moneyman') => [date, amount, desc, '', '', '1111', hash, '', added, by]
const txs = (...rows: unknown[][]) => rowsToTxs([H, ...rows], new Map())
const TODAY = '2026-03-12'
const MIN = 60_000
const old = [row('a', '2026-03-10'), row('b', '2026-03-11')]
const base = markerOf(txs(...old), 1)
const ids = (rows: unknown[][], b = base) => newsSince(b, txs(...rows), TODAY)?.list.map((t) => t.id).sort() ?? null

test('new is by when the row was added, also later on the same day, not by its own date', () => {
  assert.deepEqual(ids([...old, row('c', '2026-03-11'), row('d', '2026-03-12', '01/01/2026')]), ['c', 'd'])
  assert.deepEqual(ids([...old, row('serial', 46093)]), ['serial']) // 12/03/2026 as a Sheets number
})

test('the same rows, in any order, or a row without an added date are not new', () => {
  assert.equal(ids([...old].reverse()), null)
  assert.equal(ids([...old, row('x', '')]), null)
  assert.equal(ids(old, null as never), null)
})

test('refunds reduce the sum, income is apart, card bills and future payments are left out', () => {
  const n = newsSince(base, txs(...old,
    row('buy', '2026-03-12', '12/03/2026', -100),
    row('refund', '2026-03-12', '12/03/2026', 30),
    row('future', '2026-03-12', '20/03/2026', -500),
    row('salary', '2026-03-12', '12/03/2026', 9000, 'משכורת', 'bank-upload'),
    row('bill', '2026-03-12', '12/03/2026', -4000, 'כאל חיוב', 'bank-upload')), TODAY)!
  assert.deepEqual([n.count, n.total, n.incomeCount, n.income], [2, 70, 1, 9000])
  assert.deepEqual(n.list.map((t) => t.id).sort(), ['buy', 'refund', 'salary'])
})

test('a visit keeps its base through refreshes; half an hour away starts a new one', () => {
  const m2 = markerOf(txs(...old, row('c', '2026-03-12')), 2)
  let v: Visit = show(null, base, 0)
  assert.equal(v.base, null) // first run ever
  v = show(resume(v, 60 * MIN), m2, 60 * MIN)
  assert.deepEqual([v.base, v.seen], [base, m2])
  v = resume({ ...v, active: 100 * MIN }, 129 * MIN)
  assert.equal(v.base, base)
  assert.equal(show(v, base, 129 * MIN).seen, m2) // older data from another tab
  assert.equal(resume(v, 159 * MIN).base, m2)
})

test('sinceLabel', () => {
  const now = new Date(2026, 2, 12, 9, 0).getTime() // Thursday
  const at = (day: number, h = 23) => sinceLabel(new Date(2026, 2, day, h, 5).getTime(), now)
  assert.deepEqual([at(12, 7), at(11), at(10), at(8), at(5)], ['מאז 07:05', 'מאז אתמול', 'מאז שלשום', 'מאז יום ראשון', 'מאז 5/3'])
})
