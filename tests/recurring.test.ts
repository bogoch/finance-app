// Synthetic data only. Never put real transactions in this repo.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rowsToTxs } from '../src/lib/model.ts'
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
