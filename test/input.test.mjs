import assert from 'node:assert/strict'
import test from 'node:test'
import { BUTTONS, connectedPads, deadZone, digital, readPad } from '../src/input/gamepad.js'
import { createBridge } from '../src/input/bridge.js'
import { isLevel, isRaceCode, quantize, STEPS } from '../src/input/levels.js'

// A standard-mapping pad as Chrome reports it.
function gamepad({ index = 0, axes = [0, 0], down = [], mapping = 'standard', connected = true } = {}) {
  const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: false, value: 0 }))
  for (const name of down) buttons[BUTTONS[name]] = { pressed: true, value: 1 }
  return { index, mapping, connected, axes: [...axes, 0, 0], buttons }
}
const source = (...pads) => ({ getGamepads: () => pads })

test('dead zone removes stick drift and still reaches full lock', () => {
  assert.deepEqual(deadZone(0.15, -0.1), [0, 0])
  assert.deepEqual(deadZone(0, 0), [0, 0])
  const [x] = deadZone(0.96, 0)
  assert.equal(x, 1)
  const [half] = deadZone(0.58, 0)
  assert.ok(half > 0.4 && half < 0.65, half)
  // Radial: a diagonal keeps its direction.
  const [dx, dy] = deadZone(0.5, 0.5)
  assert.ok(Math.abs(dx - dy) < 1e-12 && dx > 0)
})

test('mocked navigator.getGamepads maps standard buttons, skips unplugged slots and survives a policy block', () => {
  const pads = connectedPads(
    source(
      null,
      gamepad({ index: 1, axes: [-1, 0.05], down: ['a', 'start', 'left'] }),
      gamepad({ index: 2, connected: false }),
    ),
  )
  assert.equal(pads.length, 1)
  const [p] = pads
  assert.equal(p.index, 1)
  assert.equal(p.a, true)
  assert.equal(p.start, true)
  assert.equal(p.left, true)
  assert.equal(p.b, false)
  assert.ok(p.lx < -0.99)
  assert.ok(Math.abs(p.ly) < 0.06)
  assert.equal(p.active, true)
  assert.deepEqual(
    connectedPads({
      getGamepads() {
        throw new Error('blocked')
      },
    }),
    [],
  )
  assert.deepEqual(connectedPads(undefined), [])
  // Unknown layouts keep face buttons and Start but never guess a d-pad.
  const odd = readPad(gamepad({ mapping: '', down: ['a', 'up', 'start'] }))
  assert.equal(odd.a, true)
  assert.equal(odd.up, false)
  assert.equal(odd.start, true)
  assert.equal(readPad(gamepad()).active, false)
})

test('stick to digital direction has hysteresis', () => {
  assert.equal(digital(0.45, 0), 0)
  assert.equal(digital(0.55, 0), 1)
  assert.equal(digital(0.35, 1), 1)
  assert.equal(digital(0.25, 1), 0)
  assert.equal(digital(-0.4, 1), 0)
  assert.equal(digital(-0.6, 1), -1)
})

test('analogue steering is quantized to quarter levels with hysteresis', () => {
  assert.equal(STEPS, 4)
  assert.equal(quantize(0.1), 0)
  assert.equal(quantize(0.2), 0.25)
  assert.equal(quantize(0.55), 0.5)
  assert.equal(quantize(-1.4), -1)
  assert.equal(quantize(NaN, 0.5), 0)
  // Sitting on a band edge does not flicker.
  let level = 0.25
  for (const x of [0.36, 0.4, 0.33, 0.42, 0.38]) level = quantize(x, level)
  assert.equal(level, 0.25)
  assert.equal(quantize(0.45, 0.25), 0.5)
  assert.ok(Object.is(quantize(-0.01, -0.25), 0))
  for (let x = -1.2; x <= 1.2; x += 0.013) assert.ok(isLevel(quantize(x, 0)))
})

test('main-game control codes: integers are exactly the historical whitelist', () => {
  const legacy = [-1, 0, 1, -5, -4, -3, 3, 4, 5, 11, 12, 13, 15, 16, 17, 19, 20, 21]
  for (let code = -40; code <= 40; code++) assert.equal(isRaceCode(code), legacy.includes(code), String(code))
  for (const code of [0.25, -0.75, 4.5, -3.25, 16.75, 11.25, 20.5, 11.75])
    assert.ok(isRaceCode(code), String(code))
  for (const code of [
    0.1,
    1.25,
    2,
    2.75,
    5.25,
    -5.25,
    10.75,
    21.25,
    14,
    18,
    NaN,
    Infinity,
    '1',
    null,
    undefined,
  ])
    assert.equal(isRaceCode(code), false, String(code))
})

test('bridge: pad stick and buttons press the mode keys, then release them', () => {
  const bridge = createBridge({ keys: { extra: 'KeyX' } })
  const pads = (...p) => connectedPads(source(...p))
  let out = bridge.step(pads(gamepad({ axes: [-0.9, 0], down: ['a'] })), null, 0)
  assert.deepEqual(out.keys, [
    ['keydown', 'ArrowLeft'],
    ['keydown', 'Space'],
  ])
  assert.equal(out.steer, 0)
  out = bridge.step(pads(gamepad({ axes: [-0.9, 0], down: ['a', 'x'] })), null, 16)
  assert.deepEqual(out.keys, [['keydown', 'KeyX']])
  out = bridge.step(pads(gamepad({ down: ['up'] })), null, 32)
  assert.deepEqual(out.keys, [
    ['keyup', 'ArrowLeft'],
    ['keydown', 'ArrowUp'],
    ['keyup', 'Space'],
    ['keyup', 'KeyX'],
  ])
  // Hot-unplug releases everything that pad still holds.
  out = bridge.step([], null, 48)
  assert.deepEqual(out.keys, [['keyup', 'ArrowUp']])
})

test('bridge: analogue modes read the stick as levels and keep the d-pad digital', () => {
  let on = true
  const bridge = createBridge({ analogue: () => on })
  const pads = (...p) => connectedPads(source(...p))
  let out = bridge.step(pads(gamepad({ axes: [0.6, 0] })), null, 0)
  assert.deepEqual(out.keys, [])
  assert.equal(out.steer, 0.5)
  assert.equal(bridge.steer(), 0.5)
  out = bridge.step(pads(gamepad({ axes: [0.6, 0], down: ['left'] })), null, 16)
  assert.deepEqual(out.keys, [['keydown', 'ArrowLeft']])
  on = false
  out = bridge.step(pads(gamepad({ axes: [0.6, 0] })), null, 32)
  assert.deepEqual(out.keys, [
    ['keyup', 'ArrowLeft'],
    ['keydown', 'ArrowRight'],
  ])
  assert.equal(out.steer, 0)
})

test('bridge: menus get focus moves with repeat, confirm and back, and never leak a held button', () => {
  const bridge = createBridge()
  const pads = (...p) => connectedPads(source(...p))
  const menu = {}
  // Start opens the pause menu in the game...
  let out = bridge.step(pads(gamepad({ down: ['start'] })), null, 0)
  assert.deepEqual(out.keys, [['keydown', 'Escape']])
  // ...and while still held it must not close it again.
  out = bridge.step(pads(gamepad({ down: ['start'] })), menu, 16)
  assert.deepEqual(out.keys, [['keyup', 'Escape']])
  assert.deepEqual(out.commands, [])
  out = bridge.step(pads(gamepad({ down: ['down'] })), menu, 32)
  assert.deepEqual(out.commands, [['move', 0, 1]])
  assert.deepEqual(bridge.step(pads(gamepad({ down: ['down'] })), menu, 200).commands, [])
  assert.deepEqual(bridge.step(pads(gamepad({ down: ['down'] })), menu, 32 + 380).commands, [['move', 0, 1]])
  assert.deepEqual(bridge.step(pads(gamepad({ down: ['down'] })), menu, 32 + 380 + 140).commands, [
    ['move', 0, 1],
  ])
  out = bridge.step(pads(gamepad({ down: ['a'] })), menu, 700)
  assert.deepEqual(out.commands, [['confirm']])
  out = bridge.step(pads(gamepad({ down: ['b'] })), menu, 716)
  assert.deepEqual(out.commands, [['back']])
  out = bridge.step(pads(gamepad({ down: ['y'] })), menu, 732)
  assert.deepEqual(out.commands, [['key', 'KeyR']])
  // A confirms "Resume": the menu closes with A held. No jump on the next frame.
  bridge.step(pads(gamepad({ down: ['a'] })), menu, 748)
  out = bridge.step(pads(gamepad({ down: ['a'] })), null, 764)
  assert.deepEqual(out.keys, [])
  bridge.step(pads(gamepad()), null, 780)
  out = bridge.step(pads(gamepad({ down: ['a'] })), null, 796)
  assert.deepEqual(out.keys, [['keydown', 'Space']])
})

test('bridge: local multiplayer gives each pad its own key set', () => {
  const sets = [
    { left: 'KeyA', jump: 'Space' },
    { left: 'ArrowLeft', jump: 'Enter' },
  ]
  const bridge = createBridge({ keys: (slot) => sets[slot] ?? null })
  const pads = connectedPads(
    source(
      gamepad({ index: 0, down: ['a'] }),
      gamepad({ index: 3, axes: [-1, 0], down: ['a'] }),
      gamepad({ index: 4, down: ['a'] }),
    ),
  )
  const { keys } = bridge.step(pads, null, 0)
  assert.deepEqual(keys, [
    ['keydown', 'Space'],
    ['keydown', 'ArrowLeft'],
    ['keydown', 'Enter'],
  ])
})
