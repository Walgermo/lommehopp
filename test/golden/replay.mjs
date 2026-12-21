// Replays a golden input log through the same entry points the score
// verifier uses (server.mjs validate/validateCourse, rooms.mjs for Fjordrush)
// and returns pinned facts plus a bit-exact hash of the final state.
// No Node built-ins: the browser determinism harness bundles this file.
import { hashState } from '../../src/core/state-hash.js'
import { createRun, step } from '../../src/physics.js'
import { createJump, stepJump } from '../../src/jump.js'
import { createMountain, startFree, stepFree } from '../../src/freeride.js'
import { createDescent } from '../../src/wild.js'
import { jumpScore } from '../../src/jump-score.js'
import data from '../../rig-data.json' with { type: 'json' }
import { physicsRig } from '../../src/rig.js'
import { collision, fallHeight, fallPose, simulateFall } from '../../src/fall.js'
import { impactBed } from '../../src/impact.js'
import { clamp } from '../../src/physics.js'
import { raceTerrain } from '../../src/finish.js'
import { jumpField } from '../../src/jump.js'
import * as park from '../../src/park/physics.js'
import * as pond from '../../src/pond/physics.js'
import * as krasj from '../../src/krasj/physics.js'
import * as legacy from '../../src/krasj/legacy/physics.js'
import * as hytta from '../../src/krasj/hytta/physics.js'
import { createRace, stepRace } from '../../src/rush/race.js'
import { createCourse } from '../../src/rush/course.js'

const masked = { park, pond, krasj2: krasj, krasj: legacy, hytta: { ...hytta, createRun: hytta.freshRun } }

// Mirrors server.mjs validate(): a change applies from its tick, hops and the
// jump trigger last a single tick.
function ski({ mode, start = 0, seed, inputs, ticks }) {
  const jump = mode === 'jump'
  const mountain = mode === 'tur' ? createDescent(seed) : mode === 'fri' ? createMountain(seed) : undefined
  const advance = mountain ? stepFree : jump ? stepJump : step
  const run = mountain ? startFree(start, mountain) : jump ? createJump(start) : createRun(start)
  const max = ticks ?? (mountain ? 12000 : jump ? 3600 : 7200)
  let cursor = 0,
    direction = 0
  for (let tick = 0; tick < max && run.status === 'running'; tick++) {
    if (inputs[cursor]?.[0] === tick) direction = inputs[cursor++][1]
    advance(run, direction, mountain)
    if (!jump && direction >= 11) direction -= 16
    if (direction === 2) direction = 0
  }
  return { run, mountain }
}

// Mirrors server.mjs validateCourse(): one held mask per tick.
function course({ mode, inputs }) {
  const physics = masked[mode]
  const run = physics.createRun()
  const max = physics.MAX_TICKS ?? 60 * physics.HZ
  let mask = 0,
    cursor = 0
  while (run.tick < max && !run.done) {
    if (inputs[cursor]?.[0] === run.tick) mask = inputs[cursor++][1]
    physics.step(run, mask)
  }
  return run
}

// Mirrors rooms.mjs: inputs persist per rider, a jump press is consumed by one step.
function rush({ seed, players, inputs, ticks }) {
  const race = createRace(createCourse(seed), players)
  const held = new Map()
  let cursor = 0
  while (race.tick < ticks && race.riders.some((r) => !r.dnf && r.finish === null)) {
    while (inputs[cursor]?.[0] === race.tick) {
      const [, id, steer, tilt, jump] = inputs[cursor++]
      held.set(id, { steer, tilt, jump: !!jump })
    }
    stepRace(race, held)
    for (const input of held.values()) input.jump = false
  }
  return race
}

// Fixtures are JSON, so compare in JSON form (undefined fields drop out).
export const replay = (fixture) => JSON.parse(JSON.stringify(simulate(fixture)))

function simulate(fixture) {
  const { mode } = fixture
  if (mode === 'rush') {
    const race = rush(fixture)
    return {
      ticks: race.tick,
      result: race.riders.map((r) => ({
        id: r.id,
        finish: r.finish,
        s: r.s,
        dnf: !!r.dnf,
        falls: r.stats.fall,
      })),
      hash: hashState({ time: race.time, riders: race.riders, slides: race.slides, tumbles: race.tumbles }),
    }
  }
  if (masked[mode]) {
    const run = course(fixture)
    const { score, distance, hits, success, crash } = run
    const crashes = run.results?.filter((x) => x.crash).length
    return {
      ticks: run.tick,
      result: { score, distance, hits, success, crash, crashes },
      hash: hashState(run),
    }
  }
  const { run, mountain } = ski(fixture)
  const result = { status: run.status, reason: run.reason, ms: run.ms, s: run.s }
  if (mode === 'jump')
    Object.assign(result, { cm: run.cm, points: run.status === 'finished' ? jumpScore(run).total : null })
  if (mountain) result.points = run.points
  const out = { ticks: run.tick, result, hash: hashState(run) }
  if (fixture.fall) Object.assign(out, fall(run, fixture.fall, mountain))
  return out
}

// Same steps as fall-score.mjs replayFall(), which only returns the score;
// the golden test also pins the settled ragdoll and checks both scores agree.
function fall(run, model, mountain) {
  const terrain = run.jump ? jumpField : (mountain ?? raceTerrain)
  terrain.focus?.(run.x, run.s)
  const contact = collision(run, terrain)
  if (!contact?.dynamic) return { fall: null }
  const id = model === 'modern' ? 'hopper' : ['gold', 'nineties'].includes(model) ? 'retro' : model
  const rig = physicsRig(data[id])
  const { x, s, yaw, pitch, roll, lean, snowRoll = 0, air, tick, shock } = run
  rig.root.position.set(x, fallHeight(run), -s)
  rig.root.rotation.set(pitch, -yaw, roll + snowRoll * 0.31, 'YXZ')
  rig.pose(lean - snowRoll * 1.75, clamp(air * 1.6), tick / 120, shock)
  const bed = impactBed(terrain)
  bed.reset(x, -s)
  const sim = simulateFall(fallPose(rig), contact, run, terrain, bed)
  let steps = 0
  for (; steps < 1200 && !sim.settled; steps++) {
    sim.step()
    bed.step(sim.by)
  }
  const bodies = Object.fromEntries(
    Object.entries(sim.by).map(([k, p]) => [k, [p.pos.x, p.pos.y, p.pos.z, p.v.x, p.v.y, p.v.z]]),
  )
  return { fall: sim.score(), fallSteps: steps, fallHash: hashState(bodies) }
}

// Engine-tolerant comparison: every integer, string and boolean must match
// (ticks, times, scores, outcomes); fractional numbers within 1e-6 relative.
// State hashes are left out. Used when the engine's Math differs from the one
// the pins were made on (see engineFingerprint()).
export function scoreDifferences(got, expect, path = '') {
  if (typeof expect === 'number' && typeof got === 'number') {
    if (Number.isInteger(expect) && Number.isInteger(got)) return got === expect ? [] : [path]
    return Math.abs(got - expect) <= 1e-6 * Math.max(1, Math.abs(expect)) ? [] : [path]
  }
  if (expect && got && typeof expect === 'object' && typeof got === 'object')
    return [...new Set([...Object.keys(expect), ...Object.keys(got)])]
      .filter((k) => !/hash$/i.test(k))
      .flatMap((k) => scoreDifferences(got[k], expect[k], path + '/' + k))
  return got === expect ? [] : [path]
}

// Last-bit behaviour of the transcendental functions the simulations call.
// Two engines with the same fingerprint replay the golden logs identically.
export function engineFingerprint() {
  const samples = []
  for (let i = 1; i <= 64; i++) {
    const x = i * 0.7390851332151607 - 20
    samples.push(
      Math.sin(x),
      Math.cos(x),
      Math.exp(x / 7),
      Math.tanh(x / 9),
      Math.atan(x),
      Math.atan2(x, 3 - i / 9),
    )
    samples.push(Math.hypot(x, i, 0.3), Math.acos(Math.cos(x)), Math.abs(x) ** 3, Math.abs(x) ** 0.8)
  }
  return hashState(samples)
}
