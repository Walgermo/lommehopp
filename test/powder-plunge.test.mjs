import assert from 'node:assert/strict'
import test from 'node:test'
import { recordSnowFrame } from '../src/edge-spray.js'
import { createMountain, startFree, stepFree } from '../src/freeride.js'
import { createRun, step, HZ } from '../src/physics.js'
import { powderPlunge } from '../src/ski-motion.js'
import { createDescent } from '../src/wild.js'

test('groomed snow, ice, deck, surface chatter and a weightless contact do not plunge', () => {
  const loose = { deep: 1, hard: 0, shock: 1, sink: 0.08 }
  const peak = (surface, flight = 10) => powderPlunge({ ...loose, ...surface }, 8 / HZ, flight)
  for (const surface of [{ deep: 0 }, { hard: 1 }, { sink: 0 }, { shock: 0 }]) assert.equal(peak(surface), 0)
  for (const surface of [{ support: { deck: true } }, { jump: true }, { grind: true }, { skim: true }, { onDeck: true }]) {
    assert.equal(peak(surface), 0)
  }
  assert.equal(peak({}, 0.5), 0)
  assert.ok(peak({}) > 0.17 && peak({}) <= 0.18)
  for (const surface of [{ deep: 0.3 }, { hard: 0.5 }, { shock: 0.5 }]) {
    assert.ok(peak(surface) > 0 && peak(surface) < peak({}))
  }
})

test('Fjellside and Frikjøring compress once and release smoothly on a deterministic replay seek', () => {
  for (const mountain of [null, createMountain(123460), createDescent(123456), createDescent(123460)]) {
    const r = mountain ? startFree(0, mountain) : createRun()
    let previous
    let hit
    for (let i = 0; i < 1100 && r.status === 'running'; i++) {
      if (mountain) stepFree(r, 0, mountain)
      else step(r, 0)
      const f = recordSnowFrame(r, previous)
      if (f.snowContact === 'landing' && previous.flight > 10) {
        hit = Object.freeze(f)
        break
      }
      previous = f
    }
    assert.ok(hit)
    const at = (tick) => powderPlunge(hit, tick / HZ, previous.flight)
    const depths = Array.from({ length: 47 }, (_, i) => at(i))
    assert.equal(at(0), 0)
    assert.ok(depths[8] > 0.09 && depths[8] <= 0.18)
    assert.equal(at(46), 0)
    for (let i = 1; i <= 46; i++) {
      assert.equal(depths[i] > depths[i - 1], i <= 8)
      assert.equal(at(46 - i), depths[46 - i])
    }
  }
})
