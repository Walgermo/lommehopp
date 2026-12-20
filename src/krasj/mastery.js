// Local goals observe the replayable simulation. No extra action bit or points
// enter a ranked ticket, a multiplayer room or an archived film.
import { storage } from '../storage.js'
import { OBJECTS } from './layout.js'
import { HZ, MAX_TICKS } from './physics.js'
import { encodeRun, decodeRun } from './run.js'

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

// The root can be the window that launched the cart. Follow only impacts
// that actually won the race to the next prop, never a scheduled launch.
function launched(source, hit) {
  return (
    hit.secondary &&
    source?.root === hit.root &&
    source.launches.some((edge) => edge.id === hit.id && edge.tick === hit.tick)
  )
}

function grand(goal, hit) {
  if (hit.kind === 'cart' && !goal.cart) goal.cart = hit
  if (hit.kind === 'rack' && launched(goal.cart, hit)) goal.rack = hit
  if (hit.kind === 'table') {
    if (launched(goal.cart, hit)) return 'table'
    goal.blocked = OBJECTS[hit.root].kind
  }
  if (hit.kind === 'crate' && launched(goal.rack, hit)) return 'bank'
}

export function shotHint(goal, zone) {
  if (goal.trick === 'bank') return 'Vogn → stativ → kasse!'
  if (goal.trick === 'table') return 'Vogn → bord!'
  if (goal.trick === 'tower') return 'Stokk → tårn!'
  if (goal.lowCombo) return 'Treffene satt. Hold ×4 helt ut!'
  if (zone === 'mill')
    return goal.log ? 'Stokken bommet. Sikt midt på tårnet.' : 'Treff stokken foran tårnet.'
  if (zone !== 'hotel') return 'Velg sagbruket eller Grand før torget.'
  if (!goal.cart) return 'Bom på vogna. Sikt på midtvinduet.'
  if (goal.rack) return 'Stativet bommet på kassa.'
  if (goal.blocked === 'rack') return 'Stativet tok bordet. Treff vogna først.'
  if (goal.blocked) return 'Bordet gikk først. Prøv via stativet.'
  return 'Vogna bommet. Sikt litt til venstre på vogna.'
}

// Store one compact, local approach per rider. Loading a pin only ever
// starts unranked practice, irrespective of the current signed ticket.
const pinKey = (name) => key(name, 'practice')
export function pinShot(name, inputs, retry, zone) {
  if (!name || retry.kind !== 'shot') return
  const film = encodeRun(inputs.filter(([tick]) => tick < retry.tick))
  storage.setItem(pinKey(name), JSON.stringify([zone, retry.tick, film]))
}
export function pinnedShot(name) {
  try {
    const [zone, tick, film] = JSON.parse(storage.getItem(pinKey(name)) || '[]')
    if (
      !['mill', 'hotel', ''].includes(zone) ||
      !Number.isInteger(tick) ||
      tick <= 0 ||
      tick + 2 * HZ >= MAX_TICKS
    )
      return null
    const decoded = typeof film === 'string' && decodeRun(film)
    if (!decoded || decoded.legacy) return null
    return { zone, inputs: decoded.inputs, retry: { kind: 'shot', tick, target: tick + 2 * HZ } }
  } catch {
    return null
  }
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
    const root = OBJECTS[hit.root]
    if (hit.secondary && root.zone === 'pier' && root.kind === 'sled' && hit.kind === 'fish') goal.crates++
    if (!goal.riskAt || goal.stars || hit.zone !== run.route[1]) continue
    let trick
    if (hit.zone === 'hotel') trick = grand(goal, hit)
    if (hit.zone === 'mill') {
      if (hit.kind === 'log') goal.log = hit
      if (hit.secondary && root.kind === 'log' && hit.kind === 'tower') trick = 'tower'
    }
    if (!trick) continue
    if (hit.multiplier !== 4) goal.lowCombo = true
    else {
      goal.trick = trick
      goal.trickAt = run.tick
      goal.stars = 3
    }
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
