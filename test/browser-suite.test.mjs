import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { allChecks, quarantine, shards, suite } from './browser-suite.mjs'

test('every browser check is either in the suite or quarantined with a reason', async () => {
  const listed = [...suite.map((c) => c.file), ...Object.keys(quarantine)]
  assert.deepEqual([...listed].sort(), await allChecks(), 'add new checks to test/browser-suite.mjs')
  assert.equal(new Set(listed).size, listed.length, 'a check is listed twice')
  for (const [file, reason] of Object.entries(quarantine))
    assert.ok(reason.length > 20, file + ' needs a reason')
})

test('every suite entry names a valid shard, and skip patterns name real subtests', () => {
  for (const check of suite) {
    assert.ok(Number.isInteger(check.shard) && check.shard >= 1 && check.shard <= shards, check.file)
    if (!check.skip) continue
    const source = readFileSync(new URL('../' + check.file, import.meta.url), 'utf8')
    const name = check.skip.slice(2, -2)
    assert.ok(source.includes("'" + name + "'"), check.file + ' has no subtest called ' + name)
  }
})
