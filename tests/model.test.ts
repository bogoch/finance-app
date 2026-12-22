// Synthetic data only. Never put real transactions in this repo.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { explainChange, normalizeMerchant, rowsToTxs, monthToDate, findAlerts, displayName, cumulative, forecast, monthlyFlow, insights, lastMonthSummary, byCategory, monthlyTotals, upTo, CARD_PAYMENT, INCOME, OTHER, ruleKey, parseRuleKey, quietAccounts, quietLines, companyOf, bankFreshness, type Tx, categoryLines } from '../src/lib/model.ts'
import { parseBankSheet, toSheetRows } from '../src/lib/bank.ts'

import { expectedCharges, findRecurring } from '../src/lib/recurring.ts'

const H = ['date', 'amount', 'description', 'memo', 'category', 'account', 'hash', 'comment', 'scraped at', 'scraped by', 'identifier', 'chargedCurrency']
const row = (date: string, amount: number, desc: string, cat = '', hash = `${date}${desc}${amount}`) => [date, amount, desc, '', cat, '1111', hash, '', '2026-01-01', 'moneyman', '', 'ILS']
const rowM = (date: string, amount: number, desc: string, memo: string, hash: string) => [date, amount, desc, memo, '', '1111', hash, '', '2026-01-01', 'moneyman', '', 'ILS']

test('normalizeMerchant strips reference codes', () => {
  assert.equal(normalizeMerchant('AMAZON MKTPL*123A45BC6'), 'amazon mktpl')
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
    row('01/01/2026', -74.9, 'GOOGLE ONE', '', 'g0'),
    row('01/02/2026', -74.9, 'GOOGLE ONE', '', 'g1'),
    row('02/03/2026', -89.9, 'GOOGLE ONE', '', 'g2'),
    row('05/03/2026', -40, 'קפה', '', 'c1'),
    row('05/03/2026', -40, 'קפה', '', 'c2'),
    row('06/03/2026', -700, 'אופטיקה', '', 'o1'),
  ]
  const kinds = findAlerts(rowsToTxs(rows, new Map()), '2026-03-10', 500).map((a) => a.kind).sort()
  assert.deepEqual(kinds, ['duplicate', 'large', 'price'])
})

test('price alert ignores shops with varying purchases, FX wobble, installments and short history', () => {
  const rows = [
    H,
    // vending machine: one purchase a month but different amounts
    row('19/01/2026', -5.5, 'מכונת חטיפים', '', 'v0'),
    row('20/02/2026', -7.5, 'מכונת חטיפים', '', 'v1'),
    row('06/03/2026', -12, 'מכונת חטיפים', '', 'v2'),
    // foreign subscription, small currency changes
    row('14/01/2026', -62.68, 'CLAUDE SUB', '', 'a0'),
    row('14/02/2026', -63.4, 'CLAUDE SUB', '', 'a1'),
    row('14/03/2026', -64.62, 'CLAUDE SUB', '', 'a2'),
    // installments
    rowM('11/01/2026', -100, 'ביטוח', 'תשלום 1  מתוך 10', 'i0'),
    rowM('11/02/2026', -100, 'ביטוח', 'תשלום 2  מתוך 10', 'i1'),
    rowM('11/03/2026', -150, 'ביטוח', 'תשלום 3  מתוך 10', 'i2'),
    // only two months: not enough to call it a subscription
    row('03/02/2026', -30, 'חדר כושר', '', 'k0'),
    row('03/03/2026', -40, 'חדר כושר', '', 'k1'),
  ]
  const alerts = findAlerts(rowsToTxs(rows, new Map()), '2026-03-15', 500).filter((a) => a.kind === 'price')
  assert.deepEqual(alerts, [])
})

test('displayName drops order codes', () => {
  assert.equal(displayName('AMAZON MKTPL*123A45BC6'), 'AMAZON MKTPL')
  assert.equal(displayName('GOOGLE A1BC234D'), 'GOOGLE')
  assert.equal(displayName('HS *kkstoreclothes'), 'kkstoreclothes')
  assert.equal(displayName('שומרה ביטוח חובה'), 'שומרה ביטוח חובה')
  assert.equal(displayName('GOOGLE GOOGLE ONE 01'), 'GOOGLE ONE')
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

test('categories with a budget are measured against it, also with no spending or only refunds', () => {
  const txs = rowsToTxs([H,
    row('01/01/2026', -500.4, 'קפה'), row('02/01/2026', -360, 'קפה'), row('02/01/2026', -90, 'שופרסל'),
    row('03/01/2026', -800.4, 'דלק'), row('03/01/2026', 50, 'מכבי'),
  ], new Map())
  assert.deepEqual(categoryLines(txs), { budgeted: [], rest: byCategory(txs) })
  const { budgeted, rest } = categoryLines(txs, { 'אוכל בחוץ': 800, 'בריאות': 100, 'ביטוחים': 300, 'רכב ותחבורה': 800 })
  assert.deepEqual(budgeted.map((c) => [c.category, Math.round(c.spent), c.over]), [['אוכל בחוץ', 860, 60], ['רכב ותחבורה', 800, 0], ['ביטוחים', 0, 0], ['בריאות', -50, 0]])
  assert.deepEqual(rest.map((c) => c.category), ['סופר ומכולת'])
})

test('keyword matching: Latin words must start a word, Hebrew matches inside', () => {
  const cat = (d: string) => rowsToTxs([H, row('01/01/2026', -10, d)], new Map())[0].category
  assert.equal(cat('העברה בBIT'), 'העברות')
  assert.equal(cat('ORBIT STORE'), 'אחר')
  assert.equal(cat('AMZNMktplace*AB1CD2345'), 'קניות אונליין')
  assert.equal(cat('סופר-פארם רמות'), 'בריאות')
  assert.equal(cat('יס פלאנט י-ם'), 'בילויים')
})

test('cumulative spend and month-end forecast', () => {
  const txs = rowsToTxs([H, row('01/02/2026', -100, 'a'), row('20/02/2026', -300, 'b'), row('02/03/2026', -50, 'c'), row('03/03/2026', 20, 'refund')], new Map())
  assert.deepEqual(cumulative(txs, '2026-03', 4), [0, 50, 30, 30])
  // 30 so far + Feb after day 4 (300)
  assert.equal(forecast(txs, '2026-03-04'), 330)
})

test('monthly flow: income from the bank, card payments not counted twice', () => {
  const bank = (date: string, amount: number, desc: string) => [date, amount, desc, '', '', 'בנק', `b${date}${amount}`, '', '2026-01-01', 'bank-upload', '', 'ILS']
  const txs = rowsToTxs([H, bank('01/03/2026', 10000, 'משכורת'), bank('10/03/2026', -2000, 'ישראכרט בע"מ - 1234'), bank('05/03/2026', -3000, 'שכר דירה'), row('03/03/2026', -2000, 'רמי לוי')], new Map())
  const [f] = monthlyFlow(txs, '2026-03', 1)
  assert.equal(f.income, 10000)
  assert.equal(f.expenses, 5000)
  assert.equal(f.net, 5000)
  assert.equal(f.hasBank, true)
})

test('duplicate alert: needs close times when known, ignores tiny amounts', () => {
  const r = (hash: string, amount: number, desc: string) => ['06/03/2026', amount, desc, '', '', '430', hash, '', '2026-03-07', 'moneyman', '', 'ILS']
  const txs = rowsToTxs([
    H,
    r('2026-03-06T08:00:00.000Z_-40_coffee', -40, 'קפה'),
    r('2026-03-06T15:00:00.000Z_-40_coffee', -40, 'קפה'),
    r('2026-03-06T10:00:00.000Z_-12_x', -12, 'קיוסק'),
    r('2026-03-06T10:01:00.000Z_-12_y', -12, 'קיוסק'),
    r('2026-03-06T12:00:00.000Z_-90_a', -90, 'חנות'),
    r('2026-03-06T12:02:00.000Z_-90_b', -90, 'חנות'),
    r('2026-03-05T22:00:00.000Z_-60_p', -60, 'חניון'),
    r('2026-03-05T22:00:00.000Z_-60_q', -60, 'חניון'),
  ], new Map())
  const dups = findAlerts(txs, '2026-03-07', 5000).filter((a) => a.kind === 'duplicate').map((a) => a.text)
  assert.equal(dups.length, 2)
  assert.ok(dups.some((t) => t.includes('חנות')))
  assert.ok(dups.some((t) => t.includes('חניון')))
})

test('large alert skips a big bill that comes every month', () => {
  const txs = rowsToTxs([H, row('05/02/2026', -3200, 'שכר דירה'), row('05/03/2026', -3200, 'שכר דירה'), row('06/03/2026', -900, 'מקרר')], new Map())
  const large = findAlerts(txs, '2026-03-10', 500).filter((a) => a.kind === 'large').map((a) => a.text)
  assert.equal(large.length, 1)
  assert.ok(large[0].includes('מקרר'))
})

test('insights: biggest, most frequent, daily average', () => {
  const txs = rowsToTxs([H, row('01/03/2026', -500, 'מקרר'), row('02/03/2026', -10, 'קפה'), row('03/03/2026', -10, 'קפה'), row('04/03/2026', -10, 'קפה')], new Map())
  const t = insights(txs, '2026-03-10').map((i) => i.text)
  assert.ok(t[0].includes('מקרר'))
  assert.ok(t[1].includes('3 פעמים'))
  assert.ok(t[t.length - 1].includes('₪53'))
})

test('last month summary only in the first week', () => {
  const txs = rowsToTxs([H, row('05/02/2026', -100, 'רמי לוי'), row('10/03/2026', -150, 'רמי לוי'), row('11/03/2026', -50, 'קפה')], new Map())
  const s = lastMonthSummary(txs, '2026-04-03')!
  assert.equal(s.month, '2026-03')
  assert.equal(s.total, 200)
  assert.equal(s.change, 1)
  assert.equal(s.top?.category, 'סופר ומכולת')
  assert.equal(lastMonthSummary(txs, '2026-04-12'), null)
})

test('last month summary does not call missing bank rows a saving', () => {
  const bank = (date: string, amount: number, desc: string) => [date, amount, desc, '', '', 'בנק', date + desc, '', '2026-04-01', 'bank-upload', '', 'ILS']
  const at = (...rows: unknown[][]) => {
    const s = lastMonthSummary(rowsToTxs([H, bank('20/02/2026', -1000, 'ארנונה'), row('10/03/2026', -150, 'רמי לוי'), bank('05/03/2026', 5000, 'משכורת'), ...rows], new Map()), '2026-04-03')!
    return [s.change === null, s.saved === null]
  }
  assert.deepEqual(at(), [true, true])
  assert.deepEqual(at(bank('20/03/2026', -1000, 'ארנונה')), [false, false])
  assert.deepEqual(at(bank('01/04/2026', -10, 'עמלה')), [false, false]) // the file covers all of March
  assert.deepEqual(at(bank('20/03/2026', -1000, 'ארנונה'), bank('28/02/2026', -10, 'עמלה')), [false, false]) // a small late fee doesn't matter
})

test('a user rule never turns a bank card bill into spending', () => {
  const bank = [ '10/03/2026', -2000, 'ישראכרט בע"מ - 1234', '', '', 'בנק', 'b1', '', '2026-03-11', 'bank-upload', '', 'ILS' ]
  const t = rowsToTxs([H, bank], new Map([[normalizeMerchant('ישראכרט בע"מ - 1234'), 'סופר ומכולת']]))[0]
  assert.equal(t.category, CARD_PAYMENT)
})

const parse = (...rows: unknown[][]) => rowsToTxs([H, ...rows], new Map())

test('rows dated after today are not spent yet', () => {
  const txs = parse(
    row('05/03/2026', -100, 'רמי לוי'), row('06/03/2026', -30, 'קפה'),
    row('25/03/2026', -2000, 'מקרר'), row('25/03/2026', -2000, 'מקרר', '', 'x2'), row('10/04/2026', -3000, 'מקרר'),
  )
  const m = monthToDate(txs, '2026-03-10')
  assert.equal(m.now, 130)
  assert.equal(m.thisMonth.length, 2)
  assert.deepEqual(findAlerts(txs, '2026-03-10', 500), [])
  const t = insights(txs, '2026-03-10').map((i) => i.text)
  assert.ok(t[0].includes('רמי לוי'))
  assert.ok(t[t.length - 1].includes('₪13 '))
  assert.equal(monthlyTotals(upTo(txs, '2026-03-10'), '2026-03', 1)[0].total, 130)
  // a row dated today does count
  assert.equal(monthToDate(txs, '2026-03-25').now, 4130)
})

test('forecast on the last day of a month is what was spent', () => {
  const txs = parse(row('10/01/2026', -100, 'a'), row('30/01/2026', -700, 'b'), row('10/02/2026', -50, 'c'))
  assert.equal(forecast(txs, '2026-02-28'), 50)
  assert.equal(forecast(txs, '2026-02-27'), 750)
  assert.equal(forecast(parse(row('31/03/2026', -900, 'b'), row('02/04/2026', -80, 'c')), '2026-04-30'), 80)
})

test('forecast adds known future charges once', () => {
  const txs = parse(
    row('25/02/2026', -200, 'ספה'), row('26/02/2026', -300, 'רמי לוי'),
    row('02/03/2026', -50, 'קפה'), row('25/03/2026', -200, 'ספה'), row('27/03/2026', -90, 'מקרר'),
    row('25/04/2026', -200, 'ספה'),
  )
  // 50 spent + 290 known + 300 from last month (the sofa payment is replaced by the known one)
  assert.equal(forecast(txs, '2026-03-10'), 640)
  // no last month: the pace so far, but never less than what is already known
  const only = parse(row('02/03/2026', -100, 'קפה'), row('25/03/2026', -1000, 'ספה'))
  assert.equal(forecast(only, '2026-03-10'), 1100)
})

test('insights: a refunded purchase is not the biggest, and the average is net', () => {
  const txs = parse(row('01/03/2026', -900, 'מקרר'), row('04/03/2026', 900, 'מקרר'), row('02/03/2026', -200, 'רמי לוי'), row('05/03/2026', 50, 'קפה'))
  const t = insights(txs, '2026-03-10').map((i) => i.text)
  assert.ok(t[0].includes('רמי לוי'))
  assert.ok(t[t.length - 1].includes('₪15 '))
  // refunded in two parts
  const parts = parse(row('01/03/2026', -900, 'מקרר'), row('04/03/2026', 400, 'מקרר'), row('05/03/2026', 500, 'מקרר'), row('02/03/2026', -200, 'רמי לוי'))
  assert.ok(insights(parts, '2026-03-10')[0].text.includes('רמי לוי'))
  // a partial refund, or a refund that came before the purchase, does not hide it
  const kept = parse(row('01/03/2026', 900, 'מקרר'), row('02/03/2026', -900, 'מקרר'), row('03/03/2026', 100, 'מקרר'), row('02/03/2026', -200, 'רמי לוי'))
  assert.ok(insights(kept, '2026-03-10')[0].text.includes('מקרר'))
  // everything refunded: nothing to say
  assert.deepEqual(insights(parse(row('01/03/2026', -900, 'מקרר'), row('04/03/2026', 900, 'מקרר')), '2026-03-10'), [])
})

test('large alert: a similar charge two days earlier does not make it regular', () => {
  const large = (...rows: unknown[][]) => findAlerts(parse(...rows), '2026-03-20', 500).filter((a) => a.kind === 'large').length
  assert.equal(large(row('04/03/2026', -900, 'מקרר'), row('06/03/2026', -900, 'מקרר')), 2)
  assert.equal(large(row('09/02/2026', -900, 'שכר דירה'), row('06/03/2026', -900, 'שכר דירה')), 0)
})

// Category rules and the direction of the money
const bank = (amount: number, desc: string) => [...row('01/03/2026', amount, desc).slice(0, 9), 'bank-upload', '', 'ILS']
const catOf = (r: unknown[], rules: [string, string][]) => rowsToTxs([H, r], new Map(rules))[0].category

test('ruleKey: money in gets its own key, money out keeps the plain merchant', () => {
  assert.equal(ruleKey({ merchant: 'חנות', amount: -10 }), 'חנות')
  assert.equal(ruleKey({ merchant: 'חנות', amount: 10 }), '+חנות')
  assert.deepEqual(parseRuleKey('+חנות'), { merchant: 'חנות', moneyIn: true })
  assert.deepEqual(parseRuleKey('חנות'), { merchant: 'חנות', moneyIn: false })
  // A description that is only digits has no merchant: no shared "+" rule for all of those.
  assert.equal(ruleKey({ merchant: '', amount: 10 }), '')
})

test('rules: categorising an outgoing transfer leaves incoming ones as income', () => {
  const rules: [string, string][] = [['העברה בביט', 'בילויים']]
  assert.equal(catOf(bank(-50, 'העברה בביט'), rules), 'בילויים')
  assert.equal(catOf(bank(200, 'העברה בביט'), rules), INCOME)
})

test('rules: a non-spending plain rule still applies to a bank credit', () => {
  assert.equal(catOf(bank(200, 'החזר כלשהו'), [['החזר כלשהו', CARD_PAYMENT]]), CARD_PAYMENT)
  assert.equal(catOf(bank(200, 'משכורת'), [['משכורת', INCOME]]), INCOME)
})

test('rules: a card refund goes back to its spending category only', () => {
  assert.equal(catOf(row('01/03/2026', 30, 'רמי לוי'), [['רמי לוי', 'בילויים']]), 'בילויים')
  assert.equal(catOf(row('01/03/2026', 30, 'רמי לוי'), [['רמי לוי', INCOME]]), 'סופר ומכולת')
  assert.equal(catOf(row('01/03/2026', 30, 'רמי לוי'), [['רמי לוי', CARD_PAYMENT]]), 'סופר ומכולת')
})

test('rules: a money-in rule wins for money in and never touches money out', () => {
  const rules: [string, string][] = [['רמי לוי', 'בילויים'], ['+רמי לוי', INCOME]]
  assert.equal(catOf(row('01/03/2026', 30, 'רמי לוי'), rules), INCOME)
  assert.equal(catOf(row('01/03/2026', -30, 'רמי לוי'), rules), 'בילויים')
  assert.equal(catOf(row('01/03/2026', -30, 'רמי לוי'), [['+רמי לוי', INCOME]]), 'סופר ומכולת')
  assert.equal(catOf(bank(200, 'העברה בביט'), [['+העברה בביט', 'העברות']]), 'העברות')
})

test('rules: a legacy "income" rule no longer hides purchases', () => {
  assert.equal(catOf(row('01/03/2026', -30, 'רמי לוי'), [['רמי לוי', INCOME]]), 'סופר ומכולת')
  assert.equal(catOf(row('01/03/2026', -30, 'חנות מוזרה'), [['חנות מוזרה', INCOME]]), OTHER)
  assert.equal(catOf(bank(-30, 'רמי לוי'), [['רמי לוי', CARD_PAYMENT]]), CARD_PAYMENT)
})

test('rules: a card bill in the bank file stays a card payment in both directions', () => {
  const rules: [string, string][] = [['ישראכרט', 'בילויים'], ['+ישראכרט', INCOME]]
  assert.equal(catOf(bank(-900, 'ישראכרט'), rules), CARD_PAYMENT)
  assert.equal(catOf(bank(40, 'ישראכרט'), rules), CARD_PAYMENT)
})

test('forecast: the next payment of a plan replaces a bigger first payment', () => {
  const txs = parse(
    rowM('20/11/2026', -500, 'ספה', 'תשלום 1 מתוך 3', 'p1'), row('25/11/2026', -600, 'רמי לוי'),
    row('05/12/2026', -400, 'רמי לוי'), rowM('20/12/2026', -300, 'ספה', 'תשלום 2 מתוך 3', 'p2'),
  )
  assert.equal(forecast(txs, '2026-12-10'), 1300)
})

test('insights: a refund bigger than the purchase, or one refund for two purchases, hides them', () => {
  const first = (...rows: unknown[][]) => insights(parse(row('02/03/2026', -200, 'רמי לוי'), ...rows), '2026-03-10')[0].text
  assert.ok(first(row('01/03/2026', -1000, 'מקרר'), row('04/03/2026', 1100, 'מקרר')).includes('רמי לוי'))
  assert.ok(first(row('01/03/2026', -1000, 'מקרר'), row('02/03/2026', -500, 'מקרר'), row('04/03/2026', 1500, 'מקרר')).includes('רמי לוי'))
})

test('large alert: a usual big basket every week or two is regular', () => {
  const txs = parse(row('28/02/2026', -540, 'רמי לוי'), row('07/03/2026', -520, 'רמי לוי'), row('19/03/2026', -515, 'רמי לוי'))
  const large = findAlerts(txs, '2026-03-20', 500).filter((a) => a.kind === 'large').map((a) => a.date)
  assert.deepEqual(large, ['2026-02-28'])
})

const why = (rows: unknown[][], today = '2026-04-20') => {
  const txs = rowsToTxs([H, ...rows], new Map())
  return explainChange(txs, today, new Set(findRecurring(txs, today).filter((r) => r.active).map((r) => r.merchant)))
}
const brief = (rows: unknown[][], today?: string) => why(rows, today).map((d) => [d.name, d.diff, d.kind])

test('explainChange: biggest drivers in the direction of the change, at most 3, none under 15%', () => {
  const rows = [
    row('02/03/2026', -500, 'מכולת'), row('03/03/2026', -300, 'קפה'), row('25/03/2026', -200, 'נעליים'),
    row('02/04/2026', -950, 'מכולת'), row('03/04/2026', -100, 'קפה'), // קפה went down: not a driver
    row('04/04/2026', -1000, 'איקאה'), row('05/04/2026', -400, 'נעליים'), row('06/04/2026', -350, 'ספרים'), row('07/04/2026', -100, 'גלידה'),
    row('28/04/2026', -9999, 'עתידי'),
  ]
  assert.deepEqual(brief(rows), [['איקאה', 1000, 'new'], ['מכולת', 450, 'more'], ['נעליים', 400, 'later']])
})

test('explainChange: small gaps, and no last month, explain nothing', () => {
  assert.deepEqual(why([row('02/03/2026', -100, 'a'), row('02/04/2026', -199, 'a')]), []) // under ₪100
  assert.deepEqual(why([row('02/03/2026', -2000, 'a'), row('02/04/2026', -2190, 'a')]), []) // under 10%
  assert.deepEqual(why([row('02/04/2026', -900, 'a')]), [])
  assert.deepEqual(why([]), [])
  assert.equal(why([row('02/03/2026', -1000, 'a'), row('02/04/2026', -1100, 'a')]).length, 1) // exactly both
})

test('explainChange nets refunds and ignores non-spending', () => {
  const rows = [
    row('02/03/2026', -1000, 'סופר'), row('02/04/2026', -400, 'סופר'),
    row('03/04/2026', -800, 'איקאה'), row('05/04/2026', 800, 'איקאה', '', 'r1'),
    row('06/04/2026', 200, 'זארה', '', 'r2'),
  ]
  assert.deepEqual(brief(rows), [['סופר', -600, 'less'], ['זארה', -200, 'refund']])
})

test('explainChange: a monthly charge that has not come yet is pending, a stopped one is gone', () => {
  const base = [row('01/04/2026', -100, 'קפה'), row('01/03/2026', -100, 'קפה')]
  const gym = [row('18/01/2026', -400, 'מכון'), row('18/02/2026', -400, 'מכון'), row('18/03/2026', -400, 'מכון')]
  assert.deepEqual(brief([...base, ...gym]), [['מכון', -400, 'pending']])
  const old = [row('02/01/2026', -400, 'מכון'), row('02/02/2026', -400, 'מכון'), row('02/03/2026', -400, 'מכון')]
  assert.deepEqual(brief([...base, ...old]), [['מכון', -400, 'gone']])
  assert.deepEqual(brief([...base, row('10/03/2026', -400, 'חד פעמי')]), [['חד פעמי', -400, 'gone']])
})

test('explainChange: installments not charged yet are pending, a finished plan is gone', () => {
  const base = [row('01/04/2026', -100, 'קפה'), row('01/03/2026', -100, 'קפה')]
  assert.equal(why([...base, rowM('15/03/2026', -400, 'ספה', 'תשלום 3 מתוך 10', 'i3')])[0].kind, 'pending')
  assert.equal(why([...base, rowM('02/03/2026', -400, 'ספה', 'תשלום 3 מתוך 10', 'i3'), rowM('25/04/2026', -400, 'ספה', 'תשלום 4 מתוך 10', 'i4')])[0].kind, 'pending')
  assert.equal(why([...base, rowM('15/03/2026', -400, 'ספה', 'תשלום 10 מתוך 10', 'i9')])[0].kind, 'gone')
})

test('explainChange: a bank charge is not a saving while the bank file does not reach that day', () => {
  const bank = (date: string, amount: number, desc: string) => { const r = row(date, amount, desc); r[9] = 'bank-upload'; return r }
  const base = [row('01/04/2026', -100, 'קפה'), row('01/03/2026', -100, 'קפה'), bank('10/03/2026', -3000, 'שכר דירה')]
  assert.deepEqual(brief(base), [['שכר דירה', -3000, 'nodata']])
  assert.equal(why([...base, bank('05/04/2026', -10, 'עמלה')])[0].kind, 'nodata')
  assert.equal(why([...base, bank('15/04/2026', -10, 'עמלה')])[0].kind, 'gone')
})

test('forecast includes the monthly charges Home still expects, once', () => {
  const bank = (date: string, amount: number, desc: string) => { const r = row(date, amount, desc); r[9] = 'bank-upload'; return r }
  const cards = [row('25/11/2026', -300, 'נעליים'), row('05/12/2026', -1000, 'איקאה')]
  const rent = (...dates: string[]) => dates.map((d) => bank(d, -3000, 'שכר דירה'))
  const total = (today: string, ...rows: unknown[][]) => {
    const txs = parse(...rows)
    return forecast(txs, today, expectedCharges(findRecurring(txs, today), today))
  }
  const old = [...rent('28/08/2026', '28/09/2026', '28/10/2026'), bank('20/11/2026', -10, 'עמלה')]
  assert.equal(total('2026-12-22', ...cards, ...old), 4300)
  // last month's rent is known, so it is already in the forecast
  assert.equal(total('2026-12-22', ...cards, ...rent('28/09/2026', '28/10/2026', '28/11/2026'), bank('30/11/2026', -10, 'עמלה')), 4310)
  // last month's rent came on an earlier day, and Home still waits for this month's
  assert.equal(total('2026-12-22', ...cards, ...rent('24/09/2026', '24/10/2026', '21/11/2026'), bank('30/11/2026', -10, 'עמלה')), 4310)
  // the last day of a short month, and a charge a few days late
  assert.equal(total('2026-11-30', row('05/11/2026', -1000, 'איקאה'), ...['31/08/2026', '30/09/2026', '31/10/2026'].map((d) => row(d, -3000, 'גן'))), 4000)
  assert.equal(total('2026-12-12', ...cards.slice(1), ...['10/09/2026', '10/10/2026', '10/11/2026'].map((d) => row(d, -3000, 'גן'))), 4000)
  // already listed for later this month
  assert.equal(total('2026-12-22', ...cards, ...old, row('28/12/2026', -3000, 'שכר דירה')), 4300)
  // due on the last day of the month
  assert.equal(total('2026-12-31', ...cards, ...rent('31/08/2026', '30/09/2026', '31/10/2026'), bank('20/11/2026', -10, 'עמלה')), 4000)
  // no rows at all last month
  assert.equal(total('2026-12-22', cards[1], ...rent('28/08/2026', '28/09/2026', '28/10/2026')), 4000)
})

test('explainChange: a monthly bank charge follows the bank file, not today', () => {
  const bank = (date: string, amount: number, desc: string) => { const r = row(date, amount, desc); r[9] = 'bank-upload'; return r }
  const base = [row('01/04/2026', -100, 'קפה'), row('01/03/2026', -100, 'קפה'), ...['01', '02', '03'].map((m) => bank(`10/${m}/2026`, -3000, 'שכר דירה'))]
  // the file ends before the 10th: no claim, however late in the month it is
  assert.deepEqual(brief([...base, bank('31/03/2026', -10, 'עמלה')], '2026-04-29'), [['שכר דירה', -3000, 'nodata']])
  // the file ends a few days after the 10th: it may still come. 10 days after it, the charge stopped
  assert.equal(why([...base, bank('15/04/2026', -10, 'עמלה')], '2026-04-20')[0].kind, 'pending')
  assert.equal(why([...base, bank('15/04/2026', -10, 'עמלה')], '2026-04-29')[0].kind, 'pending')
  assert.equal(why([...base, bank('28/04/2026', -10, 'עמלה')], '2026-04-29')[0].kind, 'gone')
})

test('explainChange: a bank charge is not called new when last month has no bank file', () => {
  const bank = (date: string, amount: number, desc: string) => { const r = row(date, amount, desc); r[9] = 'bank-upload'; return r }
  const base = [row('01/04/2026', -100, 'קפה'), row('01/03/2026', -100, 'קפה'), bank('10/04/2026', -3000, 'שכר דירה')]
  assert.deepEqual(brief(base), [['שכר דירה', 3000, 'nodata']])
  assert.equal(why([...base, bank('25/03/2026', -10, 'עמלה')])[0].kind, 'new')
  assert.equal(why([...base, row('11/04/2026', -9000, 'איקאה')])[0].kind, 'new') // cards are not affected
})

// quietAccounts: a card that stopped sending rows while the scraper keeps running.
const day = (n: number) => new Date(Date.parse('2026-06-30') - n * 86400000).toISOString().slice(0, 10)
const RAN = '2026-06-30T06:00:00.000Z'
const card = (ago: number[], acc = '1111', memo = '', company = '') =>
  rowsToTxs([H, ...ago.map((n, i) => [day(n), -10, 'חנות', memo, '', acc, `${acc}-${n}-${i}-${memo}${company && `_${company}_${i}`}`, '', '', 'moneyman', '', 'ILS'])], new Map())
const every = (step: number, from: number, count = 10) => Array.from({ length: count }, (_, i) => from + i * step)
const quiet = (txs: ReturnType<typeof card>, lastRun: string | null = RAN) =>
  quietAccounts(txs, '2026-06-30', lastRun).map(({ account, days }) => ({ account, days }))

test('quietAccounts: a weekly card is quiet only after about three of its usual gaps', () => {
  assert.deepEqual(quiet(card(every(7, 21))), [])
  assert.deepEqual(quiet(card(every(7, 22))), [{ account: '1111', days: 22 }])
})

test('quietAccounts: a daily card waits at least 10 days', () => {
  assert.deepEqual(quiet(card(every(1, 10, 40))), [])
  assert.deepEqual(quiet(card(every(1, 11, 40))), [{ account: '1111', days: 11 }])
})

test('quietAccounts: a rarely used card gets a long leash', () => {
  assert.deepEqual(quiet(card(every(30, 80, 8))), [])
  assert.deepEqual(quiet(card(every(30, 100, 8))), [{ account: '1111', days: 100 }])
})

test('quietAccounts: a new card or too little history is never flagged', () => {
  assert.deepEqual(quiet(card(every(7, 40, 7))), []) // 7 transactions
  assert.deepEqual(quiet(card(every(1, 40, 20))), []) // 19 days of history
})

test('quietAccounts: a card dead for more than 120 days is presumed closed', () => {
  assert.deepEqual(quiet(card(every(7, 120))), [{ account: '1111', days: 120 }])
  assert.deepEqual(quiet(card(every(7, 121))), [])
})

test('quietAccounts: says nothing when the scraper itself is stale or unknown', () => {
  const txs = card(every(7, 40))
  assert.equal(quiet(txs, '2026-06-29T18:00:00.000Z').length, 1)
  assert.equal(quiet(txs, '2026-06-29').length, 1)
  assert.deepEqual(quiet(txs, '2026-06-27T06:00:00.000Z'), [])
  assert.deepEqual(quiet(txs, null), [])
})

test('quietAccounts: future rows and listed installments do not count as activity; bank is ignored', () => {
  const txs = [...card(every(7, 40)), ...card([-5]), ...card([3], '1111', 'תשלום 2 מתוך 6')]
  assert.deepEqual(quiet(txs), [{ account: '1111', days: 40 }])
  // the first payment is a real purchase
  assert.deepEqual(quiet([...card(every(7, 40)), ...card([3], '1111', 'תשלום 1 מתוך 6')]), [])
  const bank = card(every(7, 40), 'בנק').map((t) => ({ ...t, source: 'bank' as const }))
  assert.deepEqual(quiet(bank), [])
})

test('companyOf: reads the company from the end of the hash', () => {
  assert.equal(companyOf(card([1], '1111', '', 'visaCal')[0]), 'visaCal')
  assert.equal(companyOf(card([1])[0]), '')
})

test('quietAccounts: newer activity on another card of the same company clears a quiet card', () => {
  const old = card(every(7, 40), '1111', '', 'visaCal')
  assert.deepEqual(quiet([...old, ...card([2], '2222', '', 'visaCal')]), [])
  const flagged = [{ account: '1111', days: 40 }]
  assert.deepEqual(quiet([...old, ...card([2], '2222', '', 'isracard')]), flagged)
  assert.deepEqual(quiet([...old, ...card([60], '2222', '', 'visaCal')]), flagged) // older activity proves nothing
  assert.deepEqual(quiet([...card(every(7, 40)), ...card([2], '2222')]), flagged) // unknown company
})

test('quietLines: a company whose cards are all quiet gets one line, others one per card', () => {
  const txs = [
    ...card(every(7, 40), '1111', '', 'visaCal'), ...card(every(7, 25), '2222', '', 'visaCal'),
    ...card(every(7, 30), '3333', '', 'isracard'), ...card(every(7, 35), '4444'), ...card(every(7, 36), '5555'),
  ]
  assert.deepEqual(quietLines(quietAccounts(txs, '2026-06-30', RAN)), [
    { name: 'כאל', whole: true, days: 25 },
    { name: '3333', whole: false, days: 30 },
    { name: '4444', whole: false, days: 35 },
    { name: '5555', whole: false, days: 36 },
  ])
})

test('bankFreshness: newest bank date, count, and stale only past 35 days', () => {
  const tx = (date: string, source: 'bank' | 'card' = 'bank') => ({ date, source }) as Tx
  assert.equal(bankFreshness([], '2026-12-22'), null)
  assert.equal(bankFreshness([tx('2026-12-20', 'card')], '2026-12-22'), null)
  assert.deepEqual(bankFreshness([tx('2026-10-01'), tx('2026-11-17'), tx('2026-12-21', 'card')], '2026-12-22'), { last: '2026-11-17', count: 2, stale: false })
  assert.equal(bankFreshness([tx('2026-11-16')], '2026-12-22')!.stale, true)
  // A future-dated row does not make the file look fresh.
  assert.deepEqual(bankFreshness([tx('2026-11-01'), tx('2027-01-01')], '2026-12-22'), { last: '2026-11-01', count: 1, stale: true })
})

test('alerts point at the transaction they are about', () => {
  const rows = [
    H,
    row('01/01/2026', -74.9, 'GOOGLE ONE', '', 'g0'),
    row('01/02/2026', -74.9, 'GOOGLE ONE', '', 'g1'),
    row('02/03/2026', -89.9, 'GOOGLE ONE', '', 'g2'),
    row('05/03/2026', -40, 'קפה', '', 'c1'),
    row('05/03/2026', -40, 'קפה', '', 'c2'),
    row('06/03/2026', -700, 'אופטיקה', '', 'o1'),
  ]
  const txs = rowsToTxs(rows, new Map())
  const alerts = findAlerts(txs, '2026-03-10', 500)
  const by = Object.fromEntries(alerts.map((a) => [a.kind, a]))
  for (const a of alerts) assert.ok(txs.some((t) => t.id === a.txId), a.id)
  assert.equal(by.price.txId, 'g2')
  assert.match(by.price.text, /74\.9.*89\.9.*GOOGLE/) // prices first: a long name is what gets cut
  assert.equal(by.large.txId, 'o1')
  assert.equal(by.duplicate.txId, txs.find((t) => t.description === 'קפה')!.id)
})

test('built-in merchant names: common chains, and names that contain a word of another category', () => {
  const cat = (desc: string) => rowsToTxs([H, row('01/12/2026', -50, desc)], new Map())[0].category
  assert.equal(cat('AM:PM תל אביב'), 'סופר ומכולת')
  assert.equal(cat('ארומה אספרסו בר'), 'אוכל בחוץ')
  assert.equal(cat('רמי לוי שיווק השקמה'), 'סופר ומכולת')
  assert.equal(cat('רמי לוי תקשורת'), 'מנויים')
  assert.equal(cat('סופרגז חברה להפצת גז'), 'דיור וחשבונות')
  assert.equal(cat('סופר-פארם סניף 12'), 'בריאות')
  assert.equal(cat('UBER EATS'), 'אוכל בחוץ')
  assert.equal(cat('UBER *EATS'), 'אוכל בחוץ')
  assert.equal(cat('YANGO DELI'), 'סופר ומכולת')
  assert.equal(cat('פיצוחניה'), OTHER)
  assert.equal(cat('AMPM דיזנגוף'), 'סופר ומכולת')
  assert.equal(cat('UBER TRIP'), 'רכב ותחבורה')
})
