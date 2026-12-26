// Feed both releases the same short fixture on the offline audio clock.
// Angles, normal velocity and surfaces are independent of the UI volume.
import * as hill from '../../src/audio.js'
import { createSound } from '../../src/rush/sound.js'
import { makeAudio as park } from '../../src/park/audio.js'
import { createAudio as pond } from '../../src/pond/audio.js'
import { createAudio as village } from '../../src/krasj/audio.js'
import { createAudio as cabin } from '../../src/krasj/hytta/audio.js'
import { OBJECTS } from '../../src/krasj/hytta/layout.js'
import { benchEffects } from '../../src/skistua/sound.js'
import { menuCue } from '../../src/menu-sound.js'

const { sin, PI } = Math
export async function scene(ctx, id, amount, surface) {
  const speed = 7 + 24 * amount
  const force = 0.07 + 0.93 * amount
  const r = {
    id: 1,
    tick: 1,
    s: 62,
    x: 0,
    y: 0,
    v: speed,
    vx: 0,
    vy: 0,
    roll: 0,
    lean: 0,
    yaw: 0,
    hard: Number(surface === 'ice'),
    deep: surface === 'powder' ? 0.78 : 0,
    sink: 0,
    air: 0,
    load: 1,
    shock: 0,
    results: [],
    events: [],
    debris: [],
    finish: null,
    combo: 1,
    stats: { splash: 200 * force, rocks: 0 },
  }
  const hit = () => hill.land({ ...r, shock: force, load: 1 + 5 * force })
  const time = []
  function at(t, play) {
    time.push([t, play])
  }
  function span(start, duration, apply) {
    const steps = Math.round(duration * 20)
    for (let i = 0; i < steps; i++) at(start + i / 20, () => apply(i / steps, i))
  }
  function fall(surface) {
    hill.hit(r, { impact: force * 18, speed, normal: { x: 0.29 }, separate: true, hit: [0, 0, surface] })
  }
  function travel(t, seconds, jump) {
    span(t, seconds, (u, i) => {
      const air = jump && u >= 0.4 && u < 0.7
      r.v = speed * (0.46 + 0.54 * Math.min(1, 2 * u))
      r.s += r.v / 20
      r.tick += 6
      r.air = air ? 1.8 : 0
      r.vy = air ? (0.55 - u) * 33 : 0
      r.load = air ? 0 : 0.95 + 0.68 * sin(PI * u * 4) ** 2
      r.lean = air ? 0 : 0.86 * sin(u * 3 * PI)
      const displaced = (0.01 + 0.04 * r.deep) * r.load * (1 - r.hard)
      r.throwL = displaced * (1 + 0.6 * r.lean)
      r.throwR = displaced * (1 - 0.6 * r.lean)
      if (jump && i === Math.round(seconds * 14)) hit()
      if (id === 'ride' && (i === 20 || i === 70))
        hill.moveAward({ ...r, lastMove: r.tick, award: 90, chain: i === 20 ? 1 : 2 })
      hill.ambience(r, false, id === 'ridge' ? undefined : { trees: [[2, 62 + speed * 0.86]] })
    })
    at(t + seconds, () => hill.ambience())
  }
  if (['rush', 'rail', 'rushLand', 'pass', 'obstacles'].includes(id)) {
    const sound = createSound(false)
    sound.unlock()
    const course = { length: 1050, obstacles: [], height: (_x, s) => -0.14 * s, surface: () => surface }
    const rival = { ...r, id: 2, x: 1.4, v: speed + 10 }
    const riders = [r]
    if (id === 'rush' || id === 'pass') riders.push(rival)
    const state = { phase: 'race', round: 1, riders, slides: [] }
    span(0.05, id === 'rush' ? 5.35 : 1.55, (_, i) => {
      const t = i / 20
      state.time = 8 + t
      r.s += r.v / 20
      rival.s = r.s + t * 10 - 5
      r.lean = 0.47 * sin(t * 5)
      r.grind = id === 'rail' && i > 2 && i < 22
      if (id === 'rushLand' || id === 'rush') {
        const end = id === 'rushLand' ? 4 : 40
        r.air = i < end && i >= end - 14 ? 0.71 : 0
        r.vy = -0.14 * r.v - (r.air ? force * 10 : 0)
        r.shock = i === end ? force : 0
      }
      if (id === 'obstacles' && (i === 4 || i === 18)) {
        r.vx = i === 4 ? -5 : 5
        r.event = { kind: i === 4 ? 'buoys' : 'spinner', time: state.time }
      }
      if (id === 'rush') {
        if (i === 19) r.closeBonus = { points: 30, until: state.time + 1.25 }
        if (i === 54) r.event = { kind: 'gate', time: state.time }
        if (i >= 64) {
          r.s = 1051 + i - 64
          r.skim = i < 78 ? 1051 : 0
        }
        if (i === 78) {
          r.finish = state.time * 1000
          state.phase = 'results'
        }
      }
      sound.update(state, 1, course)
    })
  } else if (id === 'park' || id === 'grab') {
    const audio = park()
    audio.music(false)
    audio.unlock()
    Object.assign(r, { flips: 0, spins: 0, flipRate: 0, spinRate: 0, pop: true })
    if (id === 'grab') {
      span(0.05, 1.55, (_, i) => {
        Object.assign(r, { air: 1, grabbed: i >= 9, ready: i >= 21 })
        audio.update(r, 'run')
      })
    } else {
      span(0.05, 4.1, (u, i) => {
        r.s = 25 + 82 * u
        r.air = i >= 23 && i < 51 ? 1 : 0
        r.grabbed = i >= 34 && !!r.air
        r.ready = i >= 45 && !!r.air
        r.spinRate = r.air ? 1.46 : 0
        r.spins += r.spinRate / 20
        r.vy = r.air ? (36 - i) * force : 0
        if (i === 51) r.results.push({ points: 480, quality: 'Perfekt', multiplier: 1.5, flips: 0, spins: 2 })
        audio.update(r, 'run')
      })
      at(4.2, () => audio.update(r, 'result'))
    }
  } else if (['pond', 'splash', 'skim', 'balance'].includes(id)) {
    const audio = pond()
    audio.unlock()
    Object.assign(r, { phase: 'snow', danger: 0, trim: 0.07, target: 0.08, hits: 0, crossings: [] })
    span(0.05, id === 'pond' ? 4.4 : 1.55, (u, i) => {
      r.tick += 6
      r.s += speed / 20
      r.roll = 0.29 * sin(PI * u * 4)
      r.phase = id === 'splash' ? 'splash' : id === 'skim' || i >= 14 ? 'water' : 'snow'
      if (id === 'splash') r.crash = 'dive'
      if (id === 'balance') {
        r.phase = 'water'
        r.danger = 0.83 * sin(2 * PI * u) ** 2
        r.trim = r.target + (i < 15 ? -0.25 : 0.25)
      }
      if (id === 'pond') {
        if (i === 46) {
          r.results.push({ hit: false, center: false, multiplier: 1.5 })
          r.crossings.push(0)
        }
        if (i === 32) {
          r.hits++
          r.results.push({ hit: true, center: true, multiplier: 1 })
          r.crossings.push(-2.8)
        }
        if (i >= 61) {
          r.phase = 'splash'
          r.crash = 'dive'
        }
        r.danger = Math.max(0, (i - 40) / 21)
      }
      audio.update(r, 'play')
    })
  } else if (id === 'braking' || id === 'floor') {
    const inside = id === 'floor'
    const audio = inside ? cabin() : village()
    audio.unlock()
    r.s = inside ? 20 : 0
    span(0.05, 2, (u, i) => {
      r.tick += 6
      r.v = speed * (1 - u * 0.83)
      r.s += r.v / 20
      r.lean = sin(PI * u)
      if (inside) {
        r.air = i < 4
        if (i === 4) {
          r.landAt = r.slideAt = r.tick
          r.shock = force
        }
        if (i === 23) r.wallAt = r.tick
      } else {
        r.brakeTicks = i >= 5 && i < 27 ? (i - 4) * 6 : 0
        r.kick = i >= 23 && i < 30 ? 1 : 0.72
        if (i === 23) r.impactAt = r.tick
        if (i === 30) r.kickAt = r.tick
      }
      audio.update(r, 'run')
    })
  } else if (['krasj', 'hytta', 'glass', 'bell', 'wood', 'ceramic', 'firework', 'metal'].includes(id)) {
    const indoor = !['krasj', 'wood', 'glass', 'bell'].includes(id)
    const audio = indoor ? cabin() : village()
    audio.unlock()
    const props = {
      krasj: ['crate', 'glass', 'table', 'barrel', 'bell'],
      hytta: ['banquet', 'julplate', 'julglass', 'saus', 'chandelier'],
      wood: ['crate'],
      ceramic: ['julplate'],
      firework: ['fwBang'],
      metal: ['fork'],
    }[id] || [id]
    // Use the same bank as gameplay for the isolated firework.
    if (id === 'firework') {
      const item = OBJECTS.find((o) => o.kind === 'fyrverkeri')
      r.fireworksAt = 1
      r.events.push({ ...item, source: -1, tick: 1, v: speed, vx: 0, vy: 0, x: 0, y: 0, s: 0 })
    }
    Object.assign(r, { s: 0, done: true, tick: 0 })
    span(0.05, id === 'firework' ? 5.6 : props.length * 0.55, (_u, i) => {
      r.tick += 6
      if (i % 11 === 0 && id !== 'firework') {
        const kind = props[i / 11]
        const index = indoor ? OBJECTS.findIndex((o) => o.kind === kind) : i
        if (index < 0) throw Error('Unknown prop ' + kind)
        r.events.push({
          kind,
          tick: r.tick,
          id: index,
          source: -1,
          v: speed,
          vx: 1,
          vy: 0,
          x: sin(i * 0.4) * 2,
          y: 0,
          s: 1,
        })
        r.combo++
      }
      audio.update(r, 'run')
    })
  } else {
    hill.unlock(false)
    const atStart = (fn) => at(0.05, fn)
    if (id === 'landing') atStart(hit)
    if (id === 'glide') travel(0.05, 2.4, false)
    if (id === 'ride') {
      atStart(() => hill.tone(425))
      travel(0.15, 5, true)
      at(5.2, () => hill.reward('line'))
    }
    if (id === 'ridge') {
      atStart(() => hill.raceStart())
      travel(0.25, 4, true)
      at(4.34, () => hill.tone(523, 0.45))
    }
    if (id === 'jump' || id === 'lip') {
      Object.assign(r, { jump: true, quality: amount })
      if (id === 'lip') atStart(() => hill.releaseSki(r))
      else {
        atStart(() => hill.raceStart(true))
        span(0.25, 4, (u, i) => {
          r.s += speed / 20
          r.air = i >= 28 && i < 62 ? 2 : 0
          if (i === 24) hill.takeoffInput(r)
          if (i === 28) {
            r.took = true
            hill.releaseSki(r)
          }
          if (i === 62) hit()
          hill.ambience(r)
        })
        at(4.31, () => {
          hill.ambience()
          hill.reward('score')
        })
      }
    }
    if (id === 'pine' || id === 'rock' || id === 'snow') atStart(() => fall(id))
    if (id === 'branch') atStart(() => hill.branch({ force, side: 0.63, broken: amount > 0.4 }))
    if (id === 'stone') atStart(() => hill.rockGlide(force, -0.36))
    if (id === 'slide') {
      span(0.05, 2.6, (u) =>
        hill.avalanche([
          {
            x: 4 - 8 * u,
            y: -1,
            z: 8 - 16 * u,
            level: force * sin(PI * u),
            speed: amount,
            presence: sin(PI * u),
          },
        ]),
      )
      at(2.7, () => hill.avalanche(null))
    }
    if (id === 'start') {
      atStart(hill.countBeep)
      at(0.73, hill.countBeep)
      at(1.41, () => hill.raceStart(true))
    }
    if (id === 'chain') {
      for (let i = 1; i <= 5; i++)
        at(0.05 + (i - 1) * 0.35, () => hill.moveAward({ tick: i, lastMove: i, award: 40, chain: i }))
      at(1.89, () => hill.moveAward({ tick: 6, exitTick: 6, chain: 5 }))
    }
    if (id === 'spring') {
      atStart(() => hill.gateStep(-3))
      at(0.27, () => hill.gateStep(1))
      at(0.56, () => hill.takeoffInput(r))
    }
    if (id === 'podium') atStart(() => hill.reward(1))
    if (id === 'menu') {
      const bus = hill.workshopBus()
      const ski = hill.labSki
      ;['open', 'toggle', 'back'].forEach((k, i) => at(0.05 + i * 0.36, () => menuCue(ctx, bus, ski, k)))
    }
    if (id === 'bench') {
      const bench = benchEffects(new EventTarget(), hill.workshopBus)
      atStart(bench.enter)
      at(0.46, bench.click)
      at(0.78, bench.detent)
      at(1.13, bench.save)
    }
  }
  await Promise.resolve()
  time.sort((a, b) => a[0] - b[0])
  const stops = time.map(([t]) => ctx.suspend(t))
  const output = ctx.startRendering()
  for (let i = 0; i < stops.length; i++) {
    await stops[i]
    time[i][1]()
    await ctx.resume()
  }
  return output
}
