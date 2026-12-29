import test from 'node:test'
import assert from 'node:assert/strict'
import { create as alpine } from '../src/campaign/alpine.js'
import { create as village } from '../src/campaign/village.js'
import { create as ferry } from '../src/campaign/fjord.js'
import { create as slopes } from '../src/campaign/slopes.js'
import { create as crossings } from '../src/campaign/crossings.js'
import { create as rounds } from '../src/campaign/rounds.js'
import { drive as ski } from './campaign-slopes-driver.mjs'
import { drive as steer } from './campaign-crossings-driver.mjs'
import { drive as deliver } from './campaign-rounds-driver.mjs'
import {
  fresh,
  legs,
  sections,
  award,
  complete,
  open,
  village as villageStops,
} from '../src/campaign/journey.js'

// Respond only to player-facing prompts. No demo, assistance, physics queries
// or saved results. A new tap takes 100 ms. Delays count 120 Hz wall ticks.
function ride(id, delay, direction = 'right', skipUpper = false) {
  const stage =
    id === 'fjord' ? ferry() : villageStops.includes(id) || id === 'pond' ? village(id) : alpine(id)
  const queue = new Map(),
    input = { guided: false, demo: false }
  let prior = ''
  for (let tick = 0; tick < 15000; tick++) {
    const cue = stage.hud()
    const set = (key, held = true, after = delay) => {
      const time = tick + after
      queue.set(time, { ...queue.get(time), [key]: held })
    }
    const tap = (key) => {
      set(key)
      set(key, false, delay + 12)
    }
    if (tick === 0) {
      if (id === 'park') set('down')
      if (id === 'cafe') set('right')
      if (id === 'cabin' || id === 'pond') set('up')
    }
    if (cue !== prior) {
      if (cue === 'Sving nå!') set(direction)
      if (cue === 'Slipp nå!') set(id === 'park' ? 'down' : direction, false)
      if (cue.startsWith('Slipp ·')) set('right', false)
      if (cue === 'Hopp nå!' || cue === 'Sats nå!') tap('action')
      if (cue.startsWith('Slipp ↑') || cue.startsWith('Mot lysekrona')) set('up', false)
      if (cue.includes('Trykk ↓ kort') && !prior.includes('Trykk ↓ kort')) tap('down')
      if (cue.includes('Trykk ↑ kort') && !prior.includes('Trykk ↑ kort')) tap('up')
      if (id === 'fjord') {
        if (cue.includes('Hold →') && !skipUpper) set('right')
        if (cue.includes('Hold ←')) set('left')
        if (cue.includes('Slipp') || cue.includes('Kjør til fjorden')) {
          set('right', false)
          set('left', false)
        }
      }
      prior = cue
    }
    Object.assign(input, queue.get(tick))
    const result = stage.step(input)
    if (result) return { ...result, ticks: tick + 1 }
  }
  assert.fail(id + ' never ended')
}

function travel(id, part, lag = 0) {
  const pending = []
  const [create, drive] =
    id === 'rounds'
      ? [rounds, deliver]
      : ['forest', 'ridge'].includes(id)
        ? [slopes, ski]
        : [crossings, steer]
  const stage = create(id),
    controller = drive(id, part)
  stage.reset(part)
  for (let tick = 0; tick < 18000; tick++) {
    pending.push(controller(tick, stage.hud()))
    const result = stage.step({
      ...(pending.length > lag ? pending.shift() : {}),
      guided: false,
      demo: false,
    })
    if (result) return { ...result, ticks: tick + 1 }
  }
  assert.fail(id + ' never ended')
}
const leg = (id) => Array.from({ length: sections }, (_, i) => [id, i])

test('Village rounds require a delivery, even after waiting three minutes', () => {
  for (let part = 0; part < sections; part++) {
    const stage = rounds()
    stage.reset(part)
    for (let t = 0; t < 21600; t++) assert.equal(stage.step({}), undefined)
    assert.equal(stage.progress(), 0)
  }
})

test('Manual runs following the prompts can deliver by either trail, then collect every stamp', () => {
  // Stops have independent scenes. Reuse the recorded manual results so
  // enumerating village orders does not run the same physics 12 times.
  const runs = new Map(),
    times = []
  for (const side of ['left', 'right'])
    for (const a of villageStops)
      for (const b of villageStops) {
        if (a === b) continue
        const s = fresh()
        const first = side === 'left' ? 'jump' : 'rock'
        const other = side === 'left' ? 'rock' : 'jump'
        const last = villageStops.find((id) => id !== a && id !== b)
        const trip = [
          ['summit'],
          ...leg('ridge'),
          ['fork', side],
          [first],
          ...leg('kite'),
          [a],
          ...leg('rounds'),
          [b],
          ...leg('forest'),
          ['pond'],
          ...leg('channel'),
          ['fjord'],
          ['fork', side === 'left' ? 'right' : 'left'],
          [other],
          [last],
        ]
        let ticks = 0
        for (const [id, direction] of trip) {
          assert.ok(open(s, id))
          const key = legs.includes(id) ? id + direction : direction || id
          if (!runs.has(key))
            runs.set(key, legs.includes(id) ? travel(id, direction) : ride(id, 30, direction))
          const result = runs.get(key)
          assert.ok(result.won, id + ' ' + result.detail)
          award(s, id, result.stats)
          ticks += result.ticks
          if (id === 'fjord') {
            times.push(ticks / 120)
            assert.ok(ticks >= 900 * 120 && ticks <= 1500 * 120)
          }
          if (id === a) assert.ok(!open(s, 'pond'))
          if (id === b) assert.ok(open(s, 'forest'))
          if (id === 'fjord') assert.equal(s.active, 'fork')
        }
        assert.ok(complete(s))
        assert.equal(s.active, 'card')
        assert.equal(Object.keys(s.first).length, 7)
        assert.ok(s.first[first] && !s.first[other] && !s.first[last])
      }
  assert.equal(times.length, 12)
  console.log('Active seconds across all routes', Math.min(...times), Math.max(...times))
  for (const id of legs)
    console.log(
      id,
      leg(id).map(([, i]) => runs.get(id + i).ticks / 120),
    )
})

test('A delayed response to a jump cue still works, but a late press earns no stamp', () => {
  for (const id of ['jump', 'rock']) {
    for (const delay of [18, 42, 48]) assert.ok(ride(id, delay).won, id + ' delay ' + delay)
    const late = ride(id, 75)
    assert.equal(late.won, false)
    assert.match(late.detail, /For sent/)
    if (id === 'rock') assert.ok(late.ticks < 1200)
  }
})

test('Missing the upper shortcut still leaves a playable second chance', () => {
  const lower = ride('fjord', 30, 'right', true)
  assert.equal(lower.won, true)
  assert.ok(lower.stats.marks >= 1)
})

test('The village and shore prompts work at short and long response delays', () => {
  for (const id of [...villageStops, 'pond'])
    for (const delay of [12, 42]) {
      const result = ride(id, delay)
      assert.ok(result.won, id + ' ' + result.detail)
    }
})

test('A scored flip remains visible when the next jump is straight', () => {
  const park = village('park')
  const messages = new Set()
  for (let t = 0; t < 1650; t++) {
    park.step({ down: t < 500 })
    if (t > 1000) messages.add(park.hud())
  }
  assert.ok(messages.has('✓ Trikset teller fortsatt'))
  assert.ok(messages.has('✓ Triks landet · Bonus 3/3'))
})

test('Every section tolerates delayed reactions without Guided or previews', () => {
  for (const id of legs)
    for (let part = 0; part < sections; part++) {
      for (const delay of [30, 48]) {
        // The village controller already waits 300 ms before responding.
        const result = travel(id, part, delay)
        assert.ok(result.won, id + ' ' + part + ' ' + delay + ' ticks ' + result.detail)
      }
    }
})
