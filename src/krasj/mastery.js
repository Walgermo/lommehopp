// Local goals observe the replayable simulation. No extra action bit or points
// enter a ranked ticket, a multiplayer room or an archived film.
import { storage } from '../storage.js'
import { OBJECTS } from './layout.js'
import { HZ } from './physics.js'

// Local side contest only. The bell defends its classic best against the
// matching pier route, where one sled can sweep all three fish boxes.
export const sweep = 3600
export function pierBonus(run, goal) {
  return run.route[2] === 'pier' && goal.crates === 3 ? sweep : 0
}

export const lines = ['creek', 'cafe'].flatMap((first) =>
  ['mill', 'hotel'].flatMap((second) => ['bell', 'pier'].map((finish) => [first, second, finish])),
)

export function completedLine(run) {
  if (!run.done || run.legacy) return -1
  // Passing through a checkpoint isn't a hit. Require the actual final target.
  return lines.findIndex((line) =>
    line.every(
      (zone, i) =>
        zone === run.route[i] &&
        run.events.some(
          (e) =>
            !e.secondary && e.zone === zone && (i !== 2 || e.kind === (zone === 'bell' ? 'bell' : 'sled')),
        ),
    ),
  )
}

const key = (name, index) => 'krasj2-line-' + index + '-' + name.normalize('NFKC').toLowerCase()
export function record(name, index) {
  const [raw, stars, duel] = (storage.getItem(key(name, index)) ?? '').split('/')
  const score = Number.isSafeInteger(+raw) && +raw > 0 ? +raw : 0
  return {
    score,
    duel: Number.isSafeInteger(+duel) && score && +duel >= score && +duel <= score + sweep ? +duel : score,
    stars: [1, 3].includes(+stars) ? +stars : 0,
  }
}

export function saveLine(name, run, goal) {
  const index = completedLine(run)
  if (index < 0 || goal.retry || !name) return null
  const best = record(name, index)
  const score = Math.max(run.score, best.score)
  const stars = Math.max(best.stars, goal.stars)
  const duel = Math.max(best.duel, run.score + pierBonus(run, goal))
  storage.setItem(key(name, index), [score, stars, duel].join('/'))
  return { index, score, stars, improved: score > best.score }
}

export function newGoal() {
  return { crates: 0, stars: 0, riskAt: 0, lost: 0, brokenAt: 0, shotAt: 0, count: 0, retry: null }
}

// The star is safe by default. Opt in before the first mill sled.
export const canRisk = (goal, run) =>
  goal.stars === 1 && run.s < 216 && !goal.riskAt && !goal.banked && !goal.retry

export function risk(goal, run) {
  if (!canRisk(goal, run)) return
  goal.riskAt = run.tick
  goal.stars = 0
}

export function observe(goal, run) {
  if (goal.retry?.kind === 'combo' && run.tick === goal.retry.target) {
    goal.saved = run.combo >= goal.retry.lost
  }
  if (goal.expires === run.tick && goal.combo > goal.lost) {
    goal.brokenAt = run.tick
    goal.lost = goal.combo
  }
  goal.expires = run.expires
  goal.combo = run.combo
  if (!goal.riskAt && run.multiplier === 4) goal.stars = 1
  // Record the approach to the actual targets, including complete misses.
  if (!goal.shotAt && run.s >= (run.route[1] === 'mill' ? 244 : 236)) goal.shotAt = run.tick
  for (; goal.count < run.events.length; goal.count++) {
    const hit = run.events[goal.count]
    if (!hit.secondary) continue
    const root = OBJECTS[hit.root]
    if (root.zone === 'pier' && root.kind === 'sled' && hit.kind === 'fish') goal.crates++
    if (!goal.riskAt || hit.multiplier !== 4 || hit.zone !== run.route[1]) continue
    if (root.zone !== hit.zone) continue
    if (
      (hit.zone === 'mill' && root.kind === 'log' && hit.kind === 'tower') ||
      (hit.zone === 'hotel' && root.kind === 'cart' && hit.kind === 'table')
    )
      goal.stars = 3
  }
}

export function checkpoint(run, goal) {
  const shot = goal.riskAt && !goal.stars && goal.shotAt
  const target = shot || goal.brokenAt || run.tick
  return {
    tick: Math.max(0, target - 2 * HZ),
    target,
    lost: goal.lost,
    kind: shot ? 'shot' : goal.brokenAt ? 'combo' : 'finish',
  }
}
