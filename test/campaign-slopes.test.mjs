import { test } from 'node:test'
import assert from 'node:assert/strict'
import { create, slidePast, stoneRadius } from '../src/campaign/slopes.js'
import { drive } from './campaign-slopes-driver.mjs'

function simulate(stage, section, controls) {
  stage.reset(section)
  assert.equal(stage.progress(), 0)
  let progress = 0
  for (let tick = 0; tick < 120 * 85; tick++) {
    const hud = stage.hud()
    assert.ok(hud.length <= 32)
    const outcome = stage.step(controls(tick, hud))
    const position = stage.progress()
    assert.ok(position >= progress && position <= 1)
    progress = position
    if (outcome) {
      assert.ok(Number.isInteger(outcome.stats.points))
      if (outcome.won) assert.equal(position, 1)
      return { ...outcome, seconds: (tick + 1) / 120 }
    }
  }
  assert.fail('Section never reached a result')
}

for (const id of ['ridge', 'forest']) {
  const day = id === 'ridge'
  for (const section of [0, 1, 2]) {
    test(id + ' ' + (section + 1) + ' · ordinary inputs, distance, preview and assisted taps', () => {
      const stage = create(id)
      const run = simulate(stage, section, drive(id, section))
      assert.equal(run.won, true)
      assert.equal(run.stats.points, (day ? [12, 13, 14] : [15, 16, 18])[section])
      assert.ok(day ? run.seconds >= 50 && run.seconds <= 54 : run.seconds >= 62 && run.seconds <= 65)
      const preview = simulate(stage, section, () => ({ demo: true }))
      assert.equal(preview.stats.points, run.stats.points)
      assert.equal(preview.won, true)
      const guided = simulate(stage, section, (tick, hud) =>
        tick % 60
          ? { guided: true }
          : {
              guided: true,
              left: hud.includes('←'),
              right: hud.includes('→'),
              down: hud.includes('↓'),
              action: hud.includes('↑'),
            },
      )
      assert.equal(guided.won, true)
    })

    test(id + ' ' + (section + 1) + ' · idle fails with either setting, a missed gate is recoverable', () => {
      const stage = create(id)
      for (const guided of [false, true]) {
        stage.reset(section)
        const quota = stage.hud().match(/\d+\/(\d+)/)[1]
        const failed = simulate(stage, section, () => ({ guided }))
        assert.equal(failed.won, false)
        const allowed = day ? 4 : 5
        assert.ok(failed.detail.startsWith(`${failed.stats.points}/${quota} · ${allowed + 1} bom (maks ${allowed}). `))
      }
      const controls = drive(id, section)
      const recovery = simulate(stage, section, (tick, hud) =>
        tick < 540 ? { left: !day || section === 1, right: day && section !== 1 } : controls(tick, hud),
      )
      assert.equal(recovery.won, true)
      assert.ok(recovery.stats.points < (day ? [12, 13, 14] : [15, 16, 18])[section])
    })
  }
}
test('Lanterns alone cannot clear either obstacle section', () => {
  for (const section of [1, 2]) {
    const controls = drive('forest', section)
    const run = simulate(create('forest'), section, (tick, hud) => {
      const { left, right } = controls(tick, hud)
      return { left, right }
    })
    assert.equal(run.won, false)
  }
})

test('Snowbound requires a jump even when every gate is lined up in a tuck', () => {
  const controls = drive('forest', 1)
  const run = simulate(create('forest'), 1, (tick, hud) => {
    const { left, right } = controls(tick, hud)
    return { left, right, down: true }
  })
  assert.equal(run.won, false)
  assert.equal(run.stats.points, 10)
})

test('An early landing in Handle with care leaves the next jumps playable', () => {
  // Browser playtest replay at 120 Hz. Keep the later controls fixed, even
  // on a miss. With the old impact penalty a single mistake broke the run.
  const holds = [
    [77, 196, 'right'],
    [292, 222, 'down'],
    [490, 233, 'left'],
    [902, 120, 'left'],
    [1238, 1, 'action'],
    [1315, 161, 'right'],
    [1728, 100, 'left'],
    [1942, 222, 'down'],
    [2141, 269, 'right'],
    [2354, 222, 'down'],
    [2902, 1, 'action'],
    [2966, 290, 'left'],
    [3379, 178, 'right'],
    [3734, 1, 'action'],
    [3791, 314, 'left'],
    [4006, 222, 'down'],
    [4204, 151, 'right'],
    [4616, 246, 'right'],
    [4981, 1, 'action'],
    [5029, 292, 'left'],
    [5243, 222, 'down'],
    [5442, 89, 'right'],
    [5813, 1, 'action'],
    [5855, 41, 'right'],
    [6268, 157, 'left'],
    [6481, 222, 'down'],
    [6680, 232, 'right'],
    [7061, 1, 'action'],
    [7093, 173, 'left'],
    [7476, 1, 'action'],
  ]
  function replay(earlyUntil) {
    const stage = create('forest')
    stage.reset(2)
    for (let tick = 0; tick < 9000; tick++) {
      const input = {}
      for (const [at, ticks, key] of holds) {
        const start = key === 'action' && at < earlyUntil ? at - 54 : at
        if (tick >= start && tick < start + ticks) input[key] = true
      }
      const result = stage.step(input)
      if (result) return result
    }
    assert.fail('No finish')
  }
  const recovered = replay(11 * 120)
  assert.ok(recovered.won)
  assert.equal(recovered.stats.points, 17)
  const repeated = replay(32 * 120)
  assert.equal(repeated.won, false)
  assert.match(repeated.detail, /senere|later/)
})

test('Score stays complete and a crossing result never replaces the next instruction', () => {
  const stage = create('ridge')
  const steer = drive('ridge', 0)
  const messages = new Set()
  simulate(stage, 0, (tick, hud) => {
    const result = stage.feedback()
    if (result) {
      assert.ok(result.hit)
      assert.ok(result.text.startsWith('✓'))
      assert.doesNotMatch(hud, /✓|Treff/)
    }
    messages.add(hud.split(' · ')[0])
    return steer(tick, hud)
  })
  assert.deepEqual([...messages].slice(-6), ['7/8', '8/8', '8/8 +1', '8/8 +2', '8/8 +3', '8/8 +4'])
  stage.reset()
  assert.equal(stage.feedback(), null)
  for (let i = 0; i < 800 && !stage.feedback(); i++) stage.step({ right: true })
  assert.equal(stage.feedback()?.hit, false)
  assert.match(stage.hud(), /0\/8 · [←→◎] Port/)
})

test('A glancing pass clears the snow cap without turning a miss into a point', () => {
  const g = { x: 0, s: 4, radius: 0.235, rocks: [-0.59, 0.59] }
  for (const side of [-1, 1]) {
    for (const offset of [0, g.radius, g.radius + 0.01, 0.47, 0.59, 0.74]) {
      const r = { x: offset * side, vx: side * 0.2, s: 0 }
      for (let step = -50; step <= 50; step++) {
        r.s = g.s + step / 120
        slidePast(r, g)
        const gap = Math.hypot(r.x - g.rocks[side > 0 ? 1 : 0], r.s - g.s)
        assert.ok(gap > 1.23 * stoneRadius + 0.08)
        assert.equal(Math.abs(r.x) <= g.radius, offset <= g.radius)
      }
    }
  }
})
