import test from 'node:test'
import assert from 'node:assert/strict'
import { createHighlights } from '../src/rush/highlights.js'

function rider(id, s, opts = {}) {
  return {
    id,
    name: id,
    s,
    x: 0,
    y: 0,
    v: 12,
    vx: 0,
    vy: 0,
    lean: 0,
    tilt: 0,
    air: 0,
    fall: 0,
    finish: null,
    spin: 0,
    stats: { fall: 0 },
    ...opts,
  }
}

function snapshot(time, riders, phase = 'race', round = 1) {
  return { phase, time, riders, slides: [], seed: 555555, round }
}

test('Fjordrush picks a close finish by server contact time, including contacts between packets', () => {
  const h = createHighlights()
  h.record(snapshot(58, [rider('Bo', 1000), rider('Ada', 1001)]))
  h.record(snapshot(59.9, [rider('Bo', 1049), rider('Ada', 1049.5)]))
  const final = snapshot(
    60.1,
    [rider('Bo', 1051, { finish: 60014 }), rider('Ada', 1052, { finish: 60001 })],
    'results',
  )
  const [clip] = h.pick(final)
  assert.equal(clip.kind, 'finish')
  assert.equal(clip.marginMs, 13)
  assert.equal(clip.focusId, 'Ada')
  assert.equal(clip.rivalId, 'Bo')
  assert.ok(clip.rate < 1)
  const crossing = h.frame(clip, (60.008 - clip.start) / clip.rate)
  assert.equal(crossing.riders[0].finish, null)
  assert.equal(crossing.riders[1].finish, 60001)
  assert.ok(h.frame(clip, clip.duration).time > 60.1)
  assert.deepEqual(h.pick(final), [clip])
  assert.equal(h.pick(snapshot(0, [rider('Bo', 0)], 'race', 2)).length, 0)
})

test('Fjordrush retains the best fall prefix and scored spin without sliding backwards on recovery', () => {
  const h = createHighlights()
  for (let tick = 0; tick <= 1800; tick++) {
    const time = tick / 15
    const age = Math.max(0, Math.min(2, time - 5))
    const fall = time < 5 ? 0 : 2 - age
    const r = rider('Ada', time * 10 - (time >= 7 ? 10 : 0), {
      fall,
      spin: age * 180,
      stats: { fall: age * 100 },
    })
    const b = rider('Bo', time * 10, { fall: time === 10 ? 2 : 0, stats: { fall: time >= 10 ? 100 : 0 } })
    h.record(snapshot(time, [r, b]))
    r.s = 9999
  }
  const [clip] = h.pick(snapshot(120, [rider('Ada', 990), rider('Bo', 1020)], 'results'))
  assert.equal(clip.kind, 'fall')
  assert.equal(clip.focusId, 'Ada')
  assert.equal(clip.rivalId, undefined)
  assert.equal(clip.score, 200)
  assert.ok(clip.frames.length < 100)
  assert.equal(h.frame(clip, 0).riders[0].s, 40)
  assert.ok(Math.abs(h.frame(clip, 1.1).riders[0].spin - 18) < 0.001)
  assert.ok(h.frame(clip, 2.99).riders[0].s > 69)
  assert.equal(h.frame(clip, 3).riders[0].s, 60)
  h.dispose()
  assert.deepEqual(h.pick(snapshot(120, [rider('Ada', 990)], 'results')), [])
})

test('Fjordrush never invents missed highlights when arriving late', () => {
  const h = createHighlights()
  h.record(snapshot(80, [rider('Ada', 1100, { finish: 61030, stats: { fall: 72 } })]))
  assert.deepEqual(
    h.pick(snapshot(81, [rider('Ada', 1101, { finish: 61030, stats: { fall: 72 } })], 'results')),
    [],
  )
})

test('Direktevisning og reprise treffer samme punkt til samme tid, også når leddene forsvinner fra siste pakke', async () => {
  const { between } = await import('../src/rush/client.js')
  for (const joints of [undefined, [1, 2, 3]]) {
    const a = snapshot(60, [rider('Bo', 1070, { y: 0.12, joints, fall: joints ? 0.4 : 0 })])
    const b = snapshot(60.067, [rider('Bo', 1071.5, { finish: 60060, finishS: 1071, finishX: 0 })])
    const h = createHighlights()
    h.record(a)
    const [clip] = h.pick(b)
    for (const dt of [0, 0.03, 0.059, 0.06, 0.067]) {
      const live = between(a, b, dt)
      const replay = h.frame(clip, dt)
      assert.equal(live.riders[0].finish, dt < 0.06 ? null : 60060)
      assert.deepEqual(live.riders[0], replay.riders[0])
      if (dt < 0.06) {
        assert.equal(live.riders[0].joints, joints)
        assert.ok(Math.abs(live.riders[0].s - (1070 + dt / 0.06)) < 1e-7)
      }
    }
  }
})
