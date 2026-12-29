import test from 'node:test'
import assert from 'node:assert/strict'
import { create } from '../src/campaign/crossings.js'
import { drive } from './campaign-crossings-driver.mjs'

function run(stage, section, control) {
  stage.reset(section)
  assert.equal(stage.progress(), 0)
  let progress = 0
  for (let tick = 0; tick < 12000; tick++) {
    const cue = stage.hud()
    assert.ok(cue.length <= 32)
    const result = stage.step(control(tick, cue))
    assert.ok(stage.progress() >= progress && stage.progress() <= 1)
    progress = stage.progress()
    if (!result) continue
    if (result.won) {
      assert.equal(stage.progress(), 1)
      assert.ok(Number.isInteger(result.stats.points) && result.stats.points > 0)
    }
    assert.equal(stage.step({}), undefined)
    return { ...result, seconds: (tick + 1) / 120 }
  }
  assert.fail('Unfinished crossing')
}
for (const id of ['kite', 'channel'])
  for (const i of [0, 1, 2]) {
    test(id + ' section ' + i + ' requires input, supports retry and the real-time route', () => {
      const stage = create(id)
      assert.equal(run(stage, i, () => ({ guided: true })).won, false)
      // Respect both harbour limits so the miss count ends the run.
      const failed = run(stage, i, () => ({ down: id === 'channel' && i === 2 }))
      assert.equal(failed.won, false)
      assert.ok(failed.detail.includes(id === 'kite' ? '5 bom (maks 4)' : '6 bom (maks 5)'))
      assert.ok(run(stage, i, () => ({ demo: true })).won)
      assert.ok(run(stage, i, (t) => ({ guided: true, left: t === 10 })).won)
      const result = run(stage, i, drive(id, i))
      assert.ok(result.won)
      const [min, max] = id === 'kite' ? [60, 64] : [68, 73]
      assert.ok(result.seconds >= min && result.seconds <= max)
      assert.deepEqual(run(stage, i, drive(id, i)), result)
    })
  }
test('Kite rings require pitch input and the valley requires a flare', () => {
  const kite = create('kite')
  for (const i of [1, 2]) {
    const controller = drive('kite', i)
    const result = run(kite, i, (t, h) => {
      const input = controller(t, h)
      return i === 1 || t > 120 * 56 ? { ...input, down: false, up: false } : input
    })
    assert.equal(result.won, false)
  }
})
test('Boat must slow in the harbours and at the final quay', () => {
  for (const cutoff of [0, 66]) {
    const controller = drive('channel', 2)
    const result = run(create('channel'), 2, (t, h) => {
      const input = controller(t, h)
      return t > 120 * cutoff ? { ...input, down: false } : input
    })
    assert.equal(result.won, false)
    assert.ok(result.seconds >= cutoff)
  }
})

test('The changing wind and current leave time to release and reapply steering', () => {
  for (const id of ['kite', 'channel']) {
    for (let i = 0; i < 3; i++) {
      const controller = drive(id, i)
      let previous = {},
        changes = 0
      const result = run(create(id), i, (tick, cue) => {
        const keys = controller(tick, cue)
        for (const key of Object.keys(keys)) if (!!previous[key] !== keys[key]) changes++
        previous = keys
        return keys
      })
      assert.ok(result.won)
      // Count both a press and its release. Before hysteresis, the middle
      // flight section asked for over 350 changes in one minute.
      assert.ok(changes <= result.seconds * 1.6, id + ' ' + i + ' changes ' + changes)
    }
  }
})

test('The harbour cue acknowledges safe speed even when the brake is released', () => {
  const stage = create('channel', 2)
  for (let tick = 0; tick < 2200; tick++) {
    stage.step({ down: tick >= 1900 && tick < 2150 })
    if (tick === 2151) assert.match(stage.hud(), /✓ Hold ↓/)
  }
  assert.match(stage.hud(), /Brems ↓/)
})

test('The harbour readout distinguishes a near miss from legal speed', () => {
  // Brake a single simulation step later and the first crossing is just
  // above 2.5 m/s. Both speeds would otherwise round to the same tenth.
  function crossing(start) {
    const stage = create('channel', 2)
    for (let tick = 0; tick < 2270; tick++) {
      const result = stage.step({ down: tick >= start })
      if (result) return result.detail
    }
    return stage.hud()
  }
  assert.doesNotMatch(crossing(2144), /m\/s/)
  assert.match(crossing(2145), /^>2,5 m\/s .*Hold ↓/)
})

test('Gate feedback is distinct from steering and clears on restart in air and water', () => {
  for (const id of ['kite', 'channel']) {
    const stage = create(id)
    let last = null
    let hits = 0
    const controls = drive(id, 0)
    run(stage, 0, (tick, hud) => {
      const badge = stage.feedback()
      if (badge?.hit && badge !== last) hits++
      assert.doesNotMatch(hud, /✓|Bom|Bonus/)
      last = badge
      return controls(tick, hud)
    })
    assert.equal(hits, id === 'kite' ? 12 : 14)
    stage.reset()
    for (let tick = 0; tick < 800 && !stage.feedback(); tick++) stage.step({})
    assert.equal(stage.feedback()?.hit, false)
    stage.reset()
    assert.equal(stage.feedback(), null)
  }
})

test('The flare shows actual remaining height without calling touchdown early', () => {
  const stage = create('kite', 2)
  const controls = drive('kite', 2)
  const heights = []
  const landing = run(stage, 2, (tick, hud) => {
    const match = hud.match(/Hold ↓ · (\d+) cm over snøen/)
    if (match) heights.push(Number(match[1]))
    return controls(tick, hud)
  })
  assert.ok(landing.won)
  assert.ok(heights[0] > 100)
  assert.ok(heights.every((h, i) => h > 0 && (!i || h <= heights[i - 1])))
  assert.equal(heights.at(-1), 1)
})
