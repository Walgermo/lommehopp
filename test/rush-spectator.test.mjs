import test from 'node:test'
import assert from 'node:assert/strict'
import { createHighlights } from '../src/rush/highlights.js'
import { createCourse } from '../src/rush/course.js'
import { inletBuoys } from '../src/rush/inlets.js'
import { createSpectator, finishClock } from '../src/rush/spectator.js'

function pack(time) {
  return {
    time,
    riders: [
      { id: 'me', x: 0, s: 1060, finish: 31000 },
      { id: 'leader', x: 0, s: 870 },
      { id: 'a', x: 2, s: 820 },
      { id: 'b', x: 3, s: 822 },
      { id: 'gone', x: 3, s: 822, dnf: true },
    ],
  }
}

test('Director holds the splash, covers the closest live pair, and gives each shot time', () => {
  const director = createSpectator()
  assert.equal(director.follow(pack(32.5), 'me').id, 'me')
  assert.deepEqual(director.follow(pack(33), 'me'), { id: 'a', partner: 'b', angle: 'drone' })
  const next = pack(34)
  next.riders[1].s = 822
  assert.equal(director.follow(next, 'me').id, 'a')
  assert.equal(director.follow(pack(38), 'me').angle, 'action')
  const final = pack(40)
  final.riders[2].finish = 38800
  final.riders[3].dnf = true
  assert.equal(director.follow(final, 'me').id, 'leader')
})
test('Manual camera stays pinned until cleared. Reduced motion avoids automatic cuts.', () => {
  const director = createSpectator()
  director.select('leader')
  assert.deepEqual(director.follow(pack(33), 'me'), { id: 'leader' })
  assert.deepEqual(director.follow(pack(49), 'me'), { id: 'leader' })
  director.select(null)
  assert.equal(director.follow(pack(50), 'me').id, 'a')
  assert.deepEqual(director.follow(pack(51), 'me', true), { id: 'me' })
  director.select('gone')
  assert.equal(director.follow(pack(52), 'viewer').id, 'a')
})
test('Photo frame holds both exact contacts under 1ms apart and leaves normal highlights alone', () => {
  const clip = { start: 59, duration: 4, rate: 0.5, contact: 60, secondContact: 60.0002 }
  assert.ok(finishClock(clip, 1.999) < 60)
  assert.equal(finishClock(clip, 2.15), 60)
  assert.equal(finishClock(clip, 2.3), 60.0002)
  assert.ok(finishClock(clip, 4) > 60.6)
  assert.equal(finishClock({ start: 5, duration: 3, rate: 1 }, 2), 7)
})
test('Buoys bracket both short leads and stay in open water across seeds', () => {
  for (const seed of [12, 557856, 123456, 999999, 893617]) {
    const c = createCourse(seed)
    const buoys = inletBuoys(c)
    for (const { x, s } of buoys) for (let j = -1; j <= 1; j += 0.5) assert.ok(s > c.iceEdge(x + j))
    for (const i of [0, 2]) {
      const mid = (buoys[i].x + buoys[i + 1].x) / 2
      assert.ok(c.iceEdge(mid) - c.length < 6)
    }
  }
})

test('Photo replay shows the winner alone at first contact, then both on the same clock', () => {
  const h = createHighlights()
  const before = { ...pack(30), phase: 'race', slides: [] }
  before.riders = before.riders.slice(0, 2).map((r) => ({ ...r, finish: null, stats: { fall: 0 } }))
  h.record(before)
  const end = {
    ...before,
    time: 31.01,
    phase: 'results',
    riders: before.riders.map((r, i) => ({ ...r, finish: 31000 + i * 0.2 })),
  }
  const [clip] = h.pick(end)
  const first = h.frame(clip, 2.15)
  assert.equal(first.time, 31)
  assert.equal(first.riders[0].finish, 31000)
  assert.equal(first.riders[1].finish, null)
  const second = h.frame(clip, 2.35)
  assert.equal(second.time, 31000.2 / 1000)
  assert.equal(second.riders[1].finish, 31000.2)
})
