// Synthetic data only. Never put real transactions in this repo.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { daySpread, rowsToTxs } from '../src/lib/model.ts'
import { bankAsOf, expectedCharges, findInstallments, findRecurring } from '../src/lib/recurring.ts'

const H = ['date', 'amount', 'description', 'memo', 'category', 'account', 'hash', 'comment', 'scraped at', 'scraped by', 'identifier', 'chargedCurrency']
let n = 0
const r = (date: string, amount: number, desc: string, memo = '') => [date, amount, desc, memo, '', '1111', `h${n++}`, '', '2026-01-01', 'moneyman', '', 'ILS']

test('finds monthly subscriptions and ignores shops', () => {
  const txs = rowsToTxs([
    H,
    r('02/01/2026', -74.9, 'GOOGLE ONE'), r('02/02/2026', -74.9, 'GOOGLE ONE'), r('03/03/2026', -74.9, 'GOOGLE ONE'),
    r('14/01/2026', -62.7, 'CLAUDE SUB'), r('14/02/2026', -63.4, 'CLAUDE SUB'), r('14/03/2026', -64.6, 'CLAUDE SUB'),
    r('05/01/2026', -5.5, 'מכונת חטיפים'), r('20/02/2026', -7.5, 'מכונת חטיפים'), r('09/03/2026', -9, 'מכונת חטיפים'),
    r('01/03/2026', -120, 'רמי לוי'), r('15/03/2026', -80, 'רמי לוי'), r('02/02/2026', -100, 'רמי לוי'),
    r('10/12/2025', -30, 'חדר כושר'), r('10/01/2026', -30, 'חדר כושר'),
  ], new Map())
  const rec = findRecurring(txs, '2026-03-20')
  const names = rec.map((x) => x.name).sort()
  assert.deepEqual(names, ['CLAUDE SUB', 'GOOGLE ONE', 'חדר כושר'])
  const gym = rec.find((x) => x.name === 'חדר כושר')!
  assert.equal(gym.active, false)
  const g = rec.find((x) => x.name === 'GOOGLE ONE')!
  assert.equal(g.next, '2026-04-02')
  assert.equal(g.months, 3)
})

test('installments: latest state, remaining amount and end month', () => {
  const txs = rowsToTxs([
    H,
    r('11/01/2026', -100, 'ביטוח רכב', 'תשלום 6  מתוך 10'),
    r('11/02/2026', -100, 'ביטוח רכב', 'תשלום 7  מתוך 10'),
    r('05/02/2026', -50, 'מקרר', 'תשלום 3 מתוך 3'),
  ], new Map())
  const p = findInstallments(txs, '2026-03-10')
  assert.equal(p.length, 1)
  assert.equal(p[0].paid, 7)
  assert.equal(p[0].remaining, 300)
  assert.equal(p[0].endMonth, '2026-05')
})

test('one odd month long ago does not hide a subscription', () => {
  const txs = rowsToTxs([
    H,
    r('03/06/2026', -54.9, 'NETFLIX'), r('20/06/2026', -54.9, 'NETFLIX'),
    r('03/07/2026', -54.9, 'NETFLIX'), r('03/08/2026', -54.9, 'NETFLIX'), r('03/09/2026', -54.9, 'NETFLIX'),
    r('30/09/2026', -30, 'GYM'), r('31/10/2026', -30, 'GYM'), r('30/11/2026', -30, 'GYM'),
  ], new Map())
  const rec = findRecurring(txs, '2026-09-10').map((x) => x.name)
  assert.ok(rec.includes('NETFLIX'))
  assert.ok(findRecurring(txs, '2026-12-05').some((x) => x.name === 'GYM'))
})

test('installment with a rounding remainder in the first payment finishes cleanly', () => {
  const txs = rowsToTxs([
    H,
    r('01/01/2026', -100.9, 'טלוויזיה', 'תשלום 1 מתוך 3'),
    r('01/02/2026', -100, 'טלוויזיה', 'תשלום 2 מתוך 3'),
    r('01/03/2026', -100, 'טלוויזיה', 'תשלום 3 מתוך 3'),
  ], new Map())
  assert.deepEqual(findInstallments(txs, '2026-03-10'), [])
})

test('daySpread treats the month as a circle', () => {
  assert.equal(daySpread([30, 1]), 2)
  assert.equal(daySpread([2, 3, 4]), 2)
  assert.equal(daySpread([1, 15]), 14)
})

const plans = (today: string, ...rows: unknown[][]) => findInstallments(rowsToTxs([H, ...rows], new Map()), today)

test('installments: a plan long overdue is not active', () => {
  const rows = [r('05/01/2026', -100, 'ספה', 'תשלום 2 מתוך 10')]
  assert.equal(plans('2026-03-20', ...rows).length, 1) // expected 05/02, 43 days late
  assert.equal(plans('2026-03-25', ...rows).length, 0)
})

test('installments: a bigger first payment and month-end drift stay one plan', () => {
  const p = plans('2026-04-05',
    r('31/01/2026', -140, 'ספה', 'תשלום 1 מתוך 10'), r('02/03/2026', -100, 'ספה', 'תשלום 2 מתוך 10'), r('30/03/2026', -100, 'ספה', 'תשלום 3 מתוך 10'))
  assert.equal(p.length, 1)
  assert.equal(p[0].paid, 3)
})

test('installments: an odd last payment closes its plan', () => {
  assert.deepEqual(plans('2026-03-20', r('05/02/2026', -100, 'ספה', 'תשלום 2 מתוך 3'), r('05/03/2026', -112, 'ספה', 'תשלום 3 מתוך 3')), [])
})

test('installments: same shop and length, different start months are two plans', () => {
  const p = plans('2026-03-20',
    r('05/01/2026', -104, 'ספה', 'תשלום 1 מתוך 10'), r('05/02/2026', -100, 'ספה', 'תשלום 2 מתוך 10'), r('05/03/2026', -100, 'ספה', 'תשלום 3 מתוך 10'),
    r('07/02/2026', -100, 'ספה', 'תשלום 1 מתוך 10'), r('07/03/2026', -100, 'ספה', 'תשלום 2 מתוך 10'))
  assert.deepEqual(p.map((x) => x.paid).sort(), [2, 3])
  assert.equal(new Set(p.map((x) => x.key)).size, 2)
})

test('installments: same start month, clearly different amounts are two plans', () => {
  const both = plans('2026-03-20',
    r('05/02/2026', -153, 'ספה', 'תשלום 1 מתוך 10'), r('05/02/2026', -100, 'ספה', 'תשלום 1 מתוך 10'),
    r('05/03/2026', -100, 'ספה', 'תשלום 2 מתוך 10'), r('05/03/2026', -150, 'ספה', 'תשלום 2 מתוך 10'))
  assert.deepEqual(both.map((x) => [x.paid, x.amount]).sort(), [[2, 100], [2, 150]])
  // only different payment numbers seen
  const partial = plans('2026-03-20', r('05/02/2026', -100, 'ספה', 'תשלום 4 מתוך 10'), r('05/03/2026', -250, 'ספה', 'תשלום 5 מתוך 10'))
  assert.equal(partial.length, 2)
})

test('installments: payments dated in the future are not paid yet', () => {
  const p = plans('2026-03-20', r('05/03/2026', -100, 'ספה', 'תשלום 2 מתוך 4'), r('05/04/2026', -100, 'ספה', 'תשלום 3 מתוך 4'), r('05/05/2026', -100, 'ספה', 'תשלום 4 מתוך 4'))
  assert.equal(p.length, 1)
  assert.equal(p[0].paid, 2)
  assert.equal(p[0].remaining, 200)
  const fresh = plans('2026-03-20', r('05/04/2026', -100, 'ספה', 'תשלום 1 מתוך 4'))[0]
  assert.equal(fresh.paid, 0)
  assert.equal(fresh.remaining, 400)
  assert.equal(fresh.endMonth, '2026-07')
})

const gym = () => [r('12/10/2026', -30, 'GYM'), r('12/11/2026', -30, 'GYM')]
const expected = (today: string, ...rows: unknown[][]) =>
  expectedCharges(findRecurring(rowsToTxs([H, ...rows], new Map()), today), today).map((x) => [x.name, x.next, x.late])

test('a late recurring charge stays expected, and is called late only when newer data exists', () => {
  assert.deepEqual(expected('2026-12-12', ...gym()), [['GYM', '2026-12-12', false]])
  assert.deepEqual(expected('2026-12-15', ...gym(), r('14/12/2026', -9, 'קפה')), [['GYM', '2026-12-12', true]])
  // the card has nothing newer than the expected date: still expected, no claim
  assert.deepEqual(expected('2026-12-15', ...gym(), r('12/12/2026', -9, 'קפה')), [['GYM', '2026-12-12', false]])
  // newer data only on another card, or only dated in the future
  const other = r('14/12/2026', -9, 'קפה')
  other[5] = '2222'
  assert.deepEqual(expected('2026-12-15', ...gym(), other, r('28/12/2026', -9, 'קפה')), [['GYM', '2026-12-12', false]])
  // too long: gone
  assert.deepEqual(expected('2026-12-23', ...gym(), r('22/12/2026', -9, 'קפה')), [])
  // it arrived
  assert.deepEqual(expected('2026-12-15', ...gym(), r('13/12/2026', -30, 'GYM'), r('14/12/2026', -9, 'קפה')), [])
})

test('a charge that was due at the end of last month is still expected; next month is not', () => {
  assert.deepEqual(expected('2026-12-03', r('30/09/2026', -30, 'GYM'), r('30/10/2026', -30, 'GYM'), r('02/12/2026', -9, 'קפה')), [['GYM', '2026-11-30', true]])
  assert.deepEqual(expected('2026-12-15', r('12/11/2026', -30, 'GYM'), r('12/12/2026', -30, 'GYM')), [])
})

test('a recurring charge already listed with a future date is still expected', () => {
  assert.deepEqual(expected('2026-12-10', ...gym(), r('12/12/2026', -30, 'GYM')), [['GYM', '2026-12-12', false]])
})

test('installments: a first payment three times the rest, or a small last one, is still one plan', () => {
  const p = plans('2026-04-10',
    r('05/02/2026', -300, 'ספה', 'תשלום 1 מתוך 10'), r('05/03/2026', -100, 'ספה', 'תשלום 2 מתוך 10'), r('05/04/2026', -100, 'ספה', 'תשלום 3 מתוך 10'))
  assert.deepEqual(p.map((x) => x.paid), [3])
  assert.deepEqual(plans('2026-04-10',
    r('05/02/2026', -100, 'ספה', 'תשלום 1 מתוך 3'), r('05/03/2026', -100, 'ספה', 'תשלום 2 מתוך 3'), r('05/04/2026', -40, 'ספה', 'תשלום 3 מתוך 3')), [])
})

test('installments: a postponed month does not show the plan twice', () => {
  const p = plans('2026-05-10',
    r('05/02/2026', -100, 'ספה', 'תשלום 1 מתוך 10'), r('05/03/2026', -100, 'ספה', 'תשלום 2 מתוך 10'), r('05/05/2026', -100, 'ספה', 'תשלום 3 מתוך 10'))
  assert.deepEqual(p.map((x) => x.paid), [3])
  assert.deepEqual(plans('2026-03-10', r('28/01/2026', -130, 'ספה', 'תשלום 1 מתוך 10'), r('05/03/2026', -100, 'ספה', 'תשלום 2 מתוך 10')).map((x) => x.paid), [2])
  // two equal plans, only one of them moved on: both are still running
  const two = plans('2026-05-10',
    r('05/03/2026', -100, 'ספה', 'תשלום 2 מתוך 10'), r('28/03/2026', -100, 'ספה', 'תשלום 2 מתוך 10'), r('05/05/2026', -100, 'ספה', 'תשלום 3 מתוך 10'))
  assert.deepEqual(two.map((x) => x.paid).sort(), [2, 3])
})

test('installments: after a bigger first payment, what is left uses the next listed amount', () => {
  const [p] = plans('2026-02-10', r('05/02/2026', -300, 'ספה', 'תשלום 1 מתוך 4'), r('05/03/2026', -100, 'ספה', 'תשלום 2 מתוך 4'))
  assert.deepEqual([p.paid, p.amount, p.remaining], [1, 100, 300])
})

test('a charge stays late for the full 10 days after a 31-day month', () => {
  const rows = [r('12/11/2026', -30, 'GYM'), r('12/12/2026', -30, 'GYM'), r('21/01/2027', -9, 'קפה')]
  assert.deepEqual(expected('2027-01-22', ...rows), [['GYM', '2027-01-12', true]])
  assert.deepEqual(expected('2027-01-23', ...rows), [])
})

test('installments: a second plan one payment ahead does not hide a plan that is on time', () => {
  const two = plans('2026-12-22', r('05/12/2026', -100, 'ספה', 'תשלום 4 מתוך 10'), r('20/12/2026', -100, 'ספה', 'תשלום 5 מתוך 10'))
  assert.deepEqual(two.map((x) => x.paid).sort(), [4, 5])
})

// Bank rows only arrive with a monthly file, so bank charges are judged as of the newest bank row.
const b = (date: string, amount: number, desc: string) => { const x = r(date, amount, desc); x[5] = 'בנק'; x[9] = 'bank-upload'; return x }
const rent = () => [b('01/08/2026', -3000, 'שכר דירה'), b('01/09/2026', -3000, 'שכר דירה'), b('01/10/2026', -3000, 'שכר דירה')]
const find = (today: string, name: string, ...rows: unknown[][]) =>
  findRecurring(rowsToTxs([H, ...rows], new Map()), today).find((x) => x.name === name)!

test('bank charges stay active while the bank file is old, cards do not', () => {
  const rows = [...rent(), b('20/10/2026', -10, 'עמלה'), r('01/09/2026', -30, 'GYM'), r('01/10/2026', -30, 'GYM'), r('20/12/2026', -9, 'קפה')]
  const x = find('2026-12-22', 'שכר דירה', ...rows)
  assert.deepEqual([x.active, x.late, x.unknown, x.next], [true, false, false, '2027-01-01'])
  const gym = find('2026-12-22', 'GYM', ...rows)
  assert.deepEqual([gym.active, gym.unknown], [false, false])
})

test('a bank charge that stopped inside the bank file is stopped', () => {
  const x = find('2026-12-22', 'שכר דירה', ...rent(), b('20/11/2026', -10, 'עמלה'))
  assert.deepEqual([x.active, x.late, x.unknown], [false, false, false])
})

test('with a bank file older than 100 days nothing is claimed about its charges', () => {
  const rows = [...rent(), b('20/10/2026', -10, 'עמלה')]
  assert.equal(find('2027-01-28', 'שכר דירה', ...rows).active, true) // 100 days
  const x = find('2027-01-29', 'שכר דירה', ...rows)
  assert.deepEqual([x.active, x.late, x.unknown], [false, false, true])
  assert.deepEqual(expected('2027-01-29', ...rows), [])
  // it had already stopped in the data we do have: still "stopped"
  const old = find('2027-03-20', 'שכר דירה', ...rent(), b('20/11/2026', -10, 'עמלה'))
  assert.deepEqual([old.active, old.unknown], [false, false])
})

test('a bank charge is expected later this month, and late only when the bank file passed its date', () => {
  const water = [b('25/09/2026', -80, 'מים'), b('25/10/2026', -80, 'מים')]
  assert.deepEqual(expected('2026-12-22', ...water, r('21/12/2026', -9, 'קפה')), [['מים', '2026-12-25', false]])
  // its date passed and the file doesn't reach it: probably charged already, so neither late nor still to come
  assert.deepEqual(expected('2026-12-27', ...water, r('26/12/2026', -9, 'קפה')), [])
  assert.deepEqual(expected('2026-11-28', ...water, b('25/11/2026', -9, 'עמלה')), [])
  // the file passed its date without it
  assert.deepEqual(expected('2026-11-28', ...water, b('27/11/2026', -9, 'עמלה')), [['מים', '2026-11-25', true]])
})

test('a bill that moved from the bank to a card is judged by the card', () => {
  const x = find('2026-12-22', 'חשמל', b('05/08/2026', -200, 'חשמל'), b('05/09/2026', -200, 'חשמל'), r('05/10/2026', -200, 'חשמל'), b('06/10/2026', -9, 'עמלה'))
  assert.deepEqual([x.active, x.unknown], [false, false])
})

test('a bank charge missing from a file that passed its date is late for 10 days, then waits for the next file', () => {
  const rows = [...rent(), b('05/11/2026', -10, 'עמלה')] // was due on 01/11
  const at = (today: string) => { const x = find(today, 'שכר דירה', ...rows); return [x.active, x.late, x.unknown] }
  assert.deepEqual(at('2026-11-11'), [true, true, false])
  assert.deepEqual(at('2026-11-12'), [true, false, false])
  assert.deepEqual(at('2027-03-20'), [false, false, true])
})

test('a bank charge that is days late when the file ends is not called stopped', () => {
  const rows = [...['10/09/2026', '10/10/2026', '10/11/2026'].map((d) => b(d, -3000, 'ארנונה')), b('11/12/2026', -10, 'עמלה')]
  const at = (...more: unknown[][]) => { const x = find('2026-12-22', 'ארנונה', ...rows, ...more); return [x.active, x.late, x.next] }
  assert.deepEqual(at(), [true, false, '2027-01-10'])
  // the file went on for more than 10 days without it: stopped
  assert.equal(at(b('21/12/2026', -10, 'עמלה'))[0], false)
})

test('bankAsOf: newest bank row that already happened', () => {
  const at = (...rows: unknown[][]) => bankAsOf(rowsToTxs([H, ...rows], new Map()), '2026-12-22')
  assert.equal(at(b('01/12/2026', -5, 'א'), b('30/12/2026', -5, 'א'), r('20/12/2026', -5, 'ב')), '2026-12-01')
  assert.equal(at(r('20/12/2026', -5, 'ב')), null)
})

test('a bank charge the file does not reach yet is assumed for this month only', () => {
  const rows = ['10/09/2026', '10/10/2026', '10/11/2026'].map((d) => b(d, -3000, 'ארנונה'))
  const at = (today: string, ...more: unknown[][]) => find(today, 'ארנונה', ...rows, b('18/11/2026', -10, 'עמלה'), ...more).assumed
  assert.equal(at('2026-12-22'), true)
  assert.equal(at('2026-12-09'), false) // still ahead, so it is in the expected list
  assert.equal(at('2026-12-22', b('10/12/2026', -3000, 'ארנונה')), false)
  assert.equal(at('2026-12-22', b('18/12/2026', -10, 'עמלה')), false) // the file covers the 10th and it isn't there
})
