// Golden replays: scripted input logs for every physics module with pinned
// tick counts, results and bit-exact final-state hashes. A failure here means
// a change altered simulation output. If that was deliberate, re-pin with
// `node test/golden/record.mjs --repin` and bump the affected physics version.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import { replay, scoreDifferences, engineFingerprint } from './golden/replay.mjs'
import { hashState } from '../src/core/state-hash.js'
import { replayFall } from '../fall-score.mjs'
import { createRun, step } from '../src/physics.js'
import { createJump, stepJump } from '../src/jump.js'
import { createMountain, startFree, stepFree } from '../src/freeride.js'
import { createDescent } from '../src/wild.js'

const dir = new URL('./golden/', import.meta.url)
// Pins are bit-exact for the engine whose Math produced them. Another engine
// (a different V8 libm, JavaScriptCore, SpiderMonkey) can differ in the last
// bit (docs/DETERMINISM.md); there every score, time and outcome must still match.
const pinned = JSON.parse(readFileSync(new URL('engine.json', dir), 'utf8'))
const exact = engineFingerprint() === pinned.fingerprint
const suites = readdirSync(dir)
  .filter((f) => f.endsWith('.json') && f !== 'engine.json')
  .map((f) => [f.slice(0, -5), JSON.parse(readFileSync(new URL(f, dir), 'utf8'))])

test('Golden-loggene dekker alle fysikkmoduler, krasj med ragdoll og hopp', () => {
  const modes = new Set(suites.map(([mode]) => mode))
  for (const mode of ['fjellside', 'jump', 'fri', 'tur', 'park', 'pond', 'krasj2', 'krasj', 'hytta', 'rush'])
    assert.ok(modes.has(mode), mode)
  const all = suites.flatMap(([, list]) => list)
  assert.ok(all.filter((f) => f.fall && f.expect.fall?.total > 0).length >= 4)
  assert.ok(all.some((f) => f.mode === 'jump' && f.expect.result.cm > 200))
  for (const [mode, list] of suites) assert.ok(list.length >= (mode === 'krasj' ? 1 : 2), mode)
})

for (const [mode, list] of suites)
  for (const fixture of list)
    test(`Golden ${mode}/${fixture.name} gir samme tikk, resultat og tilstand`, (t) => {
      const { expect, ...log } = fixture
      const got = replay(log)
      if (exact) return assert.deepEqual(got, expect)
      t.diagnostic('Math differs from the pinning engine (' + pinned.engine + '): scores only')
      assert.deepEqual(scoreDifferences(got, expect), [])
    })

// The harness copies fall-score.mjs to reach the settled ragdoll. Keep the copy honest.
test('Golden-ragdollen gir samme poeng som serverens replayFall', () => {
  for (const [, list] of suites)
    for (const f of list) {
      if (!f.fall) continue
      const mountain =
        f.mode === 'tur' ? createDescent(f.seed) : f.mode === 'fri' ? createMountain(f.seed) : undefined
      const run = mountain
        ? startFree(f.start, mountain)
        : f.mode === 'jump'
          ? createJump(f.start)
          : createRun(f.start)
      const advance = mountain ? stepFree : f.mode === 'jump' ? stepJump : step
      let cursor = 0,
        d = 0
      for (let tick = 0; tick < (f.ticks ?? 12000) && run.status === 'running'; tick++) {
        if (f.inputs[cursor]?.[0] === tick) d = f.inputs[cursor++][1]
        advance(run, d, mountain)
        if (f.mode !== 'jump' && d >= 11) d -= 16
        if (d === 2) d = 0
      }
      assert.deepEqual(scoreDifferences(replayFall(run, f.fall, mountain), f.expect.fall), [], f.name)
    }
})

test('Tilstandshashen ser siste bit, fortegn på null og ignorerer nøkkelrekkefølge', () => {
  const base = hashState({ x: 1, v: [0.1, 0.2], s: 'a' })
  assert.equal(base, hashState({ s: 'a', v: [0.1, 0.2], x: 1 }))
  assert.notEqual(base, hashState({ x: 1 + Number.EPSILON, v: [0.1, 0.2], s: 'a' }))
  assert.notEqual(hashState({ x: 0 }), hashState({ x: -0 }))
  assert.notEqual(hashState([1, 2]), hashState([2, 1]))
  assert.equal(hashState({ f: () => 1, x: 1 }), hashState({ x: 1 }))
  const loop = { a: 1 }
  loop.self = loop
  assert.match(hashState(loop), /^[0-9a-f]{16}$/)
})
