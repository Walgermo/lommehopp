import { SECOND, METRE } from '../physics.js'
import { crossingBadge, quota, missLimit, say } from './text.js'

// Metres and seconds. Half-speed lets the little skier's real ballistic arc
// read on screen. The view converts these coordinates to the mountain scale.
const dt = 1 / 240,
  gravity = 9.81,
  damping = 4.2
const snow = (s) => -0.13 * s + 0.034 * Math.sin(0.89 * s)
const trail = (s) => 0.29 * Math.sin(s * 0.35) + 0.11 * Math.sin(s * 0.85)
const grade = (s) => 0.13 - 0.034 * 0.89 * Math.cos(0.89 * s)
const routes = [
  [-5, 4, 6, -3, -6, 3, -4, 5, -6, 4, 6, -4],
  [4, 6, -4, 3, -5, -4, 6, -5, 4, -3, 6, 4, -5],
  [-6, -4, 5, 3, -4, -6, 4, 6, -5, -3, 5, 4, -6, -4],
  [4, -3, -5, 4, 6, -4, 5, -3, -6, 4, 6, -5, 3, 6, -4],
  [-4, -6, 4, 5, -4, 3, -5, 5, 3, -6, -3, 4, -5, 6, 4, -4],
  [5, -3, -6, 4, -4, 6, 3, -4, 4, -6, -4, 5, -3, 3, 6, -5, 4, -4],
]
const needs = [8, 9, 10, 10, 11, 13]
// Six logs and six branches in Snowbound. The five-miss allowance can
// absorb a bad jump, but no longer lets a permanent tuck skip every log.
const obstacles = ['', '', '', '..D.D..D.D.D..D', '.D.JDJ.DJD.JDJDJ', 'D.J.DDJ.JD.JDJ.DJJ']
const drift = (gate, time) => gate.x + (gate.mail ? 0.36 * Math.sin(1.8 * time + gate.s) : 0)

// The pass uses the same lateral contact constraint as the skiff. Leave
// clearance for the ski edge, shoulder lean and the irregular granite cap.
// Even the closest contact falls outside the scoring radius.
export const stoneRadius = 0.18
const clearance = stoneRadius * 1.24 + 0.085
export function slidePast(r, g) {
  const ds = r.s - g.s
  if (Math.abs(ds) >= clearance) return
  const half = Math.sqrt(clearance ** 2 - ds ** 2)
  for (const x of g.rocks) {
    const dx = r.x - x
    if (Math.abs(dx) >= half) continue
    const side = Math.sign(dx) || Math.sign(g.x - x)
    r.x = x + side * half
    if (side * r.vx < 0) r.vx = 0
  }
}

function course(n) {
  const length = n < 3 ? 51 : 63
  const gates = routes[n].map((offset, i) => {
    // The pass strings two close openings together, then leaves
    // enough snow for a wide traverse to the next pair.
    const s =
      n === 2 ? 4 + 7.1 * Math.floor(i / 2) + (i % 2) * 2.05 : (length * (i + 1)) / (routes[n].length + 0.56)
    const lane = trail(s)
    const x = lane + offset * 0.1
    // The first gate after a jump leaves extra space until the skis touch down.
    const radius = n === 5 && obstacles[n][i - 1] === 'J' ? 0.33 : [0.31, 0.285, 0.235, 0.3, 0.32, 0.285][n]
    // Put the outer stone on the bank so the piste edge never traps a skier.
    const rocks =
      n === 2
        ? [-1, 1].map((side) =>
            side * offset > 0 ? lane + side * 1.18 : x + side * (radius + clearance + 0.045),
          )
        : null
    return {
      s,
      x,
      rocks,
      mail: n === 1,
      type: obstacles[n][i],
      radius,
    }
  })
  return {
    n,
    length,
    gates,
    need: needs[n],
    s: 0,
    x: 0,
    v: 1.8,
    vx: 0,
    air: 0,
    vy: 0,
    duck: 0,
    time: 0,
    index: 0,
    points: 0,
    feedback: 0,
    hit: false,
    jumpedAt: -Infinity,
    miss: '',
    firstMiss: '',
  }
}

// Aim at where the envelope will cross the path. Releasing an edge
// dissipates lateral speed exponentially, travelling vx / damping more.
function direction(r, g) {
  if (!g) return 0
  const error = drift(g, r.time + (g.s - r.s) / r.v) - r.x - r.vx / damping
  return Math.abs(error) < 0.079 ? 0 : Math.sign(error)
}
function cue(r, g) {
  if (g?.type === 'J' && (g.s - r.s) / r.v < 0.318) return '↑'
  if (g?.type === 'D' && (g.s - r.s) / r.v < 0.57) return '↓'
  return ''
}

export function create(id, _part, effects) {
  const night = id === 'forest'
  let r, assist, ready, view, sound, playing, result, badge
  async function load(canvas) {
    const [{ slopesView }, audio] = await Promise.all([import('./slopes-view.js'), import('../audio.js')])
    sound = audio
    sound.pauseMusic(true)
    view = await slopesView(canvas, night, snow, trail)
  }
  function reset(section = 0) {
    r = course((night ? 3 : 0) + section)
    assist = ready = false
    result = null
  }
  function outcome(won, reason) {
    const score = r.points + '/' + (won ? r.gates.length : r.need)
    result = {
      won,
      stats: { points: r.points },
      detail: score + ' · ' + (won ? say('Etappe fullført', 'Section complete') : reason),
    }
    return result
  }
  function step(input) {
    if (result) return result
    const g = r.gates[r.index]
    const aim = direction(r, g),
      signal = cue(r, g)
    const turn = +!!input.right - +!!input.left
    if (input.guided && turn && turn === aim) assist = true
    if (input.guided && ((g?.type === 'J' && input.action) || (g?.type === 'D' && input.down))) ready = true
    const steer = input.demo || (input.guided && assist) ? aim : turn
    const auto = input.demo || (input.guided && ready)
    const tuck = auto ? signal === '↓' : input.down
    const push = auto ? signal === '↑' : input.action
    if (push && !r.air && !tuck && r.duck < 0.6) {
      r.jumpedAt = r.time
      r.vy = 1.92
      if (playing) sound.takeoffInput({ load: 1, lean: r.vx })
    }
    r.duck += ((tuck && !r.air ? 1 : 0) - r.duck) * dt * 12
    // Gravity along the rolling trail, friction, and quadratic drag.
    if (!r.air) {
      const slope = grade(r.s)
      r.v +=
        ((gravity * (slope - 0.039)) / Math.sqrt(1 + slope * slope) -
          0.22 * r.v * r.v -
          0.052 * Math.abs(steer)) *
        dt
      r.vx += (4.1 * steer - damping * r.vx) * dt
    }
    const airborne = r.air > 0
    const altitude = snow(r.s) + r.air
    const vertical = r.air ? r.vy : r.vy - r.v * grade(r.s)
    r.s += r.v * dt
    r.x += r.vx * dt
    r.time += dt
    r.air = Math.max(0, altitude + vertical * dt - (gravity * dt * dt) / 2 - snow(r.s))
    r.vy = r.air ? vertical - gravity * dt : 0
    if (playing && airborne && !r.air) {
      // Convert closing speed normal to the trail into the ski mix's toy units.
      const slope = grade(r.s)
      const speed = SECOND / METRE
      const impact = (gravity * dt - vertical - r.v * slope) / Math.hypot(1, slope)
      sound.land({
        impact: impact * speed,
        s: r.s / METRE,
        v: r.v * speed,
        vx: r.vx * speed,
        vy: 0,
        lean: r.vx,
        hard: 0.3,
        deep: 0.1,
      })
    }
    const side = r.x - trail(r.s)
    if (Math.abs(side) > 1) {
      r.x = trail(r.s) + Math.sign(side)
      if (r.vx * side > 0) r.vx = 0
    }
    if (r.n === 2) {
      if (g) slidePast(r, g)
      if (r.index) slidePast(r, r.gates[r.index - 1])
    }
    r.feedback = Math.max(0, r.feedback - dt)
    if (g && r.s >= g.s) {
      const inside = Math.abs(r.x - drift(g, r.time)) <= g.radius
      r.hit = inside && (g.type !== 'D' || r.duck > 0.64) && (g.type !== 'J' || r.air > 0.061)
      if (r.hit) r.points++
      else {
        const early = g.type === 'J' && r.time - r.jumpedAt < 0.8 && r.vy <= 0
        r.miss = !inside
          ? say('Utenfor', 'Wide')
          : g.type === 'D'
            ? say('Dukk', 'Duck')
            : early
              ? say('For tidlig', 'Early')
              : say('For sent', 'Late')
        // Keep the first error that started a sequence of misses. Later
        // impacts can change the line and obscure the original cause.
        r.firstMiss ||= !inside
          ? say('Sikt mot midten. Slipp litt før.', 'Aim for the centre. Release a little earlier.')
          : g.type === 'D'
            ? say('Hold ↓ helt til du er under grenen.', 'Hold ↓ until the branch is behind you.')
            : early
              ? say(
                  'Du landet før stokken. Hopp litt senere.',
                  'You came down before the log. Jump a little later.',
                )
              : say('Hopp før skiene når stokken.', 'Jump before your skis reach the log.')
        // A clipped obstacle costs a point. A smaller loss of speed on
        // dense sections leaves the next takeoff within reach.
        r.v *= r.n >= 3 ? 0.94 : 0.83
      }
      r.index++
      r.feedback = 0.42
      badge = crossingBadge(r.hit, r.miss)
      assist = ready = false
      if (r.points + r.gates.length - r.index < r.need)
        return outcome(false, missLimit(r.index - r.points, r.gates.length - r.need) + ' ' + r.firstMiss)
      if (playing) effects?.gate(r.hit, r.points, r.need, g.mail, r.vx * 0.31)
    }
    if (r.s >= r.length) return outcome(r.points >= r.need)
  }
  function hud() {
    const g = r.gates[r.index],
      aim = direction(r, g)
    const score = quota(r.points, r.need)
    if (r.air > 0 && g?.type === 'J') return score + ' · ' + say('I lufta', 'Airborne')
    if (!g) return score + ' · ' + say('Mål', 'Finish')
    const signal = cue(r, g)
    const action =
      signal === '↑'
        ? say('↑ Hopp!', '↑ Jump!')
        : signal === '↓'
          ? say('↓ Hold!', '↓ Hold!')
          : g.type === 'J'
            ? say('Stokk', 'Log')
            : g.type === 'D'
              ? say('Gren', 'Branch')
              : g.mail
                ? say('Brev', 'Mail')
                : r.n === 2
                  ? say('Pass', 'Gap')
                  : say('Port', 'Gate')
    return score + ' · ' + (aim < 0 ? '←' : aim > 0 ? '→' : '◎') + ' ' + action
  }
  function draw(phase, time, dt) {
    view.draw(r, phase, time, dt, drift)
    if (playing && phase === 'run') view.ambience(r, sound)
  }
  function silence() {
    playing = false
    sound?.ambience()
    sound?.hush()
  }
  function audio(enabled) {
    if (!sound) return
    if (sound.enabled !== enabled) sound.toggle(false)
    if (!enabled) return silence()
    sound.unlock(false)
    playing = true
    return sound.workshopBus()?.context
  }
  return {
    load,
    reset,
    step,
    hud,
    // The arrow belongs to the next gate. Keep the result of the
    // previous crossing visible separately, even during a jump cue.
    feedback: () => (r.feedback > 0 ? badge : null),
    pauseLeft() {
      const next = r.gates[r.index]
      return next && drift(next, r.time) > r.x
    },
    draw,
    audio,
    silence,
    progress: () => Math.min(1, r.s / r.length),
  }
}
