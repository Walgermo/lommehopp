// Analogue (gamepad) steering must not change how any existing log replays,
// must survive JSON and server verification, and must reject anything that
// is not one of the quantized levels.
import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gameClock, gameFetch } from './attempt.mjs'
import { createApp } from '../server.mjs'
import { createRun, step, controls } from '../src/physics.js'
import { createMountain, startFree, stepFree } from '../src/freeride.js'
import { quantize } from '../src/input/levels.js'
import { inputCode, readCode, packTape, unpackTape, readChallenge } from '../src/rush/sector.js'
import { EventEmitter } from 'node:events'
import { rushGuard } from '../rush-guard.mjs'

// The same loop as server.mjs validate().
function play(start, inputs, seed) {
  const mountain = seed ? createMountain(seed) : undefined
  const run = seed ? startFree(start, mountain) : createRun(start)
  let cursor = 0,
    dir = 0,
    trace = 0
  for (let tick = 0; tick < 12000 && run.status === 'running'; tick++) {
    if (inputs[cursor]?.[0] === tick) dir = inputs[cursor++][1]
    seed ? stepFree(run, dir, mountain) : step(run, dir)
    if (dir >= 11) dir -= 16
    trace = (trace * 31 + Math.round(run.x * 1e6) + Math.round(run.s * 1e6)) % 1000000007
  }
  return { status: run.status, ms: Math.round(run.ms), points: run.points, tick: run.tick, trace }
}

// Keyboard log with steer, trim and a hop. Golden values were produced by the
// unmodified base commit (ab114b1) with the same loop.
const keys = [
  [0, -1],
  [30, 0],
  [130, -4],
  [150, 0],
  [260, 16],
  [400, 1],
  [420, 0],
]
const pad = [
  [0, 0.5],
  [40, 0.25],
  [90, -0.75],
  [130, 4.25],
  [150, -0.25],
  [260, 16.5],
  [400, -0.5],
  [430, 0],
  [700, 0.75],
  [720, 0],
]

test('keyboard logs replay exactly as on the base commit', () => {
  assert.deepEqual(play(0, keys), {
    status: 'finished',
    ms: 6306,
    points: undefined,
    tick: 2676,
    trace: 6479550,
  })
  assert.equal(play(-1, keys).ms, 6305)
  assert.equal(play(1, keys).ms, 6203)
  const crash = [
    [0, 1],
    [40, 0],
    [90, -1],
    [130, 4],
    [150, 0],
    [260, 16],
    [400, -1],
    [430, 0],
    [700, 1],
    [720, 0],
  ]
  assert.deepEqual(play(0, crash), {
    status: 'crash',
    ms: 1433,
    points: undefined,
    tick: 608,
    trace: 364565070,
  })
  assert.deepEqual(play(0, crash, 123456), {
    status: 'finished',
    ms: 10114,
    points: 912,
    tick: 4291,
    trace: 23285807,
  })
})

test('analogue levels pass through physics.step without any physics change', () => {
  // Same numbers from the base commit's physics: the decoder already handled fractions.
  assert.deepEqual(play(0, pad), {
    status: 'finished',
    ms: 6562,
    points: undefined,
    tick: 2785,
    trace: 807234449,
  })
  assert.deepEqual(play(0, pad, 123456), {
    status: 'finished',
    ms: 10152,
    points: 1030,
    tick: 4308,
    trace: 810284702,
  })
  // controls() composes levels exactly; JSON keeps every quarter step exact.
  for (const lean of [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1])
    for (const trim of [-1, 0, 1])
      for (const hop of [false, true]) {
        const code = controls(lean, trim, hop)
        assert.equal(JSON.parse(JSON.stringify(code)), code)
      }
  assert.deepEqual(JSON.parse(JSON.stringify(pad)), pad)
})

function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), 'lommehopp-analogue-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
async function launch(t) {
  const dist = temporary(t)
  writeFileSync(join(dist, 'index.html'), readFileSync(new URL('../index.html', import.meta.url)))
  const server = createApp({ dbPath: ':memory:', trustProxy: false, attemptNow: gameClock(), dist })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const base = 'http://127.0.0.1:' + server.address().port
  return (body, query = '') =>
    gameFetch(base + '/api/scores' + query, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
}

test('server verifies keyboard and analogue logs and rejects off-level values', async (t) => {
  const post = await launch(t)
  const verified = async (body, query) => {
    const response = await post(body, query)
    assert.equal(response.status, 200, JSON.stringify(body.inputs))
    return (await response.json()).ms
  }
  assert.equal(await verified({ name: 'Tast', start: 0, inputs: keys, ms: 1 }), 6306)
  assert.equal(await verified({ name: 'Spak', start: 0, inputs: pad, ms: 1 }), 6562)
  assert.equal(await verified({ name: 'Spak', start: 0, inputs: pad, ms: 1 }, '?sport=fri&seed=123456'), 1030)
  for (const bad of [0.3, 0.2, 1.25, -1.5, 2, 6, 10.75, 14, 18, 21.25, 22, 1e-9, '0.5', null])
    assert.equal((await post({ name: 'Feil', start: 0, inputs: [[0, bad]] })).status, 400, String(bad))
  // Ski jumping stays digital: no lean levels there.
  assert.equal((await post({ name: 'Hopp', start: 0, inputs: [[0, 0.5]] }, '?sport=jump')).status, 400)
})

test('a stick sweep produces only levels the server accepts, and few log entries', () => {
  let level = 0
  const log = []
  for (let tick = 0; tick < 600; tick++) {
    const x = Math.sin(tick / 60) * 1.05 + Math.sin(tick * 7.3) * 0.03
    const next = quantize(x, level)
    if (next !== level || !tick) log.push([tick, controls(next, 0, false)])
    level = next
  }
  assert.ok(log.length < (600 / 120) * 20, log.length)
  for (const [, code] of log) assert.ok([-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1].includes(code))
})

test('Fjordrush tapes: old codes decode unchanged, levels round-trip in v3 and are refused elsewhere', () => {
  for (let code = 0; code < 18; code++) {
    const legacy = { steer: Math.floor((code % 9) / 3) - 1, tilt: (code % 3) - 1, jump: code >= 9 }
    assert.deepEqual(readCode(code), legacy)
    assert.equal(inputCode(legacy), code)
  }
  const ticks = []
  for (const steer of [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1])
    for (const tilt of [-1, 0, 1])
      for (const jump of [false, true]) {
        const code = inputCode({ steer, tilt, jump })
        assert.ok(Number.isInteger(code) && code >= 0 && code <= 53)
        assert.deepEqual(readCode(code), { steer, tilt, jump })
        ticks.push(code, code)
      }
  const tape = packTape(ticks)
  assert.deepEqual(unpackTape(tape, 3), ticks)
  assert.equal(unpackTape(tape, 2), undefined)
  assert.equal(unpackTape('2A', 3), undefined) // code 54
  assert.ok(readChallenge('#s3.123456.1.' + tape))
  assert.equal(readChallenge('#s2.123456.1.' + tape), undefined)
})

test('Fjordrush relay accepts quarter-step steer only', () => {
  const guard = rushGuard(() => 0, false)
  const deliver = (msg) => {
    const socket = Object.assign(new EventEmitter(), {
      readyState: 1,
      bufferedAmount: 0,
      close(code) {
        this.code = code
        this.readyState = 3
        this.emit('close')
      },
      terminate() {
        this.close(1006)
      },
      pause() {},
      resume() {},
      send() {},
    })
    const seen = []
    guard
      .attach(socket, guard.allow({ socket: { remoteAddress: '127.0.0.1' }, headers: {} }))
      .on('message', (raw) => seen.push(JSON.parse(raw)))
    socket.emit('message', JSON.stringify({ type: 'join', room: 'public', start: 0 }), false)
    socket.emit('message', JSON.stringify(msg), false)
    return seen.length === 2 && socket.code === undefined
  }
  const input = { type: 'input', tilt: 0, jump: false }
  for (const steer of [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1])
    assert.ok(deliver({ ...input, steer }), String(steer))
  for (const steer of [0.3, 1.25, -2, '0.5', null])
    assert.equal(deliver({ ...input, steer }), false, String(steer))
  assert.equal(deliver({ ...input, steer: 0, tilt: 0.5 }), false)
})
