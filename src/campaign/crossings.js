// Metres and seconds at 120 Hz. Coefficients are tuned for the miniature
// courses, not measured wind or vessel data. Draws never change collisions.
import { missLimit, number, say } from './text.js'
const dt = 1 / 120
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
// The skiff follows longer arcs around the headlands. Unequal spacings
// break the rhythm of the airborne slalom and leave room to set up turns.
const channels = [
  [-5, -8, -4, 6, 9, 3, -7, -5, 4, 9, 6, -5, -9, 4],
  [5, -6, -9, 4, 8, 5, -7, 4, 9, -6, -9, -4, 7, 4],
  [-4, -8, 6, 8, 3, -6, -9, 7, 4, -5, -8, 5, 9, -4],
]
// Learn alternating heights in the clouds, then follow the valley
// contours in groups. Coast between rings at the same height.
const valleyHeights = [-4, 4, 4, -4, -4, 4, 4, -4, 4, -4, -4, 4]
const trails = [
  [6, -5, 5, -7, -4, 6, -5, 7, 4, -6, 6, -5, 7, -6],
  [-6, 7, -7, 6, -5, -8, 5, 8, -6, 7, -7, 5, -6, 7],
  [6, 8, -6, 7, -7, 5, 8, -7, 5, -8, 6, -5, 8, -5],
]
export function altitude(s, land) {
  return (land ? 48 : 61) - s * 0.098
}
export function centre(r, t) {
  return t.x + (!r.kite && r.section ? 1.4 * Math.sin(r.tick * dt * 0.82 + t.s) : 0)
}
function course(kite, section) {
  const land = section === 2
  const length = kite ? (land ? 502 : 492) : land ? 304 : 350
  const targets = (kite ? trails : channels)[section].slice(0, kite ? 12 : 14).map((x, i) => {
    const s =
      (i + 1) * (kite ? (land ? 36 : 39) : land ? 19.5 : 23.5) + (kite ? 0 : [0, -3, 3, 0, -4, 2, 0][i % 7])
    return {
      x,
      s,
      y: kite ? altitude(s, land) + (land ? valleyHeights[i] : section ? (i % 2 ? -4.25 : 4.25) : 0) : 0,
    }
  })
  const rocks = kite
    ? []
    : targets
        .filter((_, i) => i % 2 === section % 2)
        .map((t) => ({ x: -Math.sign(t.x) * 8, s: t.s, radius: 3.3 }))
  const ports = !kite && land ? [90, 198] : []
  return {
    kite,
    section,
    land,
    length,
    targets,
    rocks,
    ports,
    goal: kite ? 8 : 9,
    s: 0,
    x: 0,
    y: kite ? altitude(0, land) : 0,
    v: kite ? 8 : 5,
    vx: 0,
    vy: 0,
    bank: 0,
    tick: 0,
    passed: 0,
    hits: 0,
    heightMisses: 0,
    points: 0,
    drift: 0,
    lift: 0,
    brake: false,
    impact: -300,
    last: -300,
    armed: false,
    quiet: 0,
  }
}
const approach = (r) => r.land && (r.kite ? r.s >= 455 : r.length - r.s <= 14)
export const channelRadius = 3.25
export const harbour = { width: 13.5, length: 12, limit: 2.5 }
const braking = (r) => approach(r) || r.ports.some((p) => r.s >= p - harbour.length && r.s < p)
function steer(r) {
  const t = r.targets[r.passed]
  const projected = r.x + (r.kite ? 0.62 : 0.48) * (r.vx - r.drift) + r.bank * 0.8 + r.drift * 0.65
  const error = (t ? centre(r, t) : 0) - projected
  // A released control stays neutral until a meaningful correction is
  // needed. Hysteresis keeps small gusts from flashing alternating prompts.
  return Math.abs(error) < (r.turn === Math.sign(error) ? 0.7 : 2.15) ? 0 : Math.sign(error)
}
function pitch(r) {
  if (braking(r)) return -1
  const t = r.targets[r.passed]
  if (!r.kite || !r.section || !t) return 0
  const delta = t.y - altitude(t.s, r.land) - (r.y - altitude(r.s, r.land)) - (r.vy + 0.8) * 0.4
  return Math.abs(delta) < (r.trim === Math.sign(delta) ? 0.35 : 1.8) ? 0 : Math.sign(delta)
}
function air(r, tilt) {
  // An updraft counters the still-air sink rate. Close to the slope ridge
  // lift increases, and a bank costs vertical lift. Trim changes the glide.
  const flare = approach(r) && r.brake
  r.v += ((flare ? 6.8 : 8) - r.v) * 1.8 * dt
  let lift = 0
  if (!r.section)
    for (const t of r.targets) {
      const d2 = ((r.x - t.x) / 3.5) ** 2 + ((r.s - t.s) / 6) ** 2
      if (d2 < 9) lift += 1.15 * Math.exp(-d2)
    }
  r.lift = lift
  const h = altitude(r.s, r.land) - r.y
  const ridge = approach(r) ? 0 : clamp(0.27 + h * (r.targets[r.passed] ? 0.17 : 0.85), -1, 3.4)
  const sink = (flare ? 0.52 : 1.05) + 0.09 * r.bank * r.bank
  const trim = r.section && r.targets[r.passed] ? 2.65 * tilt : 0
  r.vy += (lift + ridge + trim - sink - r.vy) * dt * 3.4
  r.y = Math.max(0, r.y + r.vy * dt)
}
// A speed just over the limit must not round down to an apparent pass.
function indicatedSpeed(v) {
  const reading = number(v, 1)
  return v > harbour.limit && reading === number(harbour.limit, 1) ? '>' + reading : reading
}
function water(r) {
  // Steady thrust balances quadratic hull drag. Apply reverse thrust to
  // slow down rapidly, then hold manoeuvring speed near the quay.
  const thrust = r.brake ? (r.v > 2 ? -1.4 : 0.32) : 2.5
  r.v += (thrust - 0.1 * r.v * r.v) * dt
  for (const rock of r.rocks) {
    const dx = r.x - rock.x,
      ds = r.s - rock.s
    const safe = rock.radius + 0.72
    if (Math.hypot(dx, ds) >= safe || r.tick - r.impact < 120) continue
    const side = Math.sign(dx) || -Math.sign(rock.x)
    r.x = rock.x + side * Math.sqrt(Math.max(0, safe * safe - ds * ds))
    r.vx = side * 3.5
    r.v *= 0.54
    r.impact = r.tick
  }
}
function fail(detail) {
  return { won: false, detail, stats: { points: 0 } }
}
function advance(r, input) {
  const manual = Number(!!input.right) - Number(!!input.left)
  if (!input.guided) r.armed = false
  if (input.guided && manual) r.armed = true
  const assist = input.demo || r.armed
  const direction = assist ? r.turn : manual
  const tilt = assist ? r.trim : Number(!!input.up) - Number(!!input.down)
  r.brake = tilt < 0
  r.tick++
  const intensity = r.section === 0 ? 0 : r.kite ? 1.95 : 1.55
  r.drift = intensity * Math.sin(r.s / (r.kite ? 19 : 12) + r.section) * (approach(r) ? 0.18 : 1)
  r.bank += (direction - r.bank) * dt * 6
  const thrust = r.kite ? 9.81 * Math.tan(r.bank * 0.73) : r.bank * 2.35 * r.v
  r.vx += (thrust - (r.vx - r.drift) / (r.kite ? 0.62 : 0.48)) * dt
  r.x += r.vx * dt
  if (Math.abs(r.x) > 14) {
    r.x = Math.sign(r.x) * 14
    r.vx = 0
  }
  const previous = r.s
  if (r.kite) air(r, tilt)
  else water(r)
  r.s += r.v * dt
  for (const p of r.ports)
    if (previous < p && r.s >= p) {
      if (r.v > harbour.limit)
        return fail(
          say(
            indicatedSpeed(r.v) + ' m/s i havna. Hold ↓ fra første gule skilt til du har passert det andre.',
            indicatedSpeed(r.v) + ' m/s in port. Hold ↓ from the first yellow sign until you pass the second.',
          ),
        )
      r.quiet++
      r.points += 100
    }
  const t = r.targets[r.passed]
  if (t && previous < t.s && r.s >= t.s) {
    const x = r.x - (r.vx * (r.s - t.s)) / r.v - centre(r, t)
    const offset = r.kite && r.section ? Math.hypot(x, r.y - t.y) : Math.abs(x)
    r.miss = offset > (r.kite ? 3.5 : channelRadius)
    if (r.miss && r.kite && r.section && Math.abs(r.y - t.y) > Math.abs(x)) r.heightMisses++
    if (!r.miss) {
      r.hits++
      r.points += 100 + Math.round(50 * (1 - offset / 3.5))
    }
    r.last = r.tick
    r.passed++
  }
  if (r.hits + r.targets.length - r.passed < r.goal)
    return fail(
      r.hits +
        '/' +
        r.goal +
        ' · ' +
        missLimit(r.passed - r.hits, r.targets.length - r.goal) +
        ' ' +
        (r.heightMisses > (r.passed - r.hits) / 2
          ? say(
              'Sikt midt i ringen. Klatre med ↑ og dykk med ↓.',
              'Aim for ring height. Climb with ↑ and dive with ↓.',
            )
          : r.section
            ? say(
                'Begynn svingen tidligere og gi plass til avdrift.',
                'Turn earlier and leave room for drift.',
              )
            : say('Slipp svingen før du er på linje.', 'Release the turn just before you line up.')),
    )
  if (r.s < r.length && !(r.kite && r.land && r.y <= 0)) return
  if (r.land) {
    if (!approach(r) || r.hits < r.goal)
      return fail(say('Hold høyden helt til flaggene.', 'Keep your height until the flags.'))
    if (Math.abs(r.x) > 3.4)
      return fail(say('Sikt mellom flaggene til slutt.', 'Aim between the final flags.'))
    if (r.kite ? r.vy < -0.75 || r.y > 0.45 : r.v > 2.05)
      return fail(
        r.kite
          ? say('Hold ↓ fra landingssignalet helt til du er på bakken.', 'Hold ↓ from the landing cue until touchdown.')
          : say('Hold ↓ helt til kai. Sikt på 2 m/s.', 'Hold ↓ all the way to the quay. Aim for 2 m/s.'),
      )
  }
  const points = r.points + (r.land ? 250 : 0)
  return {
    won: true,
    detail: r.hits + '/' + r.targets.length + ' · ' + points + ' p',
    stats: { points },
  }
}
function cue(r) {
  const count =
    r.hits >= r.goal
      ? 'Bonus ' + (r.hits - r.goal) + '/' + (r.targets.length - r.goal)
      : r.hits + '/' + r.goal
  const d = r.turn,
    v = r.trim
  const arrow = (d === 1 ? '→' : d === -1 ? '←' : '•') + (v === 1 ? ' ↑' : v === -1 ? ' ↓' : '')
  if (braking(r))
    return (
      arrow +
      (r.kite
        ? say(' Hold til du lander', ' Hold until touchdown')
        : (r.brake ? ' Hold ' : say(' Brems ', ' Brake ')) +
          (approach(r) ? number(r.v, 1) : indicatedSpeed(r.v)) +
          ' / ' + number(approach(r) ? 2 : harbour.limit, 1) + ' m/s')
    )
  if (r.tick - r.impact < 90) return arrow + say('  Skjær! Rett opp', '  Rock! Recover')
  if (r.passed === r.targets.length)
    return (
      arrow +
      (r.land ? say('  Sikt mot flaggene', '  Aim for the flags') : say('  Mot mål', '  To the finish'))
    )
  const label = r.kite
    ? r.section
      ? say(' Ringer ', ' Hoops ')
      : say(' Oppvind ', ' Thermal ')
    : r.section
      ? say(' Post ', ' Mail ')
      : say(' Porter ', ' Gates ')
  const feedback =
    r.tick - r.last < 90
      ? r.miss
        ? say(' · Bom', ' · Miss')
        : ' ✓'
      : r.land && !r.kite
        ? ' · ⚓ ' + r.quiet + '/2'
        : ''
  return arrow + (r.hits >= r.goal ? ' ' : label) + count + feedback
}
export function create(id, initialSection = 0) {
  const kite = id === 'kite'
  let r, view, result, sound
  function reset(section = 0) {
    r = course(kite, section)
    r.turn = steer(r)
    r.trim = pitch(r)
    result = undefined
    view?.reset(r)
  }
  reset(initialSection)
  return {
    reset,
    step(input) {
      if (result) return
      result = advance(r, input)
      r.turn = steer(r)
      r.trim = pitch(r)
      return result
    },
    hud: () => cue(r),
    progress: () => (result?.won ? 1 : Math.min(1, r.s / r.length)),
    async load(canvas) {
      const { build } = await import('./crossings-view.js')
      view = await build(canvas, r)
    },
    draw(phase, time, dt) {
      view?.draw(r, phase, time, dt)
      if (phase === 'run') sound?.update(r)
    },
    audio(enabled) {
      if (enabled && !sound) sound = makeSound(kite)
      sound?.mute(!enabled)
    },
    silence() {
      sound?.mute(true)
    },
  }
}

// Airflow or spray, mixed from relative speed. A short percussive click
// confirms contact when the player crosses a target.
function makeSound(kite) {
  if (!globalThis.AudioContext) return
  const ctx = new AudioContext()
  const master = ctx.createGain(),
    filter = ctx.createBiquadFilter()
  const source = ctx.createBufferSource(),
    buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const samples = buf.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
  source.buffer = buf
  source.loop = true
  filter.type = 'lowpass'
  source.connect(filter).connect(master).connect(ctx.destination)
  master.gain.value = 0
  source.start()
  let on = false,
    last = -300
  return {
    mute(muted) {
      on = !muted
      if (on) ctx.resume().catch(() => {})
      master.gain.setTargetAtTime(on ? 0.11 : 0, ctx.currentTime, 0.02)
    },
    update(r) {
      if (!on) return
      const t = ctx.currentTime
      filter.frequency.setTargetAtTime(
        (kite ? 190 : 310) + r.v * 28 + Math.abs(r.vx) * 55 + r.lift * 350,
        t,
        0.1,
      )
      if (r.last !== last && r.last > 0) {
        const click = ctx.createOscillator(),
          gain = ctx.createGain()
        click.frequency.value = r.miss ? 105 : 880
        click.frequency.exponentialRampToValueAtTime(r.miss ? 54 : 1660, t + 0.09)
        gain.gain.value = 0.95
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16)
        click.connect(gain).connect(master)
        click.start()
        click.stop(t + 0.18)
      }
      last = r.last
    },
  }
}
