import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextAuto } from '../src/lib/github.ts'

test('next scheduled scrape is the next 10:05 or 22:05 UTC', () => {
  assert.equal(nextAuto(new Date('2026-12-14T09:00:00Z')).toISOString(), '2026-12-14T10:05:00.000Z')
  assert.equal(nextAuto(new Date('2026-12-14T16:59:00Z')).toISOString(), '2026-12-14T22:05:00.000Z')
  assert.equal(nextAuto(new Date('2026-12-14T22:05:00Z')).toISOString(), '2026-12-15T10:05:00.000Z')
  assert.equal(nextAuto(new Date('2026-12-31T23:00:00Z')).toISOString(), '2027-01-01T10:05:00.000Z')
})
