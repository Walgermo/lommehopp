// Derive bronze/silver/gold targets for src/progress.js from the real physics.
// A seeded random search plus hill climbing plays each mode through the same
// replay loops the server uses. Gold is never above what a scripted log
// reached; the logs are written to test/fixtures/target-witnesses.json so a
// test can replay them. Usage: node tools/derive-targets.mjs [mode] [budget]
import { writeFileSync, readFileSync, existsSync } from 'node:fs'
import { createRun, step } from '../src/physics.js'
import { createJump, stepJump } from '../src/jump.js'
import { jumpScore } from '../src/jump-score.js'
import { createDescent, LIMIT } from '../src/wild.js'
import { startFree, stepFree } from '../src/freeride.js'
import { courses } from '../courses.mjs'

let seed = 20261221
const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
const pick = (list) => list[Math.floor(random() * list.length)]

// Each mode: alphabet of held values, a scorer from a tick log, and direction.
export const modes = {
  race: {
    higher: false,
    values: [0, -1, 1, 0, -1, 1, 4, -4, 16],
    play(log) {
      const r = createRun(0)
      let c = 0,
        d = 0
      for (let tick = 0; tick < 7200 && r.status === 'running'; tick++) {
        if (log[c]?.[0] === tick) d = log[c++][1]
        step(r, d)
        if (d >= 11) d -= 16
      }
      return r.status === 'finished' && c === log.length ? Math.round(r.ms) : null
    },
  },
  jump: {
    higher: true,
    values: [0, -1, 1, 2],
    play(log, gate = 0) {
      // As in the client: one take-off press, no pitch before it.
      const first = log.findIndex(([, d]) => d === 2)
      if (first < 0 || log.some(([, d], i) => (i < first && d) || (i > first && d === 2))) return null
      const r = createJump(gate)
      let c = 0,
        d = 0
      for (let tick = 0; tick < 3600 && r.status === 'running'; tick++) {
        if (log[c]?.[0] === tick) d = log[c++][1]
        stepJump(r, d)
        if (d === 2) d = 0
      }
      return c === log.length ? (jumpScore(r)?.total ?? null) : null
    },
  },
  tur: {
    higher: true,
    seeds: [123456, 314159, 271828, 500001, 777777],
    values: [0, -1, 1, 0, 16, 16, 20, 12],
    play(log, s = 123456) {
      const m = createDescent(s)
      const r = startFree(0, m)
      let c = 0,
        d = 0
      for (let tick = 0; tick < LIMIT && r.status === 'running'; tick++) {
        if (log[c]?.[0] === tick) d = log[c++][1]
        stepFree(r, d, m)
        if (d >= 11) d -= 16
      }
      return c === log.length ? r.points : null
    },
  },
}
for (const [id, course] of [
  ['park', 'park'],
  ['pond', 'pond'],
  ['krasj', 'krasj2'],
]) {
  const { physics, maxTicks, maxMask } = courses.get(course)
  modes[id] = {
    higher: true,
    values: Array.from({ length: maxMask + 1 }, (_, i) => i),
    play(log) {
      const r = physics.createRun()
      let c = 0,
        mask = 0
      for (let tick = 0; tick < maxTicks && !r.done; tick++) {
        if (log[c]?.[0] === tick) mask = log[c++][1]
        physics.step(r, mask)
      }
      return r.done && c === log.length ? r.score : null
    },
  }
}

// Genome: [ticks, value] segments → change log.
function toLog(genome) {
  const log = []
  let tick = 0,
    last = 0
  for (const [length, value] of genome) {
    if (value !== last) log.push([tick, value])
    last = value >= 11 ? value - 16 : value === 2 ? 0 : value
    tick += length
  }
  return log
}
const randomGenome = (mode, span) =>
  Array.from({ length: 4 + Math.floor(random() * 30) }, () => [
    1 + Math.floor(random() * span),
    pick(mode.values),
  ])
function mutate(genome, mode, span) {
  const g = genome.map((s) => [...s])
  const i = Math.floor(random() * g.length)
  const r = random()
  if (r < 0.4) g[i][1] = pick(mode.values)
  else if (r < 0.75) g[i][0] = Math.max(1, Math.round(g[i][0] * (0.5 + random())))
  else if (r < 0.9) g.splice(i, 0, [1 + Math.floor(random() * span), pick(mode.values)])
  else if (g.length > 2) g.splice(i, 1)
  return g
}

export function search(id, budget = 600, arg) {
  const mode = modes[id]
  const span = id === 'jump' ? 40 : 160
  const better = (a, b) => b == null || (a != null && (mode.higher ? a > b : a < b))
  const scores = []
  // Start the climb from doing nothing, which already finishes some modes.
  let bestGenome = [[1, 0]],
    best = mode.play(toLog(bestGenome), arg)
  if (best == null) bestGenome = null
  for (let i = 0; i < budget; i++) {
    const genome = i < budget / 2 || !bestGenome ? randomGenome(mode, span) : mutate(bestGenome, mode, span)
    const score = mode.play(toLog(genome), arg)
    if (score == null) continue
    if (i < budget / 2) scores.push(score)
    if (better(score, best)) [best, bestGenome] = [score, genome]
  }
  return { best, log: bestGenome && toLog(bestGenome), scores: scores.sort((a, b) => a - b) }
}

// Round towards the easy side so a tier never asks for more than was reached.
function nice(value, higher) {
  const unit = value >= 10000 ? 100 : value >= 1000 ? 50 : value >= 200 ? 10 : 5
  return (higher ? Math.floor : Math.ceil)(value / unit) * unit
}
const budgets = { race: 500, jump: 500, tur: 120, park: 1500, pond: 1500, krasj: 600 }
const args = { jump: [0, -3, 3, 6, -6, 9, -9], tur: [123456, 314159, 271828] }

if (import.meta.url === 'file://' + process.argv[1]) {
  const only = process.argv[2]
  const scale = Number(process.argv[3]) || 1
  const file = new URL('../test/fixtures/target-witnesses.json', import.meta.url)
  const witnesses = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  for (const id of Object.keys(modes)) {
    if (only && only !== id) continue
    const mode = modes[id]
    const runs = (args[id] ?? [undefined]).map((arg) => ({
      arg,
      ...search(id, Math.round(budgets[id] * scale), arg),
    }))
    // Several seeds: gold must be reached on every one. Several gates: the best gate counts.
    const pickRun =
      id === 'tur'
        ? (a, b) => (b.best < a.best ? b : a)
        : (a, b) => ((mode.higher ? b.best > a.best : b.best < a.best) ? b : a)
    const chosen = runs.filter((r) => r.best != null).reduce(pickRun)
    // A first-timer's level: the median random run that scored at all.
    const pool = runs.flatMap((r) => r.scores).filter((v) => v > 0)
    const median = pool.sort((a, b) => a - b)[Math.floor(pool.length / 2)]
    const easy = mode.higher ? median : Math.max(median ?? 0, mode.play([]))
    const gold = nice(chosen.best, mode.higher)
    const bronze = nice(mode.higher ? Math.min(easy, gold * 0.4) : easy * 1.04, mode.higher)
    const silver = nice((bronze + gold) / 2, mode.higher)
    witnesses[id] = { arg: chosen.arg ?? null, score: chosen.best, log: chosen.log }
    console.log(
      JSON.stringify({ id, tiers: [bronze, silver, gold], best: runs.map((r) => [r.arg, r.best]), median }),
    )
  }
  writeFileSync(file, JSON.stringify(witnesses) + '\n')
}
