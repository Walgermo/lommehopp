import test from 'node:test'
import assert from 'node:assert/strict'
import { idleGate } from '../src/game/idle-gate.js'
import { createShell } from '../src/core/shell.js'

test('reduced-motion gate holds the picture while input and sound keep ticking', () => {
  for (const gap of [0, 32]) {
    const skip = idleGate()
    const session = { mode: 'ready', r: {} }
    let polls = 0,
      draws = 0,
      steps = 0
    const shell = createShell(
      {
        name: 'gate',
        throttle: () => gap,
        update(dt, now) {
          polls++
          if (skip(now, session, true, false)) return false
        },
        simulating: () => session.mode === 'run',
        step: () => void steps++,
        render: () => void draws++,
      },
      { units: 120, carry: false },
    )
    for (let i = 1; i <= 600; i++) shell.frame((i * 1000) / 60)
    assert.equal(polls, gap ? 300 : 600)
    assert.equal(steps, 0)
    assert.ok(draws >= (gap ? 30 : 52) && draws <= (gap ? 34 : 56))
    const before = draws
    session.mode = 'run'
    shell.frame(10034)
    assert.equal(draws, before + 1)
    assert.equal(steps, 4)
  }
})

test('placement, interaction, resize and mode changes wake a settled gate immediately', () => {
  for (const change of [
    { r: {} },
    { drag: {} },
    { resized: true },
    { pullback: 0.5 },
    { mode: 'countdown' },
    { mode: 'result' },
    { mode: 'run' },
    { steering: -0.25 },
    { steering: 1 },
    { quiet: false },
  ]) {
    const session = { mode: 'ready', r: {}, quiet: true, steering: 0 }
    const skip = idleGate()
    const held = (now) => skip(now, session, session.quiet, session.steering)
    assert.equal(held(0), false)
    assert.equal(held(740), false)
    assert.equal(held(760), true)
    assert.equal(held(1740), false, 'refresh late arrivals')
    assert.equal(held(1750), true)
    Object.assign(session, change)
    assert.equal(held(1760), false)
  }
})
