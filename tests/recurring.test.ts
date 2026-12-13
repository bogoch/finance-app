// Synthetic data only. Never put real transactions in this repo.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { daySpread, rowsToTxs } from '../src/lib/model.ts'
import { findInstallments, findRecurring } from '../src/lib/recurring.ts'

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
  const p = findInstallments(txs)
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
  assert.deepEqual(findInstallments(txs), [])
})

test('daySpread treats the month as a circle', () => {
  assert.equal(daySpread([30, 1]), 2)
  assert.equal(daySpread([2, 3, 4]), 2)
  assert.equal(daySpread([1, 15]), 14)
})
