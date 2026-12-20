// Metres, seconds, world z = -s. The client and the score verifier consume
// exactly one five-bit input per tick. No clocks or rendering dependencies.
export const HZ = 120,
  DT = 1 / HZ
export const lips = Object.freeze([48, 144, 252])
export const length = 356
export const popWindow = 0.35
export const grabTicks = 24
const ramps = [18, 21, 23],
  rises = [4, 5.6, 7]
const grade = -0.18,
  gravity = 9.81,
  tau = 2 * Math.PI
const { abs, atan, max, min, round } = Math
const smooth = (t) => t * t * (3 - 2 * t)

// Concave approach with a sharp takeoff edge and a rounded back.
function profile(s, derivative) {
  const base = derivative ? grade : grade * s
  for (let i = 0; i < lips.length; i++) {
    const d = s - lips[i],
      width = ramps[i]
    if (abs(d) > width) continue
    if (d <= 0) {
      const x = 1 + d / width
      return base + rises[i] * (derivative ? (2 * x) / width : x * x)
    }
    const t = d / width
    return base + rises[i] * (derivative ? (-6 * t * (1 - t)) / width : 1 - smooth(t))
  }
  return base
}

export const height = (s) => profile(s, false)
export const slope = (s) => profile(s, true)

export function createRun() {
  return {
    s: 0,
    y: height(0),
    v: 13,
    vy: grade * 13,
    pitch: atan(grade),
    yaw: 0,
    tick: 0,
    air: 0,
    crash: 0,
    score: 0,
    combo: 1,
    done: false,
    results: [],
    pending: 0,
    preview: 0,
    grade: '',
    grab: 0,
    grabHeld: 0,
    grabbed: false,
    trick: '',
    flight: 0,
    pop: false,
    ready: false,
    unsafe: false,
    flips: 0,
    spins: 0,
    left: 0,
    right: 0,
    firstSpin: 0,
    flipRelease: 0,
    spinRelease: 0,
    landedAt: -HZ,
    landings: [],
    pitchError: 0,
    yawError: 0,
    launchTilt: 0,
    lastMask: 0,
    popAt: -HZ,
    flipRate: 0,
    spinRate: 0,
    basePitch: 0,
    baseYaw: 0,
  }
}

export function step(r, mask) {
  if (r.done) return
  r.tick++
  if (mask & 16 && !(r.lastMask & 16)) r.popAt = r.tick
  r.lastMask = mask
  if (r.air) {
    r.s += r.v * DT
    fly(r, mask, DT)
  } else ski(r)
  r.done = r.s >= length
}

const tumbleTime = 1.1
function ski(r) {
  const i = r.results.length,
    lip = lips[i]
  // A paced run-in gives every player the same airtime after a recovery.
  r.v = min(16 + min(i, 2) * 2, r.v + 1.45 * DT)
  r.s = min(length, r.s + r.v * DT)
  if (i < lips.length && r.s > lip) {
    r.pop = r.tick - r.popAt <= popWindow * HZ
    r.vy = slope(lip) * r.v + (r.pop ? 1.85 : 0)
    r.launchTilt = atan(slope(lip))
    // Resolve the fraction of this tick after crossing the lip.
    r.y = height(lip)
    fly(r, 0, (r.s - lip) / r.v)
    return
  }
  r.y = height(r.s)
  r.vy = slope(r.s) * r.v
  if (r.crash > 0) {
    const contact = r.landings.at(-1)
    contact.skid = r.s - contact.s
    r.crash = max(0, r.crash - DT)
  }
  const rest = r.crash ? (r.crash / tumbleTime) ** 2 : max(0, 1 - (r.tick - r.landedAt) / 20) ** 2
  r.pitch = r.basePitch + atan(slope(r.s)) + r.pitchError * rest
  r.yaw = r.baseYaw + r.yawError * rest
}

const assist = 0.235
// Half turns land switch. Give them a narrower catch so a quarter turn
// doesn't automatically turn into a safe landing as rotation slows.
const nearestSpin = (turns) => round(turns * 2) / 2
const aligned = (turns, target) => abs(turns - target) <= (Number.isInteger(target) ? assist : 0.145)
const switchBonus = 20
function rotate(turns, rate, direction, limit, target = round(turns)) {
  if (direction) return rate + (direction * limit - rate) * 0.13
  // Opening up arrests the rotation, then gently guides the skis flat.
  if (aligned(turns, target)) {
    const correction = max(-limit, min(limit, (target - turns) * 13))
    return rate + (correction - rate) * 0.35
  }
  return rate * 0.85
}

const falls = (error, rate) => error > 0.145 || (error > 0.085 && rate > 0.9)

// Being in the assist cone does not guarantee time to settle. Project a
// hands-off landing with exactly the same angular damping and contact tick.
// Stop once settled so long flights don't resimulate hundreds of ticks.
const grades = ['Fall', 'Ustø', 'Stødig', 'Perfekt']
const factors = [0, 0.6, 1, 1.25]
function gradeLanding(r, flips, spins, tolerance, error, rate) {
  if (falls(error, rate)) return 0
  const release = max(abs(flips - r.flipRelease), abs(spins - r.spinRelease) / tolerance)
  if (release <= 0.135 && error < 0.022 && rate < 0.24) return 3
  if (release <= 0.205 && error < 0.078 && rate < 0.75) return 2
  return 1
}

function projectGrade(r, flips, spins) {
  let { s, y, vy, flips: pitch, spins: yaw, flipRate, spinRate } = r
  const tolerance = Math.cos(r.baseYaw + tau * spins) < 0 ? 0.8 : 1
  while (true) {
    flipRate = rotate(pitch, flipRate, 0, 1.04)
    spinRate = rotate(yaw, spinRate, 0, 1.28, nearestSpin(yaw))
    pitch += flipRate * DT
    yaw += spinRate * DT
    const error = max(abs(flips - pitch), abs(spins - yaw) / tolerance)
    const rate = max(abs(flipRate), abs(spinRate))
    if (error < 0.022 && rate < 0.24) return gradeLanding(r, flips, spins, tolerance, error, rate)
    if (round(pitch) !== flips || nearestSpin(yaw) !== spins) return 0
    s += r.v * DT
    y += (vy - (gravity * DT) / 2) * DT
    vy -= gravity * DT
    if (y <= height(s)) return gradeLanding(r, flips, spins, tolerance, error, rate)
  }
}

function fly(r, mask, dt) {
  // A fresh press in flight tucks the toy into a knee grab. Holding the
  // takeoff button across the lip cannot earn a stamp. Rotation and points
  // stay identical for existing input logs.
  if (r.air) {
    if (!(mask & 16)) r.grabHeld = 0
    else if (r.popAt === r.tick || r.grabHeld) r.grabHeld++
    r.grab = max(0, min(1, r.grab + (r.grabHeld ? 1 : -1) / 14))
    if (r.grabHeld >= grabTicks) r.grabbed = true
  }
  r.flight += dt
  r.y += (r.vy - (gravity * dt) / 2) * dt
  r.vy -= gravity * dt
  r.air = r.y - height(r.s)

  const flip = ((mask >> 1) & 1) - (mask & 1)
  const spin = ((mask >> 2) & 1) - ((mask >> 3) & 1)
  r.flipRate = rotate(r.flips, r.flipRate, flip, 1.04)
  // Keep the first combined turn close to the flip so both buttons can
  // be released together. A sustained tuck speeds up subsequent spins.
  const tuck = smooth(max(0, min(1, (abs(r.flips) - 1) * 2)))
  const spinLimit = flip ? 1.1 + 0.34 * tuck : 1.28
  r.spinRate = rotate(r.spins, r.spinRate, spin, spinLimit, nearestSpin(r.spins))
  r.flips += r.flipRate * dt
  r.spins += r.spinRate * dt
  // Keep yaw signed for landing. Bank half-turns in each direction only
  // near a real half-turn crossing, so tapping opposite keys earns nothing.
  const delta = r.spins - (r.left - r.right)
  if (abs(delta) >= 0.44) {
    if (delta > 0) r.left += 0.5
    else r.right += 0.5
    r.firstSpin ||= Math.sign(delta)
  }
  // Grade where each key was released, before the assist levels the skis.
  if (flip) r.flipRelease = r.flips
  if (spin) r.spinRelease = r.spins
  const tilt = r.launchTilt + (atan(grade) - r.launchTilt) * smooth(min(1, r.flight / 1.25))
  r.pitch = r.basePitch + tilt + tau * r.flips
  r.yaw = r.baseYaw + tau * r.spins
  const flips = round(r.flips) || 0,
    spins = nearestSpin(r.spins) || 0
  // Include the projected landing in the live estimate, without erasing
  // the outbound turn as the skis come back through the original heading.
  const left = max(r.left, r.right + spins)
  const right = max(r.right, r.left - spins)
  const turns = left + right
  const alignedNow = Boolean(flips || turns) && aligned(r.flips, flips) && aligned(r.spins, spins)
  const projected = alignedNow ? projectGrade(r, flips, spins) : 0
  r.unsafe = alignedNow && !projected
  r.ready = projected > 0
  r.grade = grades[projected]
  r.trick = describe(flips, left, right, r.firstSpin)
  r.pending = value(r, flips, turns).points
  const bonus = projected >= 2 && Math.cos(r.baseYaw + tau * spins) < 0 ? switchBonus : 0
  r.preview = round(r.pending * factors[projected] * (1 + bonus / 100))
  if (r.air <= 0 && r.flight > 0) land(r, flips, spins, turns)
}

function describe(flips, left, right, firstSpin) {
  const prefix = ['', '', 'Dobbel ', 'Trippel '][abs(flips)]
  const flip = flips > 0 ? 'baklengs salto' : 'forlengs salto'
  const turns = [left && left * 360 + '° venstre', right && right * 360 + '° høyre']
  if (firstSpin < 0) turns.reverse()
  const text = [flips && prefix + flip, ...turns].filter(Boolean).join(' + ')
  return text ? text[0].toUpperCase() + text.slice(1) : 'Rett hopp'
}

function value(r, flips, turns) {
  if (!flips && !turns) return { points: 0, variety: false }
  const variety = r.results.some((p) => p.points) && !r.results.some((p) => p.points && p.label === r.trick)
  const base = abs(flips) * 500 + turns * 350 + (flips && turns ? 250 : 0)
  return { points: (base + (variety ? 150 : 0)) * r.combo, variety }
}

function land(r, flips, spins, turns) {
  const heading = r.baseYaw + tau * spins
  const backwards = Math.cos(heading) < 0
  // Less room for error in the blind landing. Keep the same flip timing.
  const yawTolerance = backwards ? 0.8 : 1
  const error = max(abs(flips - r.flips), abs(spins - r.spins) / yawTolerance)
  const rate = max(abs(r.flipRate), abs(r.spinRate))
  const result = gradeLanding(r, flips, spins, yawTolerance, error, rate)
  const crash = !result
  const { points: raw, variety } = value(r, flips, turns)
  const bonus = backwards && result >= 2 && raw > 0 ? switchBonus : 0
  const points = round(raw * factors[result] * (1 + bonus / 100))
  const quality = !crash && !raw ? 'Rett hopp' : grades[result]
  // A successful landing keeps its heading through the next takeoff.
  // After tumbling, recover pointing downhill.
  r.baseYaw = crash ? tau * round(heading / tau) : heading
  r.results.push(
    Object.freeze({
      points,
      quality,
      label: r.trick,
      multiplier: r.combo,
      base: raw / r.combo - (variety ? 150 : 0),
      landingFactor: factors[result],
      grabbed: r.grabbed,
      crash,
      backwards: !crash && backwards,
      switchBonus: bonus,
      flips,
      spins,
      turns,
      pop: r.pop,
      variety: variety && !crash,
    }),
  )
  r.score += points
  r.combo = points ? min(2, r.combo + 0.5) : 1
  r.crash = crash ? tumbleTime : 0
  r.basePitch += tau * (flips - (crash ? 1 : 0))
  r.pitchError = r.pitch - r.basePitch - atan(slope(r.s))
  r.yawError = r.yaw - r.baseYaw
  // Keep the normal impact before snapping velocity to the runout. The
  // contact patch and ballistic spray use the same sub-tick touchdown.
  const grade = slope(r.s)
  const closing = max(0, grade * r.v - r.vy)
  const rewind = min(DT, -r.air / max(0.001, closing))
  r.landings.push({
    s: r.s - rewind * r.v,
    time: r.tick * DT - rewind,
    v: r.v,
    impact: closing / Math.hypot(1, grade),
    crash,
    skid: 0,
  })
  r.landedAt = r.tick
  r.y = height(r.s)
  r.vy = slope(r.s) * r.v
  r.air = r.flight = r.pending = r.flips = r.spins = r.flipRate = r.spinRate = 0
  r.left = r.right = r.firstSpin = 0
  r.flipRelease = r.spinRelease = 0
  r.pop = r.ready = r.unsafe = r.grabbed = false
  r.preview = r.grab = r.grabHeld = 0
  r.grade = ''
  r.trick = ''
}
