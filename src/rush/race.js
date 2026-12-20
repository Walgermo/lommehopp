// Fjordrush uses elapsed seconds and the same toy scale as solo. This is the room's fixed-step
// simulation. Unlike the solo mode, the course ends at a real water surface.
import { pushBySnow } from '../sluff.js'
import { KPH, METRE, DT as SKI_DT, skiBase, stepSki, createRun } from '../physics.js'
import { plateContact, rideRock } from '../contact.js'
import { beginTumble, stepTumble } from './tumble.js'
import { stepPicnic, passFruit } from './spill.js'
import { deckSupport } from './workbench.js'
import { passGlade, passSection } from './sections.js'
import { drift } from './waves.js'

const DT = 2 * SKI_DT,
  G = 9.81,
  RELEASE = 12,
  BIN = 12
const { abs, min, max, hypot, atan, atan2, round, sign } = Math
const clamp = (n, lo, hi) => min(hi, max(lo, n))
const axis = (n) => (Number.isFinite(n) ? clamp(n, -1, 1) : 0)
const active = (r) => !r.dnf && r.finish === null

export function createRace(course, players) {
  // Spread matching choices either side of the requested spot, not across
  // the whole slope. Slots alternate around the centre in joining order.
  const riders = []
  const release = course.release ?? RELEASE
  const terrain = raceTerrain(course)
  for (const { id, name, color, start } of players) {
    const wanted = axis(start) * 16
    let x = wanted
    for (let n = 1; riders.some((p) => abs(p.x - x) < 1.85); n++) {
      x = wanted + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * 2
    }
    const tilt = atan(course.height(x, 1) - course.height(x, 0))
    riders.push({
      ...createRun(x, terrain),
      id,
      name,
      color,
      x,
      s: 0,
      y: course.height(x, 0),
      v: release,
      vx: 0,
      vy: release * (course.height(x, 1) - course.height(x, 0)),
      air: 0,
      pitch: tilt,
      tilt,
      load: 1,
      fall: 0,
      draft: false,
      finish: null,
      stats: { style: 0, jump: 0, fall: 0, splash: 0, rocks: 0, speed: 0, spin: 0 },
      safeX: x,
      safeS: 0,
      flight: 0,
      bumpAt: 0,
      pressure: 0,
      combo: 0,
      lastMove: -10,
      edge: 0,
      lastEdge: 0,
      turn: 0,
    })
  }
  return {
    course,
    riders,
    slides: [],
    time: 0,
    tick: 0,
    terrain,
    tumbles: new Map(),
  }
}

function style(r, t, base) {
  r.combo = t - r.lastMove < 1.6 ? min(4, r.combo + 1) : 0
  r.lastMove = t
  const points = round(base * (1 + r.combo * 0.25))
  r.stats.style += points
  return points
}

function closeCall(r, time, base) {
  const points = style(r, time, base)
  r.closeBonus = { points, until: time + 1.25 }
}

function crash(r, impact, hit) {
  r.grind = null
  r.clearFruitAt = undefined
  r.rockTap = null
  r.glade = null
  r.fall = 2
  r.draft = false
  r.flight = r.turn = r.lastEdge = 0
  r.carveS = undefined
  r.lastMove = -10
  r.spin = 0
  r.impact = impact
  r.fallS = r.s
  r.hit = hit
}

function tumble(r, race) {
  let fall = race.tumbles.get(r.id)
  if (!fall) {
    fall = beginTumble(r, race.terrain, race.time, r.hit)
    race.tumbles.set(r.id, fall)
    r.bed = null
    r.sink = r.edgeDepth = r.throwL = r.throwR = r.resistance = 0
  }
  const onSlope = r.s < race.course.length
  stepTumble(r, fall, race.terrain)
  // Once the body leaves the shore, hand over to the ice/water sweep.
  if (onSlope && r.s >= race.course.length) {
    r.v = max(4, r.v)
    r.air = max(0.01, r.y)
  }
  finishFallStep(r, race)
}

function clearTumble(r, race) {
  race.tumbles.delete(r.id)
  r.joints = undefined
  r.touch = 0
  r.hit = undefined
}

function finishFallStep(r, race) {
  r.stats.spin = max(r.stats.spin, round(r.spin))
  r.stats.fall = max(
    r.stats.fall,
    round(r.impact * 6 + r.spin * 0.17 + max(0, r.s - r.fallS) * 4 + r.air * 10),
  )
  r.fall = r.fall <= DT + 1e-8 ? 0 : r.fall - DT
  if (!r.fall) {
    if (r.s >= race.course.length) r.fall = DT
    else {
      clearTumble(r, race)
      recover(r, race)
    }
  }
}

// All pair impulses precede terrain integration. Neither runner can move
// through the other just because their input packet arrived a tick earlier.
function interact(a, b, t) {
  if (a.fall || b.fall || a.s > b.s + 9 || b.s > a.s + 9) return
  const dx = a.x - b.x,
    ds = a.s - b.s
  if (abs(dx) < 1.4 && abs(ds) > 1.25 && abs(a.air - b.air) < 1.2 && min(a.v, b.v) > 6) {
    const chaser = ds < 0 ? a : b
    chaser.draft = true
  }
  if (t < a.bumpAt || t < b.bumpAt || abs(a.y - b.y) > 1.35) return
  if (hypot(dx, ds) > 0.99) {
    // Only the rider crossing from behind earns style. Exclude the grid,
    // respawns, contact cooldown and repeated position swaps at equal speed.
    const [passer, other] = ds >= 0 ? [a, b] : [b, a]
    if (
      abs(dx) > 1 &&
      abs(dx) < 2 &&
      min(a.s, b.s) > 15 &&
      passer.beforeS < other.beforeS &&
      passer.v > other.v + 1 &&
      t >= (passer.nextPass ?? 0)
    ) {
      closeCall(passer, t, 125 - (abs(dx) - 1) * 60)
      passer.nextPass = t + 2
    }
    return
  }
  const d = hypot(dx, ds),
    nx = d ? dx / d : 1,
    ns = d ? ds / d : 0
  const closing = (b.vx - a.vx) * nx + (b.v - a.v) * ns
  if (closing < 0) return
  const pulse = 1.2 + 0.58 * closing
  a.vx += nx * pulse
  b.vx -= nx * pulse
  a.v += ns * pulse
  b.v -= ns * pulse
  a.bumpAt = b.bumpAt = t + 0.6
  if (closing > 8) {
    crash(a, closing)
    crash(b, closing)
  }
}

function advanceSnow(race) {
  for (let i = race.slides.length - 1; i >= 0; i--) {
    const f = race.slides[i]
    f.s += f.v * DT
    f.r = min(6.5, f.r + 1.5 * DT)
    if (f.s > f.end) race.slides.splice(i, 1)
  }
}

function snowPressure(r, race) {
  r.pressure = max(0, r.pressure - 0.75 * DT)
  for (const f of race.slides) {
    // The owner already exchanges momentum with individual grains in pushBySnow.
    if (f.owner === r.id) continue
    const gap = hypot(r.x - f.x, r.s - f.s)
    if (gap > f.r) continue
    const load = 1 - gap / f.r
    r.vx += (f.x - r.x) * load * 2 * DT
    r.v += (f.v - r.v) * load * DT
    r.pressure += DT * load * 4
    if (r.pressure > 1) {
      crash(r, 9 + r.v * 0.25)
      break
    }
  }
}

// Support is discontinuous at the lip. The shovel may overhang the
// water, but it cannot sample the submerged bed or the side of a cabin.
function raceTerrain(course) {
  const { length, surface } = course
  // One set of colliders for ski edges, moving snow and articulated falls.
  const bins = [],
    obstacles = []
  for (const source of course.obstacles) {
    const { x, s, type, r, h } = source
    if (type === 'dock') continue
    const collider = [x, s, type, r, type === 'rock' ? (h + 0.16) / 0.92 : h]
    obstacles.push(collider)
    const obstacle = { ...source, collider }
    for (let i = Math.floor((s - r - 2) / BIN); i <= Math.floor((s + r + 2) / BIN); i++) {
      ;(bins[i] ??= []).push(obstacle)
    }
  }
  const shore = (x, s) =>
    s <= length
      ? course.height(x, s)
      : course.height(x, length) + (s - length) * (course.height(x, length) - course.height(x, length - 1))
  const height = (x, s) => (s < length ? course.height(x, s) : (course.iceY ?? 0))
  return {
    bins,
    tailwind: course.tailwind,
    obstacles,
    height,
    length,
    slope: (x, s) =>
      s >= length
        ? [0, 0]
        : [
            (height(x + 0.1, s) - height(x - 0.1, s)) * 5,
            (course.height(x, min(length, s + 0.1)) - height(x, s - 0.1)) / (0.1 + min(0.1, length - s)),
          ],
    powder: (x, s) => Number(surface(x, s) === 'powder'),
    bankDepth: course.bankDepth,
    ice(x, s) {
      if (s >= length) return 1
      const type = surface(x, s)
      // Groomed blue ice still lets a loaded edge bite before a moving gate.
      if (type === 'ice') return 0.72
      return Number(type === 'dock')
    },
    // Less drag in the sheltered channel. A carved exit carries a tuck
    // for 85 units, fading out over the next 50 or as the ski leaves the bank.
    windDrag(r) {
      const cover = r.glade ? 1 : course.shelter?.(r.x, r.s)
      if (!cover || r.air >= 1.2) return 1
      const tuck = r.carveS == null ? 0 : clamp((r.carveS + 135 - r.s) / 50, 0, 1)
      return 1 - (0.22 + 0.28 * tuck) * cover * clamp((1.2 - r.air) / 0.8, 0, 1)
    },
    alpine: true,
    shoots: [],
    variedSnow: course.seed != null,
    support(r, x, s) {
      if (s >= length) {
        // During the prediction pass the new height has yet to be integrated.
        const shelf = s < course.iceEdge?.(x) || (s === r.s && crossedIce(r, course, SKI_DT))
        return { base: shelf ? course.iceY : 0, hx: 0, hs: 0, unsupported: !shelf }
      }
      const nearby = bins[Math.floor(s / BIN)]
      if (nearby)
        for (const o of nearby) {
          if (o.type !== 'cabin' || max(abs(x - o.x), abs(s - o.s)) > o.r) continue
          const top = course.roof(o, s)
          if (r.y >= top - 0.4) return { base: top, hx: 0, hs: sign(o.s - s) * 0.5, roof: true }
        }
      const snow = skiBase(x, s, r.yaw, r.pitch, s > length - 1 ? shore : height)
      const deck = deckSupport(course.decks, x, s, r.y, r, SKI_DT)
      return deck && deck.base >= snow.base ? deck : snow
    },
  }
}

// A fast descent can hit the ice and pass the jagged edge in a single step.
// Test the point at which the free trajectory crosses the top of the shelf.
function crossedIce(r, course, dt) {
  if (!course.iceEdge || r.vy >= 0 || r.y > course.iceY) return false
  const back = (course.iceY - r.y) / -r.vy
  if (back > dt) return false
  const s = r.s - back * r.v
  return s >= course.length && s < course.iceEdge(r.x - back * r.vx)
}

// Approximate planing support relative to weight, using both skis' wetted
// area. The upturned tips contribute incidence even with level bindings.
// Area, lift and drag are tuned for the game's skier, not a towed boat.
function skiLift(r) {
  const lift = clamp(0.1 + 0.86 * r.pitch, 0, 0.19) * max(0, 1 - 1.5 * abs(r.roll))
  return (0.5 * 1000 * 0.12 * lift * r.v * r.v) / (76 * G)
}

function skimStep(r, course, steer, trim, dt) {
  r.lean += (steer - r.lean) * 5 * dt
  r.roll = -0.25 * r.lean
  r.pitch += (0.055 + 0.13 * trim - r.pitch) * 7 * dt
  r.tilt = r.pitch
  // No tow. Drag bleeds off speed, and edging costs extra energy.
  r.v = max(0, r.v - dt * (1.5 + (0.04 + 0.025 * abs(r.lean)) * r.v * r.v))
  r.vx += (4 * r.lean - r.vx) * 2 * dt
  r.s += r.v * dt
  const nextX = clamp(r.x + r.vx * dt, -course.width, course.width)
  if (r.s < course.iceEdge?.(nextX)) r.vx = 0
  else r.x = nextX
  r.yaw = atan2(r.vx, max(1, r.v))
  r.load = min(1, skiLift(r))
  r.vy -= (1 - r.load) * G * dt
  r.y += r.vy * dt
}

function waterContact(r, race, beforeX, beforeY, beforeS, start, dt, speed) {
  const { course } = race
  if (r.s < course.length || r.y > 0) return false
  const shore = beforeS < course.length ? (course.length - beforeS) / (r.s - beforeS) : 0
  const u = max(shore, beforeY > 0 ? beforeY / (beforeY - r.y) : 0)
  const x = beforeX + (r.x - beforeX) * u
  const s = beforeS + (r.s - beforeS) * u
  if (s < course.iceEdge?.(x)) return false
  if (!r.skim && !r.fall && r.vy > -min(4, 0.2 * r.v) && r.pitch < 0.32 && skiLift(r) >= 1) {
    // A glancing entry leaves the boots just above mean water level.
    r.skim = s
    r.x = x
    r.s = s
    r.y = 0.035
    r.air = r.vy = r.sink = r.flight = 0
    r.draft = false
    skimStep(r, course, r.lean, 0, (1 - u) * dt)
    return false
  }
  if (r.skim) r.wake = min(10, s - r.skim)
  r.skim = 0
  if (r.fall) clearTumble(r, race)
  r.finish = (start + u * dt) * 1000
  r.finishX = r.x = x
  r.finishS = r.s = s
  r.stats.splash = round((speed * 5 + abs(r.vy) * 6) * (r.fall ? 1.35 : 1))
  r.y = r.vy = r.air = 0
  r.draft = false
  return true
}

// A fallen body keeps sliding across the ice. Keep the swept finish clock
// even after the joints settle, so a fall cannot strand a racer offshore.
function slideOnIce(r, race) {
  const { course } = race
  const { s, x, y } = r
  if (!r.air) {
    r.v *= 0.998
    r.vx *= 0.995
  }
  r.v = max(4, r.v)
  r.x = clamp(x + r.vx * DT, -course.width, course.width)
  r.s += r.v * DT
  r.y += (r.vy - 0.5 * G * DT) * DT
  r.vy -= G * DT
  if ((r.s < course.iceEdge?.(r.x) || crossedIce(r, course, DT)) && r.y <= course.iceY) {
    r.y = course.iceY
    r.vy = 0
  }
  r.air = max(0, r.y - (r.s < course.iceEdge?.(r.x) ? course.iceY : 0))
  if (!waterContact(r, race, x, y, s, race.time, DT, hypot(r.v, r.vx, r.vy))) tumble(r, race)
}

function hazards(r, race, beforeS, beforeY, speed) {
  const { course, time } = race
  const nearby = race.terrain.bins[Math.floor(r.s / BIN)]
  if (!nearby) return
  for (const o of nearby) {
    const dx = r.x - o.x,
      ds = r.s - o.s
    if (abs(ds) > o.r + 1.6 || abs(dx) > o.r + 1.6) continue
    if (o.type === 'rock' || o.type === 'pine' || o.type === 'flask' || o.type === 'mug') {
      const hit = plateContact(r, { height: course.height, obstacles: [o.collider] })
      if (hit) {
        if (rideRock(r, hit, beforeY)) continue
        if (o.type === 'rock') r.stats.rocks++
        crash(r, speed, hit)
        return
      }
      const gap = hypot(dx, ds) - o.r - 0.3
      if (beforeS < o.s && ds >= 0 && gap > 0 && gap < 1 && r.air < o.h + 0.5)
        closeCall(r, time, 80 - gap * 45)
      continue
    }
    if (o.type === 'cabin') {
      if (max(abs(dx), abs(ds)) > o.r || r.support.roof) continue
    } else if (abs(dx) > o.r + 0.3 || abs(ds) > 0.65 || r.y > course.height(o.x, o.s) + o.h) continue
    crash(r, speed, { hit: o.collider, nx: 0, ny: 0, nz: 1, x: r.x, y: r.y, z: -r.s })
    return
  }
}

function move(r, input, race) {
  const { course, time, terrain } = race
  if (!r.air && !r.fall && r.s < course.length) snowPressure(r, race)
  if (r.fall) return r.s >= course.length ? slideOnIce(r, race) : tumble(r, race)
  // Two steps per 60 Hz network tick. An input edge is consumed exactly once.
  const steer = axis(input?.steer),
    trim = axis(input?.tilt)
  r.support ??= terrain.support(r, r.x, r.s)
  for (let i = 0; i < 2; i++) {
    const { x, y, s, flight } = r
    if (r.skim) {
      skimStep(r, course, steer, trim, SKI_DT)
      if (waterContact(r, race, x, y, s, time + i * SKI_DT, SKI_DT, hypot(r.v, r.vx))) return
      continue
    }
    const speed = stepSki(r, terrain, steer, trim, i === 0 && input?.jump)
    r.tilt = r.pitch
    r.stats.speed = round(r.top * KPH)
    if (abs(r.x) > course.width) {
      r.x = sign(r.x) * course.width
      r.vx *= -0.45
      r.support = terrain.support(r, r.x, r.s)
    }
    if (r.s >= course.length) {
      if (waterContact(r, race, x, y, s, time + i * SKI_DT, SKI_DT, speed)) return
      if (r.skim) continue
      r.v = max(4, r.v)
    } else {
      hazards(r, race, s, y, speed)
      if (r.fall) return tumble(r, race)
      const fruit = passFruit(r, race, i)
      if (fruit) {
        const at = time + (i + 1) * SKI_DT
        const points = fruit === 'miss' ? style(r, at, 75) : 0
        r.event = { kind: 'fruit', fruit, time: at, points }
        if (fruit === 'crash') {
          crash(r, speed, r.fruitHit)
          r.fruitHit = undefined
          return tumble(r, race)
        }
      }
      passSection(r, course, s, time + (i + 1) * SKI_DT)
      passGlade(r, course, s, time + (i + 1) * SKI_DT)
      if (r.rockTap) r.tilt = r.pitch
      if (r.rockTap?.tick === r.tick) {
        const { x, y, z } = r.rockTap
        r.rockGlide = { time: time + (i + 1) * SKI_DT, x, y, z }
        if (flight > 2) r.stats.jump = max(r.stats.jump, round(flight * 100) / 100)
      }
      const deck = r.support.deck
      if (deck?.rail && !r.air && r.load > 0) {
        if (r.grind !== deck) {
          r.grind = deck
          r.grindStart = r.s
        }
        r.grindCm = Math.floor((r.s - r.grindStart) * hypot(1, r.support.hs) * METRE * 100)
        if (r.grindCm >= 64 && (r.lastGrind ?? 0) < deck.s) {
          const points = style(r, time, 160)
          r.lastGrind = deck.s
          r.event = { kind: 'grind', time: time + (i + 1) * SKI_DT, points }
        }
      } else r.grind = null
      if (!deck && !r.support.roof) {
        pushBySnow(r, terrain, flight)
        if (r.slide?.tick === r.tick) {
          race.slides.push({ owner: r.id, x: r.x, s: r.s - 4, r: 1.2, v: max(20, r.v + 1.5), end: r.s + 96 })
        }
        if (r.swept) {
          crash(r, 9 + r.v * 0.25)
          return tumble(r, race)
        }
      }
    }
    if (r.air) continue
    if (flight > 2) {
      r.stats.jump = max(r.stats.jump, round(flight * 100) / 100)
      style(r, time, flight * (r.touchdown < 0.45 ? 9 : 5))
    }
    if (r.s < course.length && !r.support.roof && !r.support.deck && r.s - r.safeS > 1.8) {
      r.safeX = r.x
      r.safeS = r.s
    }
    const side = sign(r.lean)
    if (side !== r.edge) {
      r.turn = 0
      r.edge = side
    }
    if (abs(r.lean) > 0.2 && r.vx * side > 0) r.turn += abs(r.vx) * SKI_DT
    if (r.turn > 3 && side !== r.lastEdge) {
      // Alternating edges, actual lateral travel and a downhill cooldown
      // prevent tapping left/right in place from chaining the exit bonus.
      if (r.v > 15 && !r.deep && course.shelter?.(r.x, r.s) > 0.25 && r.s - (r.carveS ?? 0) >= 75) {
        const points = style(r, time, 180)
        if (!r.closeBonus) r.closeBonus = { points, until: time + 1.25, carve: true }
        r.carveS = r.s
      } else style(r, time, 50)
      r.lastEdge = side
    }
  }
}

// Keep the last safe distance, moving sideways only when the same obstacle
// would instantly knock the player down a second time.
function recover(r, race) {
  const { course } = race
  const clearance = max(5, r.fallS - r.safeS + 2)
  r.s = r.safeS
  // Solo sector links v3 use the groomed edge after a powder fall.
  // Keep the downhill position and the full two-second time cost. Rooms
  // and old challenge tapes retain their exact original restart point.
  if (race.packedRecovery) {
    const centre = course.line(r.s)
    r.safeX = clamp(r.safeX, centre - 3, centre + 3)
  }
  r.x = r.safeX
  const ahead = course.obstacles
  for (let i = 0; i <= course.width * 2; i++) {
    const x = r.safeX + (i % 2 ? 1 : -1) * Math.ceil(i / 2)
    if (abs(x) > course.width) continue
    if (
      ahead.every(
        (o) =>
          o.type === 'dock' || abs(o.x - x) > o.r + 1 || o.s - r.s > o.r + clearance || o.s - r.s < -o.r - 1,
      )
    ) {
      r.x = x
      break
    }
  }
  r.y = course.height(r.x, r.s)
  r.v = max(RELEASE, min(course.release ?? 16, r.impact * 0.6))
  r.lean = r.vx = r.air = r.pressure = 0
  r.vy = r.v * (course.height(r.x, min(course.length, r.s + 1)) - r.y)
  r.tilt = r.pitch = atan2(r.vy, r.v)
  r.bumpAt = race.time + 1.5
  r.safeX = r.x
  r.yaw = r.roll = r.shock = r.bank = r.trim = 0
  r.load = 1
  r.trimRate = r.bankRate = r.touchdown = 0
  r.snowLoad = r.snowRoll = r.snowSpin = r.burial = 0
  r.slide = r.snowTrail = null
  r.swept = false
  r.support = null
}

export function stepRace(race, inputs) {
  const { riders } = race
  advanceSnow(race)
  stepPicnic(race)
  for (const r of riders) {
    r.draft = false
    if (r.event && race.time - r.event.time > 0.85) r.event = null
    if (r.rockGlide && race.time - r.rockGlide.time > 0.2) r.rockGlide = null
    if (r.closeBonus?.until <= race.time) r.closeBonus = null
  }
  for (let i = 0; i < riders.length; i++) {
    const a = riders[i]
    if (!active(a)) continue
    for (let j = i + 1; j < riders.length; j++) {
      const b = riders[j]
      if (active(b)) interact(a, b, race.time)
    }
  }
  for (const r of riders) {
    r.beforeS = r.s
    if (active(r)) move(r, inputs.get(r.id), race)
    else if (r.finish !== null) {
      // Water drag arrests the jumper quickly. Keep the post-finish
      // position consistent with clients even if the race clock stops.
      r.s = r.finishS + drift(r, race.time + DT - r.finish / 1000)
      r.v *= 0.875
      r.vx *= 0.875
    }
  }
  race.time = ++race.tick * DT
}
