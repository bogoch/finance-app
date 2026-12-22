// Synthetic data only. Never put real transactions in this repo.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rowsToTxs } from '../src/lib/model.ts'
import { expectedCharges, findRecurring } from '../src/lib/recurring.ts'
import { forward, forwardMonths, leftOut, median, roundEst, yearlySaving, type Forward } from '../src/lib/forward.ts'

const H = ['date', 'amount', 'description', 'memo', 'category', 'account', 'hash', 'comment', 'scraped at', 'scraped by', 'identifier', 'chargedCurrency']
let n = 0
const r = (date: string, amount: number, desc: string, memo = '', by = 'moneyman') => [date, amount, desc, memo, '', by === 'moneyman' ? '1111' : 'בנק', `h${n++}`, '', '', by, '', 'ILS']
const b = (date: string, amount: number, desc: string) => r(date, amount, desc, '', 'bank-upload')
const TODAY = '2026-12-22'
const M = ['09', '10', '11', '12']

// Sep-Dec: a subscription (50), rent from the bank (4000), salary, card bill, two different shops a month.
const base = (bankMonths = M) => [
  ...M.flatMap((m) => [r(`02/${m}/2026`, -50, 'NETFLIX'), r(`03/${m}/2026`, -600, 'רמי לוי'), r(`19/${m}/2026`, -400, 'רמי לוי')]),
  ...bankMonths.flatMap((m) => [b(`01/${m}/2026`, 10000, 'משכורת'), b(`10/${m}/2026`, -4000, 'שכר דירה'), b(`20/${m}/2026`, -1050, 'כאל חיוב')]),
]
const make = (rows: unknown[][], today = TODAY, budget: number | null = null) => {
  const f = forward(rowsToTxs([H, ...rows], new Map()), today, budget)
  assert.ok(!('short' in f), 'expected enough history')
  return f as Forward
}

test('helpers: median and rounding', () => {
  assert.equal(median([1, 9]), 5)
  assert.equal(median([9, 1, 3]), 3)
  assert.equal(roundEst(658.8), 660)
  assert.equal(roundEst(14853), 14850)
  assert.equal(Object.is(roundEst(-3), 0), true)
})

test('free = income - fixed - installments - flexible, six months from the current one', () => {
  const f = make(base())
  assert.equal(f.basis, 'income')
  assert.equal(f.income, 10000)
  assert.equal(f.flexible, 1000)
  const ms = forwardMonths(f)
  assert.deepEqual(ms.map((m) => m.month), ['2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05'])
  for (const m of ms) assert.deepEqual([m.fixed, m.installments, m.flexible, m.free], [4050, 0, 1000, 4950])
})

test('this month: a charge that came and one still expected each count once', () => {
  // On 5/12 Netflix was charged, the rent was not yet.
  const f = make(base(), '2026-12-05')
  assert.deepEqual(f.now.charged, ['netflix'])
  assert.equal(forwardMonths(f)[0].fixed, 4050)
})

test('this month: flexible is what was already spent when it is more than usual', () => {
  const f = make([...base(), r('15/12/2026', -2500, 'איקאה')])
  const [now, next] = forwardMonths(f)
  assert.equal(now.flexible, 3500)
  assert.equal(next.flexible, 1000)
})

test('rent stays committed between two bank uploads', () => {
  const f = make(base(['09', '10', '11']), '2026-12-29')
  assert.ok(f.items.some((x) => x.name === 'שכר דירה' && x.amount === 4000))
  assert.deepEqual(f.incomeMonths, ['2026-11', '2026-10', '2026-09'])
  assert.equal(forwardMonths(f)[0].fixed, 4050)
})

test('a month without its bank file is not a basis for income or spending', () => {
  const f = make(base(['09', '10']))
  assert.deepEqual(f.incomeMonths, ['2026-10', '2026-09'])
  assert.deepEqual(f.flexibleMonths, f.incomeMonths)
  // The file for November stopped on the 10th: the month is not covered yet.
  const partial = make([...base(['09', '10']), b('01/11/2026', 300, 'העברה'), b('10/11/2026', -4000, 'שכר דירה')])
  assert.deepEqual(partial.incomeMonths, ['2026-10', '2026-09'])
})

test('installments end in their last month and free up the month after', () => {
  const f = make([
    ...base(),
    r('06/11/2026', -420, 'ספה', 'תשלום 1 מתוך 4'), r('06/12/2026', -420, 'ספה', 'תשלום 2 מתוך 4'),
    r('08/11/2026', -100, 'תנור', 'תשלום 2 מתוך 3'), r('08/12/2026', -100, 'תנור', 'תשלום 3 מתוך 3'),
    r('28/11/2026', -70, 'מזגן', 'תשלום 1 מתוך 12'),
  ])
  // December: sofa and oven were paid, the AC payment of the 28th is still to come.
  assert.deepEqual(forwardMonths(f).map((m) => m.installments), [590, 490, 490, 70, 70, 70])
  assert.deepEqual(f.frees, [
    { month: '2027-01', amount: 100, names: ['תנור'] },
    { month: '2027-03', amount: 420, names: ['ספה'] },
  ])
  assert.equal(f.flexible, 1000) // payments are never flexible spending
})

test('payments already listed for later dates are not counted twice', () => {
  const f = make([
    ...base(),
    r('28/11/2026', -70, 'מזגן', 'תשלום 1 מתוך 3'), r('28/12/2026', -70, 'מזגן', 'תשלום 2 מתוך 3'), r('28/01/2027', -70, 'מזגן', 'תשלום 3 מתוך 3'),
  ])
  assert.deepEqual(forwardMonths(f).map((m) => m.installments), [70, 70, 0, 0, 0, 0])
})

test('a stopped subscription is neither committed nor flexible', () => {
  const f = make([...base(), r('05/09/2026', -200, 'חדר כושר'), r('05/10/2026', -200, 'חדר כושר')])
  assert.ok(!f.items.some((x) => x.name === 'חדר כושר'))
  assert.equal(f.flexible, 1000)
})

test('switching off a subscription changes the next months only, and nothing else', () => {
  const f = make(base())
  const off = new Set(['netflix'])
  assert.deepEqual(forwardMonths(f, off).map((m) => m.fixed), [4050, 4000, 4000, 4000, 4000, 4000])
  assert.equal(yearlySaving(f.items, off), 600)
  assert.equal(forwardMonths(f)[1].fixed, 4050)
})

test('without bank income: the budget, labelled as one; without both: committed only', () => {
  const withBudget = make(base([]), TODAY, 3000)
  assert.equal(withBudget.basis, 'budget')
  assert.equal(forwardMonths(withBudget)[1].free, 1950)
  const none = make(base([]))
  assert.equal(none.basis, null)
  assert.equal(forwardMonths(none)[1].free, null)
  assert.equal(forwardMonths(none)[1].fixed, 50)
})

test('not enough money is a negative number, not zero', () => {
  assert.equal(forwardMonths(make(base([]), TODAY, 500))[1].free, -550)
})

test('fewer than two full months: no forecast', () => {
  assert.deepEqual(forward([], TODAY, 5000), { short: 0 })
  // History that starts on 12/10 makes November the only full month.
  const rows = [r('12/10/2026', -50, 'א'), r('05/11/2026', -50, 'א'), r('05/12/2026', -50, 'א')]
  assert.deepEqual(forward(rowsToTxs([H, ...rows], new Map()), TODAY, 5000), { short: 1 })
})

test('an extra charge of a bill in an old month does not make it flexible spending too', () => {
  const f = make([...base(), b('30/10/2026', -4000, 'שכר דירה')])
  assert.equal(f.items.find((x) => x.name === 'שכר דירה')?.months, 2) // the run restarts after October
  assert.equal(f.flexible, 1000)
  assert.equal(forwardMonths(f)[1].free, 4950)
})

test('a very different purchase from a merchant with a fixed charge stays flexible', () => {
  const f = make([...base(), r('20/09/2026', -500, 'NETFLIX'), r('20/10/2026', -500, 'NETFLIX')])
  assert.equal(f.flexible, 1500)
})

// Bank rows of Sep-Dec without the salaries, from the given month on.
const bankOnly = (months: string[]) => base(months).filter((x) => x[2] !== 'משכורת')

test('income: a salary that moved to the end of the previous month is not doubled (two months)', () => {
  const f = make([...bankOnly(['10', '11', '12']), b('01/10/2026', 10000, 'משכורת'), b('30/10/2026', 10000, 'משכורת'), b('01/12/2026', 10000, 'משכורת')])
  assert.deepEqual(f.incomeMonths, ['2026-11', '2026-10'])
  assert.equal(f.income, 10000)
})

test('income: a salary that moved to the end of the previous month is not doubled (three months)', () => {
  const f = make([...bankOnly(M), ...['01/09/2026', '30/09/2026', '01/11/2026', '01/12/2026'].map((d) => b(d, 10000, 'משכורת'))])
  assert.deepEqual(f.incomeMonths, ['2026-11', '2026-10', '2026-09'])
  assert.equal(f.income, 10000)
})

test('income: a bonus in one of two months does not raise the typical income', () => {
  assert.equal(make([...base(['10', '11', '12']), b('15/11/2026', 20000, 'בונוס')]).income, 10000)
})

test('income: bank months without any income fall back to the budget, or to nothing', () => {
  assert.equal(make(bankOnly(M), TODAY, 3000).basis, 'budget')
  assert.equal(make(bankOnly(M)).basis, null)
  // A file exists, so the screen must not say there is none.
  assert.equal(make(bankOnly(M), TODAY, 3000).bank, 'no-income')
  assert.equal(make(base([]), TODAY, 3000).bank, 'none')
  assert.equal(make(base()).bank, 'ok')
  assert.deepEqual(leftOut(make(base([]))), { name: null, more: 0 })
  assert.equal(leftOut(make(base())), null)
})

test('a bigger first payment still due this month uses its own amount', () => {
  const f = make([...base(), r('28/12/2026', -300, 'מקרר', 'תשלום 1 מתוך 3'), r('28/01/2027', -100, 'מקרר', 'תשלום 2 מתוך 3')])
  assert.deepEqual(forwardMonths(f).map((m) => m.installments), [300, 100, 100, 0, 0, 0])
})

test('the recurring screen and the forward view agree about a rent from an old bank file', () => {
  const cards = (m: string) => [r(`02/${m}`, -50, 'NETFLIX'), r(`03/${m}`, -600, 'רמי לוי'), r(`19/${m}`, -400, 'רמי לוי')]
  const rows = [...base(['09', '10', '11']), ...['01/2027', '02/2027', '03/2027'].flatMap(cards)]
  const txs = rowsToTxs([H, ...rows], new Map())
  const names = (xs: { name: string }[]) => xs.map((x) => x.name).sort()
  for (const today of ['2026-12-05', '2026-12-22', '2027-01-25', '2027-02-20', '2027-03-20']) {
    const now = findRecurring(txs, today)
    const ahead = make(rows, today)
    assert.deepEqual(names(ahead.items), names(now.filter((x) => x.active)), today)
    assert.deepEqual(names(ahead.unknown), names(now.filter((x) => x.unknown)), today)
    const [first, next] = forwardMonths(ahead)
    // Everything still expected this month is inside this month's committed money.
    const expected = expectedCharges(now, today).filter((x) => !ahead.now.charged.includes(x.merchant))
    assert.ok(first.fixed >= ahead.now.fixed + expected.reduce((s, x) => s + x.amount, 0), today)
    assert.equal(next.fixed, now.filter((x) => x.active).reduce((s, x) => s + x.amount, 0), today)
  }
  // The file ends on 20/11. Within 100 days the rent goes on; later neither it nor the salary is claimed.
  const fresh = make(rows, '2027-02-20')
  assert.deepEqual([fresh.basis, forwardMonths(fresh)[0].fixed], ['income', 4050])
  const old = make(rows, '2027-03-20')
  assert.deepEqual([old.basis, old.bank, names(old.unknown), forwardMonths(old)[1].fixed], [null, 'stale', ['שכר דירה'], 50])
  assert.deepEqual(leftOut(old), { name: 'שכר דירה', more: 0 })
  const two = make([...rows, ...['09', '10', '11'].map((m) => b(`15/${m}/2026`, -200, 'חברת החשמל'))], '2027-03-20')
  assert.deepEqual(leftOut(two), { name: 'שכר דירה', more: 1 })
})
