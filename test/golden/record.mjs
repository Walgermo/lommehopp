// Builds the golden input logs and pins their results.
//   node test/golden/record.mjs          add missing fixtures, keep existing logs and pins
//   node test/golden/record.mjs --repin  replay every existing log and re-pin its expectations
// Re-pin only for a deliberate physics change, and say so in the commit.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { replay, engineFingerprint } from './replay.mjs'
import { createJump, stepJump } from '../../src/jump.js'
import { eventDemo } from '../pond-demo.mjs'

const dir = new URL('./', import.meta.url)
const repin = process.argv.includes('--repin')

// mulberry32: a tiny seeded generator so recording is reproducible too.
function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const pick = (rng, list) => list[Math.floor(rng() * list.length)]

// Held values change at random intervals; one-tick values (hops) are left to
// the verifier's own reset, so a log only lists genuine changes.
function holds(seed, values, { from = 0, until = 6000, min = 20, max = 160 } = {}) {
  const rng = random(seed)
  const log = []
  let last = null
  for (let tick = from; tick < until; tick += min + Math.floor(rng() * (max - min))) {
    const value = pick(rng, values)
    if (value !== last) log.push([tick, value])
    last = value
  }
  return log
}

const STEER = [0, 0, 0, -1, 1]
const CARVE = [...STEER, -5, -4, -3, 3, 4, 5]
const HOPS = [...CARVE, 11, 16, 21, 12, 20]

// Search seeds until a log produces the wanted outcome.
function find(label, make, want, tries = 400) {
  for (let seed = 1; seed <= tries; seed++) {
    const fixture = make(seed)
    const out = replay(fixture)
    if (want(out, fixture)) return { name: label, ...fixture }
  }
  throw Error('No log found for ' + label)
}
const crashed = (word) => (o) => o.result.status === 'crash' && o.result.reason.includes(word)
const finished = (o) => o.result.status === 'finished'

function edgeTick(start) {
  const r = createJump(start)
  let best = 0
  for (let i = 0; i < 1200 && !r.took; i++) {
    stepJump(r, 0)
    best = i
  }
  return best
}

const recipes = {
  fjellside: () => [
    { name: 'free-release', mode: 'fjellside', start: 0, inputs: [] },
    find('steered-finish', (seed) => ({ mode: 'fjellside', start: 2, inputs: holds(seed, STEER) }), finished),
    find(
      'hops-and-trim-finish',
      (seed) => ({ mode: 'fjellside', start: -1.5, inputs: holds(seed + 1000, HOPS, { min: 30, max: 120 }) }),
      (o, f) => finished(o) && f.inputs.some(([, v]) => v >= 11),
    ),
    find(
      'tree-crash-ragdoll',
      (seed) => ({ mode: 'fjellside', start: 0, fall: 'modern', inputs: holds(seed + 2000, CARVE) }),
      (o) => crashed('tre')(o) && o.fall?.total > 0,
    ),
    find(
      'rock-crash-ragdoll',
      (seed) => ({ mode: 'fjellside', start: 4, fall: 'retro', inputs: holds(seed + 3000, CARVE) }),
      (o) => crashed('stein')(o) && o.fall?.total > 0,
    ),
    find(
      'stuck-in-powder',
      (seed) => ({ mode: 'fjellside', start: 7, inputs: holds(seed + 4000, STEER) }),
      crashed('løssnø'),
    ),
  ],
  jump: () => {
    const edge = edgeTick(0)
    const air = (seed, trigger) => [
      [trigger, 2],
      ...holds(seed, [0, 0, -1, 1], { from: trigger + 30, until: trigger + 900, min: 15, max: 60 }),
    ]
    return [
      { name: 'clean-jump', mode: 'jump', start: 0, inputs: [[edge - 4, 2]] },
      { name: 'early-trigger', mode: 'jump', start: 3, inputs: [[edgeTick(3) - 60, 2]] },
      { name: 'no-trigger', mode: 'jump', start: -4, inputs: [] },
      find(
        'flight-trim',
        (seed) => ({ mode: 'jump', start: 2, inputs: air(seed, edgeTick(2) - 3) }),
        finished,
      ),
      find(
        'jump-crash-ragdoll',
        (seed) => ({ mode: 'jump', start: 6, fall: 'modern', inputs: air(seed + 500, edgeTick(6) - 2) }),
        (o) => o.result.status === 'crash' && o.fall?.total > 0,
      ),
    ]
  },
  fri: () => [
    find(
      'fri-finish',
      (seed) => ({ mode: 'fri', seed: 314159, start: 0, inputs: holds(seed, CARVE) }),
      finished,
    ),
    find(
      'fri-hops',
      (seed) => ({ mode: 'fri', seed: 271828, start: -2, inputs: holds(seed + 700, HOPS) }),
      (o) => o.result.points > 0,
    ),
    find(
      'fri-crash-ragdoll',
      (seed) => ({ mode: 'fri', seed: 161803, start: 1, fall: 'modern', inputs: holds(seed + 900, CARVE) }),
      (o) => o.result.status === 'crash' && o.fall?.total > 0,
    ),
  ],
  tur: () => [
    find(
      'tur-carve',
      (seed) => ({
        mode: 'tur',
        seed: 424242,
        start: 0,
        ticks: 3000,
        inputs: holds(seed, CARVE, { until: 3000 }),
      }),
      (o) => o.ticks === 3000,
    ),
    find(
      'tur-crash-ragdoll',
      (seed) => ({
        mode: 'tur',
        seed: 123456,
        start: 3,
        ticks: 4000,
        fall: 'nineties',
        inputs: holds(seed + 50, HOPS, { until: 4000 }),
      }),
      (o) => o.result.status === 'crash' && o.fall?.total > 0,
    ),
  ],
  // Bit masks per mode (see each step()): pairs of opposing bits plus 16 for pop or kick. Random holds cover
  // tricks, landings and crashes alike; the pinned results say which.
  park: () => [
    { name: 'park-roll', mode: 'park', inputs: [] },
    find(
      'park-tricks',
      (seed) => ({
        mode: 'park',
        inputs: holds(seed, [0, 16, 17, 20, 24, 5, 6, 9, 10, 1], { min: 10, max: 70 }),
      }),
      (o) => o.result.score > 0 && !o.result.crashes,
    ),
    find(
      'park-crash',
      (seed) => ({ mode: 'park', inputs: holds(seed + 100, [0, 16, 4, 8, 6, 9, 2], { min: 10, max: 50 }) }),
      (o) => o.result.crashes > 0,
    ),
  ],
  pond: () => [
    { name: 'pond-glide', mode: 'pond', inputs: [[0, 1]] },
    { name: 'pond-five-gates', mode: 'pond', inputs: eventDemo('classic', 'open', []).film.inputs },
    find(
      'pond-gates',
      (seed) => ({
        mode: 'pond',
        inputs: [[0, 1], ...holds(seed, [0, 2, 4, 8, 6, 10], { from: 300, until: 3600, min: 8, max: 40 })],
      }),
      (o) => o.result.hits > 0,
    ),
    find(
      'pond-crash',
      (seed) => ({ mode: 'pond', inputs: holds(seed + 50, [0, 1, 2, 3], { min: 20, max: 200 }) }),
      (o) => !!o.result.crash,
    ),
  ],
  krasj2: () => [
    { name: 'krasj2-cruise', mode: 'krasj2', inputs: [] },
    find(
      'krasj2-kicks',
      (seed) => ({
        mode: 'krasj2',
        inputs: holds(seed, [0, 1, 2, 4, 8, 16, 17, 24, 20, 9, 5], { min: 8, max: 90 }),
      }),
      (o) => o.result.hits > 3,
    ),
    find(
      'krasj2-brake',
      (seed) => ({ mode: 'krasj2', inputs: holds(seed + 77, [2, 6, 10, 18, 0], { min: 30, max: 200 }) }),
      (o) => o.ticks > 0,
    ),
  ],
  krasj: () => [
    find(
      'krasj-legacy-kicks',
      (seed) => ({ mode: 'krasj', inputs: holds(seed, [0, 1, 4, 8, 16, 17, 24, 20], { min: 8, max: 90 }) }),
      (o) => o.result.hits > 2,
    ),
  ],
  hytta: () => [
    { name: 'hytta-straight', mode: 'hytta', inputs: [] },
    find(
      'hytta-carve-jump',
      (seed) => ({
        mode: 'hytta',
        inputs: holds(seed, [0, 1, 4, 8, 16, 17, 5, 9], { min: 6, max: 50, until: 900 }),
      }),
      (o) => o.result.score > 0,
    ),
    find(
      'hytta-mess',
      (seed) => ({
        mode: 'hytta',
        inputs: holds(seed + 31, [0, 2, 4, 8, 16, 18, 31], { min: 4, max: 30, until: 900 }),
      }),
      (o) => o.ticks > 200,
    ),
  ],
  rush: () => {
    const players = ['a', 'b', 'c'].map((id, i) => ({
      id,
      name: 'Golden' + i,
      color: '#305080',
      start: [-0.5, 0, 0.5][i],
    }))
    const log = (seed, until) => {
      const rng = random(seed)
      const inputs = []
      for (let tick = 0; tick < until; tick += 10 + Math.floor(rng() * 60))
        for (const { id } of players)
          if (rng() < 0.5)
            inputs.push([
              tick,
              id,
              pick(rng, [0, 0, -1, 1, -0.5, 0.5]),
              pick(rng, [0, 0, -1, 1]),
              rng() < 0.15 ? 1 : 0,
            ])
      return inputs
    }
    return [
      { name: 'rush-three-riders', mode: 'rush', seed: 557856, players, ticks: 2600, inputs: log(7, 2600) },
      find(
        'rush-with-fall',
        (seed) => ({ mode: 'rush', seed: 120001, players, ticks: 1800, inputs: log(seed + 40, 1800) }),
        (o) => o.result.some((r) => r.falls > 0),
        40,
      ),
    ]
  },
}

// The pins are bit-exact for this engine's Math (see test/golden.test.mjs).
const engine = new URL('engine.json', dir)
const fingerprint = engineFingerprint()
if (existsSync(engine) && JSON.parse(readFileSync(engine, 'utf8')).fingerprint !== fingerprint && !repin)
  throw Error('This engine computes Math differently from the pins; record with the pinning Node or --repin')
if (repin || !existsSync(engine))
  writeFileSync(engine, JSON.stringify({ fingerprint, engine: 'Node ' + process.version }, null, 2) + '\n')

for (const [mode, make] of Object.entries(recipes)) {
  const file = new URL(mode + '.json', dir)
  let fixtures = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
  if (fixtures && !repin) continue
  fixtures ??= make()
  for (const f of fixtures) {
    const { expect: _, ...log } = f
    Object.assign(f, log, { expect: replay(log) })
  }
  writeFileSync(
    file,
    JSON.stringify(fixtures, null, 0).replaceAll('},{"name"', '},\n{"name"').replace(/^\[/, '[\n') + '\n',
  )
  console.log(mode, fixtures.map((f) => f.name + ' ' + f.expect.ticks + ' ' + f.expect.hash).join(', '))
}
