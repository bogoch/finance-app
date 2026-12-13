// Synthetic data only. Never put real transactions in this repo.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeMerchant, rowsToTxs, monthToDate, findAlerts, byCategory, CARD_PAYMENT, INCOME } from '../src/lib/model.ts'
import { parseBankSheet, toSheetRows } from '../src/lib/bank.ts'

const H = ['date', 'amount', 'description', 'memo', 'category', 'account', 'hash', 'comment', 'scraped at', 'scraped by', 'identifier', 'chargedCurrency']
const row = (date: string, amount: number, desc: string, cat = '', hash = `${date}${desc}${amount}`) => [date, amount, desc, '', cat, '1111', hash, '', '2026-01-01', 'moneyman', '', 'ILS']

test('normalizeMerchant strips reference codes', () => {
  assert.equal(normalizeMerchant('AMAZON MKTPL*510Y64RB2'), 'amazon mktpl')
  assert.equal(normalizeMerchant('AMAZON MKTPL 5X7I048'), 'amazon mktpl')
  assert.equal(normalizeMerchant('  רמי לוי  - גוש עציון '), 'רמי לוי - גוש עציון')
})

test('categorize: own rule beats keyword beats card hint', () => {
  const rows = [H, row('01/03/2026', -10, 'רמי לוי סניף'), row('02/03/2026', -20, 'מקום כלשהו', 'מסעדות'), row('03/03/2026', -30, 'חנות מוזרה')]
  const txs = rowsToTxs(rows, new Map([['חנות מוזרה', 'בילויים']]))
  const by = Object.fromEntries(txs.map((t) => [t.description, t.category]))
  assert.equal(by['רמי לוי סניף'], 'סופר ומכולת')
  assert.equal(by['מקום כלשהו'], 'אוכל בחוץ')
  assert.equal(by['חנות מוזרה'], 'בילויים')
})

test('monthToDate compares to the same day last month and counts refunds', () => {
  const rows = [H, row('05/03/2026', -100, 'a'), row('20/03/2026', -999, 'late'), row('03/04/2026', -80, 'b'), row('04/04/2026', 30, 'refund')]
  const m = monthToDate(rowsToTxs(rows, new Map()), '2026-04-10')
  assert.equal(m.now, 50)
  assert.equal(m.before, 100)
  assert.equal(m.change, -0.5)
})

test('alerts: duplicate, large and price increase', () => {
  const rows = [
    H,
    row('01/02/2026', -74.9, 'GOOGLE ONE', '', 'g1'),
    row('01/03/2026', -89.9, 'GOOGLE ONE', '', 'g2'),
    row('05/03/2026', -40, 'קפה', '', 'c1'),
    row('05/03/2026', -40, 'קפה', '', 'c2'),
    row('06/03/2026', -700, 'אופטיקה', '', 'o1'),
  ]
  const kinds = findAlerts(rowsToTxs(rows, new Map()), '2026-03-10', 500).map((a) => a.kind).sort()
  assert.deepEqual(kinds, ['duplicate', 'large', 'price'])
})

test('bank sheet: header detection, card payments and income excluded from spending', () => {
  const sheet = [
    [null],
    ['תנועות בחשבון'],
    [null, 'יתרה', 'תאריך ערך', 'זכות', 'חובה', 'תיאור', 'אסמכתא', 'סוג פעולה', 'תאריך'],
    [null, 1000, new Date('2026-03-02T00:00:00Z'), null, 250, 'ישראכרט בע"מ - 1234', '111', '1', new Date('2026-03-02T00:00:00Z')],
    [null, 1250, new Date('2026-03-01T00:00:00Z'), 500, null, 'ביטוח לאומי', '222', '1', new Date('2026-03-01T00:00:00Z')],
    [null, 1200, new Date('2026-03-03T00:00:00Z'), null, 50, 'עמלת פעולה', '333', '1', new Date('2026-03-03T00:00:00Z')],
  ]
  const parsed = parseBankSheet(sheet as unknown[][])
  assert.equal(parsed.length, 3)
  assert.deepEqual(parsed.map((p) => p.amount), [-250, 500, -50])
  const rows = [H, ...toSheetRows(parsed, '2026-03-04')]
  const txs = rowsToTxs(rows, new Map())
  const cat = Object.fromEntries(txs.map((t) => [t.description, t.category]))
  assert.equal(cat['ישראכרט בע"מ - 1234'], CARD_PAYMENT)
  assert.equal(cat['ביטוח לאומי'], INCOME)
  assert.deepEqual(byCategory(txs).map((c) => c.total), [50])
})
