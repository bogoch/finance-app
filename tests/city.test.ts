// Synthetic data only. Never put real transactions in this repo.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rowsToTxs } from '../src/lib/model.ts'
import { MAX_BUILDINGS, MAX_DISTRICTS, MAX_TREES, SMALL, at, buildCity, dateAt, layout, perMonth, quietDays, treesOn, YARD, type City } from '../src/lib/city.ts'
import { KINDS, kindOf, type Kind } from '../src/lib/kinds.ts'
import { kit } from '../src/city/kits.ts'

const H = ['date', 'amount', 'description', 'memo', 'category', 'account', 'hash', 'comment', 'scraped at', 'scraped by', 'identifier', 'chargedCurrency']
let n = 0
const r = (date: string, amount: number, desc: string, by = 'moneyman') => [date, amount, desc, '', '', by === 'moneyman' ? '1111' : 'בנק', `h${n++}`, '', '', by, '', 'ILS']
const b = (date: string, amount: number, desc: string) => r(date, amount, desc, 'bank-upload')
const TODAY = '2026-12-22'
const city = (rows: unknown[][], rules: [string, string][] = [], today = TODAY) => buildCity(rowsToTxs([H, ...rows], new Map(rules)), today)
const find = (c: City, name: string) => c.buildings.find((x) => x.name === name)!
const last = (c: City) => c.days - 1

test('no spending, no city', () => {
  assert.equal(city([]), null)
  assert.equal(city([b('01/12/2026', 9000, 'משכורת')]), null)
  assert.equal(city([r('01/12/2026', 50, 'רמי לוי')]), null) // only a refund
  assert.equal(city([r('25/12/2026', -50, 'רמי לוי')]), null) // only in the future
})

test('the last day of the city equals the spending of the period, and refunds reduce it', () => {
  const c = city([r('03/10/2026', -100, 'רמי לוי'), r('05/11/2026', -300, 'רמי לוי'), r('06/11/2026', 50, 'רמי לוי'), r('20/12/2026', -40, 'ארומה'), r('28/12/2026', -999, 'ארומה')])!
  assert.equal(c.start, '2026-10-01')
  assert.equal(dateAt(c.start, last(c)), TODAY)
  assert.equal(c.spent[last(c)], 390)
  const shop = find(c, 'רמי לוי')
  assert.deepEqual(at(shop, last(c)), { total: 350, count: 3, last: 36 })
  assert.equal(shop.peak, 400)
  assert.deepEqual(at(shop, 1), { total: 0, count: 0, last: -1 })
  assert.deepEqual(perMonth(c, shop, last(c)).map((m) => m.total), [100, 250, 0])
})

test('goes back 12 months at most', () => {
  const c = city([r('15/12/2025', -100, 'רמי לוי'), r('02/01/2026', -70, 'רמי לוי')])!
  assert.equal(c.start, '2026-01-01')
  assert.equal(c.spent[last(c)], 70)
  assert.equal(perMonth(c, c.buildings[0], last(c)).length, 12)
})

test('card bills and income are not buildings', () => {
  const c = city([r('02/12/2026', -80, 'רמי לוי'), b('10/12/2026', -5000, 'כאל חיוב'), b('01/12/2026', 9000, 'משכורת')])!
  assert.deepEqual(c.buildings.map((x) => x.name), ['רמי לוי'])
})

test('small categories and small merchants are merged, and no money is lost', () => {
  const cats = Array.from({ length: 11 }, (_, i) => `ק${i}`)
  const rows = cats.map((_, i) => r('05/12/2026', -(100 + i), `עסק${'אבגדהוזחטיכ'[i]}`))
  const many = Array.from({ length: 30 }, (_, i) => r('06/12/2026', -(10 + i), `חנות ${'אבגדהוזחטיכלמנסעפצקרשת'[i % 22]}${i > 21 ? 'ב' : ''}`))
  const c = city([...rows, ...many], [...cats.map((k, i): [string, string] => [`עסק${'אבגדהוזחטיכ'[i]}`, k])])!
  assert.equal(c.districts.length, MAX_DISTRICTS)
  assert.equal(c.districts.at(-1)!.name, SMALL)
  for (let d = 0; d < c.districts.length; d++) assert.ok(c.buildings.filter((x) => x.district === d).length <= MAX_BUILDINGS)
  const sum = c.buildings.reduce((s, x) => s + at(x, last(c)).total, 0)
  assert.equal(sum, c.spent[last(c)])
  assert.equal(c.buildings.filter((x) => x.merchant === null).length, 1)
})

test('the park needs income, counts only full months, and stops at the end of the bank file', () => {
  const cards = ['09', '10', '11', '12'].map((m) => r(`05/${m}/2026`, -1000, 'רמי לוי'))
  assert.equal(city(cards)!.saved, null)
  assert.equal(treesOn(city(cards)!, 0), 0)
  assert.equal(city([...cards, b('08/10/2026', -400, 'שכר דירה')])!.saved, null)
  // The bank starts in the middle of September: that month is not full.
  const c = city([...cards, b('20/09/2026', 5000, 'משכורת'), b('01/10/2026', 5000, 'משכורת'), b('01/11/2026', 5000, 'משכורת')])!
  assert.equal(c.savedTo, '2026-11-01')
  assert.equal(c.saved![last(c)], 9000) // October 4000, November's salary; its shopping is after the file ends
  assert.equal(treesOn(c, last(c)), 18)
  const rich = city([...cards, b('01/10/2026', 900000, 'משכורת')])!
  assert.ok(treesOn(rich, last(rich)) <= MAX_TREES && treesOn(rich, last(rich)) > 10)
})

test('a bank merchant is not called quiet for days the file does not cover', () => {
  const c = city([r('01/09/2026', -10, 'ארומה'), b('10/09/2026', -4000, 'שכר דירה'), b('12/09/2026', -30, 'עמלה')])!
  const rent = find(c, 'שכר דירה')
  assert.equal(quietDays(c, rent, last(c), at(rent, last(c))), 2)
  const cafe = find(c, 'ארומה')
  assert.ok(quietDays(c, cafe, last(c), at(cafe, last(c))) > 100)
})

test('buildings fit in their block without touching, whatever they are, and more money is bigger', () => {
  const names = 'אבגדהוזחטיכלמ'.split('')
  const even = city(names.map((k) => r('05/12/2026', -500, `חנות ${k}`)))!
  const mixed = city([b('01/12/2026', -5000, 'שכר דירה'), r('05/12/2026', -300, 'רמי לוי'), r('05/12/2026', -1200, 'שופרסל')])!
  const one = city([b('01/12/2026', -90000, 'שכר דירה')])!
  for (const c of [even, mixed, one]) for (const kind of [null, ...Object.keys(KINDS)] as (Kind | null)[]) {
    const { plots } = layout(c, c.buildings.map((x) => kind ?? x.guess))
    plots.forEach((p, i) => {
      assert.ok(p.side > 1.5 && p.side <= 15.01 && Math.abs(p.x) + p.side / 2 <= YARD / 2 + 0.01 && Math.abs(p.z) + p.side / 2 <= YARD / 2 + 0.01)
      plots.forEach((q, j) => {
        if (i < j && c.buildings[i].district === c.buildings[j].district) assert.ok(Math.max(Math.abs(p.x - q.x), Math.abs(p.z - q.z)) >= (p.side + q.side) / 2)
      })
    })
  }
  const { plots, size } = layout(mixed, mixed.buildings.map((x) => x.guess))
  const i = (name: string) => mixed.buildings.findIndex((x) => x.name === name)
  assert.ok(plots[i('שופרסל')].side > plots[i('רמי לוי')].side)
  assert.equal(size(i('שופרסל'), { total: 0, count: 0, last: -1 }), 0)
  assert.ok(size(i('שופרסל'), { total: -20, count: 1, last: 0 }) > 1) // refunded more than it was charged: still standing
})

test('the building comes from the name, then the category, then a regular one', () => {
  for (const [name, category, want] of [
    ['פז אפליקציית יילו', 'רכב ותחבורה', 'fuel'], ['דלק מנטה', 'רכב ותחבורה', 'fuel'], ['פזגז', 'דיור וחשבונות', 'gas'], ['PANGO', 'רכב ותחבורה', 'parking'],
    ['סופר-פארם דיזנגוף', 'בריאות', 'pharm'], ['קפה לנדוור', 'אוכל בחוץ', 'cafe'], ['מסעדת הדגים', 'אוכל בחוץ', 'food'], ['UBER *EATS', 'אוכל בחוץ', 'burger'], ['UBER TRIP', 'רכב ותחבורה', 'taxi'],
    ['רמי לוי שיווק', 'סופר ומכולת', 'super'], ['רמי לוי תקשורת', 'מנויים', 'antenna'], ['NETFLIX.COM', 'מנויים', 'screen'], ['העברה ב BIT', 'העברות', 'bank'], ['BITBUCKET', 'מנויים', 'tower'],
    ['AMAZON MKTPL', 'קניות אונליין', 'parcel'], ['משהו אחר', 'אחר', 'tower'], ['מפזרים', 'אחר', 'tower'], ['x', 'constructor', 'tower'],
  ]) assert.equal(kindOf(name, category), want, name)
  const c = city([r('02/12/2026', -80, 'ארומה'), r('02/12/2026', -200, 'סונול')])!
  assert.deepEqual([find(c, 'ארומה').guess, find(c, 'סונול').guess], ['cafe', 'fuel'])
})

test('every building can be made, inside its plot', () => {
  for (const k of Object.keys(KINDS) as Kind[]) {
    const parts = kit(k, 'שם', 0x888888)
    assert.ok(parts.some((p) => !p.from), k)
    for (const p of parts) assert.ok(p.m.elements.every(Number.isFinite) && Math.abs(p.m.elements[12]) < 0.65 && Math.abs(p.m.elements[14]) < 0.65 && p.m.elements[13] < 4.2, k)
  }
})
