import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changeLabel, count, fmt, nameDir } from '../src/lib/model.ts'
import { scrollMemory } from '../src/lib/scroll.ts'

test('count: one gets its own phrase', () => {
  const tx = (n: number) => count(n, 'עסקה אחת', 'עסקאות')
  assert.equal(tx(1), 'עסקה אחת')
  assert.equal(tx(0), '0 עסקאות')
  assert.equal(tx(2), '2 עסקאות')
  assert.equal(tx(1500), '1500 עסקאות')
})

test('fmt: never a minus zero', () => {
  assert.equal(fmt(-0), '0')
  assert.equal(fmt(-0.001), '0')
  assert.equal(fmt(0.001), '0')
  assert.equal(fmt(-5), (-5).toLocaleString('he-IL'))
})

test('changeLabel: percent, times, new', () => {
  assert.equal(changeLabel(105, 100), null)
  assert.deepEqual(changeLabel(150, 100), { up: true, text: '+50%', ltr: true })
  assert.deepEqual(changeLabel(50, 100), { up: false, text: '-50%', ltr: true })
  assert.deepEqual(changeLabel(400, 100), { up: true, text: '+300%', ltr: true })
  assert.deepEqual(changeLabel(500, 100), { up: true, text: 'פי 5', ltr: false })
  assert.deepEqual(changeLabel(1137, 10), { up: true, text: 'פי 114', ltr: false })
  assert.deepEqual(changeLabel(1137, 3), { up: true, text: 'חדש', ltr: false })
  assert.deepEqual(changeLabel(200, 0), { up: true, text: 'חדש', ltr: false })
  assert.equal(changeLabel(5, 0), null)
})

test('nameDir: any Hebrew letter makes the name right to left', () => {
  assert.equal(nameDir('AM:PM תל אביב'), 'rtl')
  assert.equal(nameDir('שופרסל'), 'rtl')
  assert.equal(nameDir('NETFLIX.COM'), undefined)
})

test('scrollMemory: new screens start at the top, going back restores', () => {
  const m = scrollMemory()
  const tx = m.visit(undefined, 0, true) // the list
  assert.equal(tx.y, 0)
  const home = m.visit(undefined, 900, false) // left the list 900px down
  assert.equal(home.y, 0)
  assert.equal(m.visit(tx.key, 50, true).y, 900) // back to the list
  assert.equal(m.visit(home.key, 900, false).y, 0) // other screens don't restore
  assert.equal(m.visit(12345, 0, true).y, 0) // an entry from before a reload
  assert.notEqual(tx.key, home.key)
})
