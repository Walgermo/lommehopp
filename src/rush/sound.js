import { menuSounds } from '../menu-sound.js'
import { oneShots, touchdown } from '../foley.js'
import { villageLift } from '../crossing.js'
import { shelterAt } from './bridge.js'
import { grindEnergy } from './workbench.js'
import { createSkiMix, filter, skiPressure } from '../ski-sound.js'
import { makeRockImpact } from '../impact-sound.js'
import { bubbles, waterContacts } from '../water-sound.js'
import { makeApplause } from '../park/crowd.js'
import { storage } from '../storage.js'
import { slideMusicLevel, snowMixer } from '../sluff-sound.js'
import { rockGlideAt } from './joints.js'
import { createSlipstream } from './slipstream.js'
import { raceBoat } from './shore.js'
import { assets } from '../core/assets.js'

const { abs, hypot, sin, min, max, random } = Math
const clamp = (x) => min(1, max(0, x))

// One listener for the tracked rider. No audio contexts or downloads before a gesture.
export function createSound(muted = storage.getItem('sound') === 'off', allowMusic = true) {
  let ctx, master, bus, music, track, noise, wind, ski, rival, slide, drag, startTone, courseNoise
  let paused = false
  let disposed = false
  let clip,
    phase,
    round,
    focus,
    count,
    lastTime,
    lastPass,
    lastImpact,
    lastLanding = -1,
    lastRoll = -1
  let song = ''
  let musicEnabled = allowMusic && storage.getItem('music') !== 'off'
  const rideGain = 0.576 * clamp((Number(storage.getItem('ride-volume') ?? 70) || 0) / 100) ** 2
  const voices = storage.getItem('voices') !== 'off'
  const samples = {}
  const shots = oneShots()
  const filmShots = oneShots()
  const rivals = new Map()
  let slipstream, rockImpact, foam, wake, water, applause
  let lastFlyby = -1
  const loading = new AbortController()

  async function load(name) {
    try {
      const url = name === 'field' ? '/voss.mp3' : '/fall/' + name + '.mp3'
      const sample = await assets.audio(url, ctx, { signal: loading.signal, priority: 'low' })
      if (disposed) return
      samples[name] = sample
      if (name === 'field') ski.attachRecording(sample)
    } catch {
      // Keep synthesized impacts when offline or on browsers without MP3 decoding.
    }
  }

  // Reuse the element unlocked with the first tap. Stream the music instead of
  // decoding full tracks into memory. Only approaching snow ducks the ride mix.
  function soundtrack() {
    if (!musicEnabled || muted || paused || document.hidden || disposed) return track?.pause()
    if (!track) {
      track = new Audio()
      track.loop = true
      music = ctx.createGain()
      ctx.createMediaElementSource(track).connect(music).connect(master)
    }
    const racing = phase === 'race' || phase === 'countdown'
    const next = racing ? 'fjord-dash' : 'fjorden-at-dusk'
    if (song !== next) {
      song = next
      music.gain.cancelScheduledValues(ctx.currentTime)
      music.gain.value = 0
      // The three-second countdown leads into the beat at 46.8 s.
      const offset = racing ? 43.8 : [12.74, 42.12, 81.31, 140.09][Math.floor(random() * 4)]
      track.src = assets.media('/music/' + song + '.mp3') + '#t=' + offset
    }
    music.gain.setTargetAtTime(racing ? rideGain : 0.12, ctx.currentTime, 0.18)
    if (track.paused) track.play().catch(() => {})
  }

  function init() {
    ctx = new AudioContext()
    master = ctx.createGain()
    master.gain.value = 0.82
    bus = ctx.createGain()
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -15
    comp.ratio.value = 5
    comp.knee.value = 10
    comp.release.value = 0.15
    comp.attack.value = 0.003
    // Several riders can hit the water in the same network snapshot. Catch
    // their summed transients while leaving the normal music level unchanged.
    const ceiling = ctx.createWaveShaper()
    ceiling.curve = Float32Array.from({ length: 2049 }, (_, i) => {
      const x = (i - 1024) / 1024
      return abs(x) < 0.64 ? x : Math.sign(x) * (0.64 + 0.3 * Math.tanh((abs(x) - 0.64) / 0.3))
    })
    bus
      .connect(filter(ctx, 'highpass', 42, -0.5))
      .connect(comp)
      .connect(master)
      .connect(ceiling)
      .connect(ctx.destination)
    ski = createSkiMix(ctx, bus, comp)
    removeMenu = menuSounds(ctx, bus, ski, () => paused || muted || disposed)
    rockImpact = makeRockImpact(ski)
    noise = ski.air
    wind = ski.bed(noise, -0.5, 'lowpass')
    rival = ski.bed(noise, 1.1)
    drag = ski.bed(ski.snow, 1.62)
    courseNoise = ski.bed(noise, 1.24)
    startTone = ski.startTone()
    slide = snowMixer(ctx, bus, noise, ski.snow, () => ski.snowLoop)
    // Prepare both buffers once while unlocking, outside the finish frame.
    wake = bubbles(ctx)
    water = waterContacts(ctx)
    applause = makeApplause(ctx)(0.92, 21, 0)
    load('field')
    load('contacts')
    load('splash')
    load('plunge')
    if (voices) for (const voice of ['cry', 'yell', 'puff']) for (const take of [1, 2]) load(voice + take)
  }

  function unlock() {
    if (disposed || muted || paused || document.hidden || !window.AudioContext) return
    if (!ctx) init()
    if (ctx.state !== 'running') ctx.resume().catch(() => {})
    soundtrack()
  }

  function silence() {
    if (!ctx) return
    master.gain.setTargetAtTime(0, ctx.currentTime, 0.006)
    shots.clear()
    filmShots.clear()
    track?.pause()
    for (const bed of ski.beds) bed(0)
    slide(null, false, true)
    rivals.clear()
  }

  function lobbyWind() {
    const t = ctx.currentTime
    wind(0.2 + 0.06 * sin(t * 0.89), 370 + 95 * sin(t * 1.6), 0.85, 0.46 * sin(t * 0.42))
  }

  function visibility() {
    if (!ctx || disposed) return
    if (muted || paused || document.hidden) return silence()
    if (phase !== 'race') lobbyWind()
    master.gain.setTargetAtTime(0.82, ctx.currentTime, 0.03)
    if (ctx.state !== 'running') ctx.resume().catch(() => {})
    soundtrack()
  }
  document.addEventListener('visibilitychange', visibility)

  function mute(value) {
    muted = value
    storage.setItem('sound', muted ? 'off' : 'on')
    if (ctx) visibility()
    else if (!value) unlock()
  }

  // The local race can stop while the menu is open. Never persist that
  // temporary silence or let visibility changes bypass the pause.
  function pause(value) {
    if (paused === value) return
    paused = value
    if (ctx) visibility()
    else if (!value) unlock()
  }

  // One-shot voices stop on the audio clock, independent of render/network jitter.
  function hit(hz, end, level, duration, side = 0, delay = 0, sample, offset = 0, rate = 1) {
    if (level <= 0.0001) return
    const t = ctx.currentTime + delay
    const pan = ctx.createStereoPanner(),
      gain = ctx.createGain()
    pan.pan.value = side
    gain.connect(pan).connect(bus)
    // Complete takes and the start beep carry their own attack and decay.
    if (sample && duration === sample.duration / rate) gain.gain.value = level
    else {
      gain.gain.setValueAtTime(0, t)
      gain.gain.linearRampToValueAtTime(level, t + 0.005)
      if (sample && sample !== noise) gain.gain.setValueAtTime(level, t + duration * 0.52)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + duration)
    }
    const src = ctx.createBufferSource()
    src.buffer = sample
    src.playbackRate.value = rate
    if (sample === noise) {
      const eq = ctx.createBiquadFilter()
      eq.type = 'bandpass'
      eq.frequency.setValueAtTime(hz, t)
      eq.frequency.exponentialRampToValueAtTime(end, t + duration)
      src.connect(eq).connect(gain)
      offset = random() * 1.5
    } else src.connect(gain)
    const active = clip ? filmShots : shots
    active.track(src, gain)
    src.start(t, offset)
    src.stop(t + duration)
  }

  function chime(notes, delay = 0, side = 0) {
    if (clip) return
    notes.forEach((hz, i) =>
      strike(ski.chime, i === notes.length - 1 ? 0.17 : 0.13, side, delay + i * 0.084, hz / 523),
    )
  }

  function splash(side, strength, force) {
    const heavy = force >= 0.52
    const take = (heavy ? samples.plunge : samples.splash) ?? samples.splash ?? samples.plunge
    const rate = 1.15 - force * 0.29 + random() * 0.06
    strike(heavy ? water.plunge : water.skim, strength * (take ? 0.5 : 0.98), side, 0, rate)
    if (take) strike(take, strength * (heavy ? 0.6 : 0.82), side, 0.017, rate)
  }

  function contactVoice(buffer, level, rate, pan, delay) {
    strike(buffer, level, pan, delay, rate)
  }

  function strike(sample, level, side, delay = 0, rate = 1) {
    hit(0, 0, level, sample.duration / rate, side, delay, sample, 0, rate)
  }

  function finishContacts(state, listener, course, split) {
    if (!split && listener.s < course.length - 36) return
    let winner
    for (const r of state.riders) {
      if (r.finish == null || r.dnf) continue
      if (!winner || r.finish < winner.finish) winner = r
      const prev = rivals.get(r.id)
      if (!prev || prev.finish != null || state.time - r.finish / 1000 > 0.5) continue
      const dx = r.x - listener.x
      const dist = hypot(dx, r.s - listener.s, r.y - listener.y)
      if (!split && dist >= 36) continue
      const force = clamp(r.stats.splash / 200)
      // In a local duel both players have a camera, however far apart they finish.
      const level = split ? 0.86 : r === listener ? 1 : 0.45 * (1 - dist / 36)
      const pan = split ? (r === state.riders[0] ? -0.53 : 0.53) : 0.82 * Math.tanh(dx / 3)
      splash(pan, (0.71 + 0.45 * force) * level, force)
    }
    // The ferry reacts to the first arrival only, even for a photo finish.
    if (winner && rivals.get(winner.id)?.finish === null && state.time - winner.finish / 1000 <= 0.5) {
      const side = 0.74 * Math.tanh((raceBoat.x - winner.x) / 52)
      strike(applause, 0.31 + clamp(winner.stats.splash / 200) * 0.17, side, 0.22)
    }
  }

  // Use the same contact pressure as solo, interpolated between snapshots.
  function motion(state, me, course) {
    const moving = me.finish == null && !me.dnf
    const offshore = me.s >= course.length
    const airborne = me.air > 0.01
    const surface = offshore ? 'ice' : course.surface(me.x, me.s)
    const hard = surface === 'ice' ? 1 : 0
    const deep = max(surface === 'powder' ? 0.7 : 0, clamp((me.sink || 0) * 8))
    const velocity = moving ? hypot(me.v, me.vx, me.vy) : 0
    const speed = clamp(velocity / 32)
    const contact = moving && !airborne && !me.skim
    const skiLoad = surface === 'dock' ? 0 : skiPressure(me)
    const pressure = contact && !me.grind && !me.onDeck && !me.support?.deck ? (me.fall ? 0.15 : skiLoad) : 0
    const shelter = shelterAt(course.glades?.[1], me.x, me.s)
    ski.lift(villageLift, me.x, me.s, state.time)
    const exposure = me.grind ? 0.24 : me.draft ? 0 : me.s < 600 || offshore ? 1 : 0.46
    ski.motion(
      lastLanding,
      velocity,
      pressure,
      deep,
      hard,
      me.lean,
      1,
      me.s,
      airborne,
      undefined,
      exposure,
      shelter,
      me,
    )
    // Keep the sheltered helmet sound. Bring up the hiss at the edge
    // of the slipstream as the gap closes, without ducking the music.
    const cue = slipstream(state.riders, me, state.time)
    const rush = cue.pull * speed
    wind(
      (0.073 + (airborne ? 0.13 * speed : 0) + 0.21 * rush) * (1 - 0.8 * shelter),
      300 + 140 * speed + 1150 * rush,
      1 + 0.34 * rush,
      0.24 * me.lean + (cue.leader ? 0.3 * rush * (cue.leader.x - me.x) : 0),
    )
    if (cue.passAt === state.time && state.time - lastPass > 0.9) {
      lastPass = state.time
      hit(1860, 340, 0.63 * speed, 0.47, 0.74 * cue.side, 0, noise)
      hit(810, 215, 0.43 * speed, 0.35, -0.3 * cue.side, 0.055, noise)
      chime([659, 988, 1318], 0.09, 0.36 * cue.side)
    }
    // Reuse Vannsklie's bubble texture. Build a single voice only for a
    // listener who actually skims. The edge throws spray away from the turn.
    if (me.skim && moving) {
      foam ??= ski.bed(wake, -0.5, 'lowpass')
      const wash =
        speed * (0.52 + 0.75 * abs(me.lean)) * (1 + 0.14 * sin(3.8 * me.s) + 0.09 * sin(1.7 * me.s))
      foam(wash, 1550 + speed * 2200, 0.58 + 0.57 * speed, -0.5 * me.lean)
    } else foam?.(0)
    const scrape = moving && grindEnergy(me)
    if (scrape) drag(0.75 * scrape, 1420 + 1620 * scrape, 0.95 + 0.5 * scrape, -0.32 * me.lean, 0.014)
    else if (me.skim) drag((0.61 + 0.7 * abs(me.lean)) * speed, 1900 + 1800 * speed, 0.6, -0.62 * me.lean)
    else if (contact && !me.fall && (surface === 'dock' || me.onDeck || me.support?.deck))
      drag(0.33 * speed, 650 + 380 * speed, 0.91 + 0.28 * speed, me.lean * 0.37)
    else drag(me.fall && contact ? 0.95 * speed : 0, 720 + 960 * speed, 0.7 + 0.34 * speed, -0.48 * me.lean)
    if (
      contact &&
      rivals.get(me.id)?.fall &&
      me.fall &&
      ctx.currentTime - lastRoll > 0.42 &&
      samples.contacts
    ) {
      lastRoll = ctx.currentTime
      hit(0, 0, 0.42 * speed, 0.78, me.lean * 0.48, 0, samples.contacts, 4 + Math.floor(random() * 3))
    }

    // Trees, rocks and huts rush past in stereo. Only the closest
    // obstruction can drive the whoosh; the number of nodes stays fixed.
    let whoosh = 0,
      across = 0,
      cutoff = 0
    if (moving && !offshore)
      for (const o of course.obstacles) {
        const along = o.s - me.s
        if (abs(along) > 14 || o.type === 'dock') continue
        const dx = o.x - me.x
        const proximity = clamp(1 - (abs(dx) - o.r) / 7) ** 2 / (1 + (along / 3.5) ** 2)
        if (proximity > whoosh && me.air < o.h + 2) {
          whoosh = proximity
          across = 0.82 * Math.tanh(dx)
          cutoff = 570 + 310 * speed * Math.tanh(along * 0.46)
        }
      }
    const spillAt = state.spill?.at / 60
    if (course.picnic && lastTime < spillAt && state.time >= spillAt && state.time - spillAt < 0.18) {
      const dx = course.picnic.x - me.x
      const pan = 0.72 * Math.tanh(dx / 9)
      const level = clamp(1 - hypot(dx, course.picnic.s - me.s) / 115)
      strike(ski.wood, 0.39 * level, pan, 0, 0.85)
      for (const delay of [0.07, 0.16, 0.23, 0.39, 0.51]) {
        strike(ski.rubber, level * 0.26, pan * (1 - delay), delay, 1.1 + 0.3 * random())
        strike(water.skim, level * 0.09, pan, delay, 1.25 + delay)
      }
    }
    courseNoise(whoosh * 0.86 * speed, cutoff, 1, across, 0.03)

    let near = 0,
      side = 0,
      danger = 0,
      flow
    for (const a of state.slides) {
      const x = a.x - me.x,
        z = me.s - a.s
      const d = max(0, hypot(x, z) - a.r)
      const level = clamp(a.r / 6) * clamp(1 - d / 34)
      if (level > danger && moving) {
        danger = level
        flow = [{ x, y: -1, z, speed: 0.9, presence: level, level }]
      }
    }
    slide(flow)
    if (music && !clip) {
      const volume = rideGain * slideMusicLevel(flow)
      music.gain.setTargetAtTime(volume, ctx.currentTime, volume < music.gain.value ? 0.14 : 0.38)
    }

    for (const r of state.riders) {
      const isMe = r.id === me.id
      const dx = r.x - me.x,
        ds = r.s - me.s
      const dist = hypot(dx, ds, r.y - me.y)
      const pan = 0.82 * Math.tanh(dx / 3)
      const prev = rivals.get(r.id)
      const grind = grindEnergy(r)
      const event = r.event && state.time >= r.event.time ? r.event : null
      const bonusAt = r.closeBonus?.until - 1.25
      const rockTap = rockGlideAt(r, state.time)?.time
      const ahead = abs(ds) > 0.35 ? ds > 0 : prev?.ahead
      const behindAt = prev?.ahead === false && ahead ? state.time : prev?.behindAt
      rivals.set(r.id, {
        ahead,
        behindAt,
        fall: r.fall,
        finish: r.finish,
        air: r.air,
        vy: r.vy,
        rocks: r.stats.rocks,
        rockTap,
        grinding: !!grind,
        skim: !!r.skim,
        bonusAt: bonusAt <= state.time ? bonusAt : prev?.bonusAt,
        eventAt: event?.time,
        s: r.s,
      })
      if (!isMe && moving && !r.fall && r.finish == null && !r.dnf) {
        const amount = clamp(1 - dist / 12) ** 2 * clamp(r.v / 16)
        if (amount > near) {
          near = amount
          side = pan
        }
        // A ski overtaking us should sound different from earning a
        // pass. Sweep down on its side, at most once per passing pack.
        if (
          behindAt === state.time &&
          state.time > lastTime &&
          state.time - lastTime <= 0.25 &&
          state.time - lastFlyby > 0.65 &&
          state.time > 3 &&
          dist < 6 &&
          !me.fall &&
          !prev.fall &&
          r.v > me.v + 1
        ) {
          const force = (1 - dist / 6) * clamp((r.v - me.v) / 10)
          hit(2490, 720, 0.62 * force, 0.29, pan, 0, noise)
          hit(850, 190, 0.71 * force, 0.44, pan, 0.035, noise)
          lastFlyby = state.time
        }
        if (
          prev?.ahead &&
          ahead === false &&
          state.time > 3 &&
          dist < 16 &&
          !me.fall &&
          state.time - lastPass > 0.9
        ) {
          lastPass = state.time
          chime(state.time - behindAt <= 5 ? [659, 988, 1318] : [523, 784], 0, pan)
        }
      }
      if (!prev || r.dnf) continue
      if (isMe && moving && !r.fall && state.time - lastTime <= 0.25) {
        if (r.skim && !prev.skim) strike(water.skim, 0.25 + 0.34 * speed, -r.lean * 0.35, 0, 1 + speed * 0.2)
        if (prev.fall) {
          strike(ski.contacts.flex, 0.32, pan, 0, 1.19)
          strike(ski.latch, 0.24, pan, 0.026, 1.12)
        }
        if (prev.grinding && !grind) strike(ski.metal, 0.17 * speed, pan, 0, 1.52)
        // A late bonus may first appear after its timestamp. Consume it once.
        if (!clip && bonusAt !== prev.bonusAt && state.time >= bonusAt && state.time - bonusAt < 0.24) {
          strike(ski.chime, 0.11, r.lean * 0.33, 0.045, r.closeBonus.carve ? 1.5 : 1.25)
        }
      }
      if (grind && moving && dist < 9) {
        const amount = grind * (isMe ? 1 : 0.38 * (1 - dist / 9))
        if (!prev.grinding) {
          strike(ski.metal, 0.32 * amount, pan, 0, 1.06 + random() * 0.08)
          strike(ski.contacts.flex, 0.49 * amount, pan, 0, 1.26)
          strike(ski.metal, 0.21 * amount, pan, 0.013, 1.48)
          hit(3150, 900, 0.21 * amount, 0.12, pan, 0, noise)
        } else if (Math.floor(prev.s / 4) !== Math.floor(r.s / 4)) {
          hit(1150 + 38 * r.v, 1150, 0.12 * amount, 0.075, pan, 0, noise)
        }
      }
      if (isMe && event && event.time !== prev.eventAt && state.time - event.time < 0.24) {
        if (event.kind === 'fruit') {
          if (event.fruit === 'miss') {
            hit(1450, 390, 0.42, 0.23, pan, 0, noise)
            chime([880, 1318], 0.045, pan)
          } else {
            const level = event.fruit === 'graze' ? 0.42 : 0.96
            strike(ski.rubber, level * 0.53, pan, 0, 0.83)
            strike(water.skim, 0.32 * level, pan, 0.004, 1.53)
            hit(1700, 430, 0.41 * level, 0.23, pan, 0.01, noise)
          }
        } else if (event.kind === 'buoys') {
          const side = -0.48 * Math.tanh(r.vx / 4)
          strike(ski.rubber, 0.42 + 0.29 * speed, side, 0, 0.72)
          strike(ski.rubber, 0.23, side, 0.073, 1.36)
          hit(810, 1770, 0.21, 0.14, side, 0.01, noise)
        } else if (event.kind === 'spinner') {
          const side = -0.48 * Math.tanh(r.vx / 4)
          strike(ski.wood, 0.41 + 0.29 * speed, side)
          strike(ski.metal, 0.26, side, 0.018, 0.84)
          hit(1840, 410, 0.38, 0.27, -side, 0.04, noise)
        } else if (event.kind === 'glade') {
          hit(2830, 420, 0.34, 0.48, pan, 0, noise)
          chime([587, 880, 1175, 1760], 0.03, pan)
        } else if (event.kind === 'grind') {
          strike(ski.contacts.flex, 0.44, pan)
          hit(1800, 850, 0.15, 0.28, pan, 0, noise)
          chime([659, 988, 1318], 0.04)
        } else if (event.kind === 'gate') {
          hit(620, 2520, 0.31, 0.28, pan, 0, noise)
          chime([784, 1175], 0.02)
        } else {
          strike(ski.rubber, 0.48, pan, 0, 0.73)
          strike(ski.contacts.pack, 0.36, pan)
        }
      }
      if (rockTap && rockTap !== prev.rockTap && dist < 10) {
        const level = isMe ? 1 : 0.45 * (1 - dist / 10)
        strike(rockImpact, 0.2 * level, pan, 0, 1.3)
        hit(2750, 540, 0.23 * level, 0.14, pan, 0, noise)
      }
      if (isMe && contact && shelter && !me.fall && Math.floor(prev.s / 2) < Math.floor(me.s / 2))
        strike(ski.wood, 0.13 * shelter * speed, me.lean * 0.3, 0, 0.75 + 0.12 * speed)
      if (isMe && contact && surface === 'dock' && !me.fall) {
        // Half-metre boards. Schedule joints between packets at ski speed.
        const period = 0.5 / max(me.v, 1)
        const boards = min(5, Math.floor(me.s * 2) - Math.floor(prev.s * 2))
        for (let j = 0; j < boards; j++)
          strike(ski.wood, 0.08 * speed, me.lean * 0.33, j * period, 0.87 + 0.16 * random())
      }
      if (r.finish != null) continue
      if (r.fall && !prev.fall && dist < 12) {
        const force = clamp(hypot(r.v, r.vx, r.vy) / 21)
        const level = (0.47 + 0.53 * force) * (isMe ? 1 : 0.46 * (1 - dist / 12))
        if (r.stats.rocks > prev.rocks) {
          strike(rockImpact, 0.83 * level, pan, 0, 1.16 - 0.28 * force)
          strike(ski.latch, 0.14 * level, pan, 0.025, 1.05)
          hit(2210, 380, 0.39 * level, 0.12, pan, 0, noise)
        } else {
          strike(ski.contacts.pack, 0.76 * level, pan, 0, 1.03 - 0.26 * force)
          strike(ski.latch, 0.4 * level, pan, 0.025, 1.22)
          hit(1850, 380, 0.54 * level, 0.52, pan, 0, noise)
        }
        if (samples.contacts)
          hit(0, 0, level * 0.75, 0.83, pan, 0.034, samples.contacts, Math.floor(random() * 4))
        const voice = force > 0.78 ? 'yell' : force > 0.3 ? 'cry' : 'puff'
        const cry = samples[voice + (random() < 0.5 ? 1 : 2)]
        if (cry && isMe) strike(cry, 0.39, 0, 0.047, 1.05)
        if (isMe) lastRoll = ctx.currentTime
      } else if (isMe && !r.fall && !prev.fall && state.time - lastImpact > 0.1) {
        if (prev.air > 0.01 && !airborne && !me.skim && !me.grind) {
          // Compensate for the descending slope, so a soft touch at high
          // speed doesn't sound like a flat landing from the same height.
          const grade = offshore
            ? 0
            : course.height(r.x, min(course.length, r.s + 0.5)) - course.height(r.x, r.s - 0.5)
          const cross = offshore ? 0 : course.height(r.x + 0.5, r.s) - course.height(r.x - 0.5, r.s)
          const normal = (r.v * grade + r.vx * cross - prev.vy) / hypot(1, grade, cross)
          const force = clamp(max(me.shock || 0, normal / 10, 0.09 * clamp(prev.air / 0.08)))
          if (force < 0.045) continue
          lastImpact = state.time
          lastLanding = ctx.currentTime
          const deck = surface === 'dock' || !!me.onDeck || !!me.support?.deck
          touchdown(ski, contactVoice, {
            force,
            speed: velocity,
            load: me.load,
            lean: me.lean,
            hard,
            deep,
            deck,
            throwL: me.throwL,
            throwR: me.throwR,
          })
          if (samples.contacts && !deck)
            hit(
              0,
              0,
              force * 0.32,
              0.66,
              me.lean * 0.35,
              0.004,
              samples.contacts,
              hard ? 14 + Math.floor(random() * 2) : 7 + Math.floor(random() * 7),
              1.09,
            )
        } else if (prev.air <= 0.01 && airborne) {
          if (samples.field && !hard) hit(0, 0, 0.97 * speed, 0.18, 0, 0, samples.field, 3.34, 1.19)
          strike(ski.contacts.release, 0.56 * speed, 0.31 * me.lean, 0, 0.91 + 0.19 * speed)
          hit(1160, 370, 0.55 * speed, 0.26, -0.23, 0.018, noise)
          hit(620, 187, 0.46 * speed, 0.38, 0.27, 0.047, noise)
        }
      }
    }
    rival(0.24 * near, 870 + 1860 * near, 0.82 + near * 0.33, side)
  }

  function resetListener(id) {
    focus = id
    slipstream = createSlipstream()
    lastFlyby = lastPass = lastImpact = lastLanding = lastRoll = -1
    rivals.clear()
  }

  // Reels have their own cuts and simulation clock. Keep the live lobby
  // soundtrack and never turn a recorded finish into a new podium award.
  function review(shot, course) {
    if (!ctx || disposed || (!shot && !clip) || (shot && (paused || muted || document.hidden))) return
    const frame = shot?.frame
    if (!shot || clip !== shot.clip || frame.time < lastTime || !rivals.size) {
      clip = shot?.clip
      // The automatic recap starts before the live podium notes have sounded.
      filmShots.clear()
      for (const bed of ski.beds) bed(0)
      slide(null, false, true)
      ski.room(0)
      resetListener(clip?.focusId)
      lastTime = frame?.time
    }
    if (paused || muted || document.hidden) return
    if (!shot) return lobbyWind()
    const me = frame.riders.find((r) => r.id === focus)
    if (!me) return
    finishContacts(frame, me, course, false)
    motion(frame, me, course)
    lastTime = frame.time
  }

  function update(state, focusId, course, split = false) {
    if (!ctx || disposed || muted || paused || document.hidden || !state) return
    if (clip) {
      if (state.phase === 'results' || state.phase === 'lobby') return
      review(null)
    }
    if (
      round !== state.round ||
      state.time < lastTime ||
      (phase !== state.phase && (phase === 'results' || (phase === 'race' && state.phase !== 'results')))
    )
      shots.clear()
    const me = state.riders.find((r) => r.id === focusId)
    // Split view hands off to the other rider on the exact frame of the
    // splash. Resolve contacts before either focus or podium clears history.
    if (phase === 'race' && round === state.round && (state.phase === 'race' || state.phase === 'results')) {
      const listener = focus === focusId ? me : state.riders.find((r) => r.id === focus)
      if (listener && focusId != null && state.time >= lastTime)
        finishContacts(state, listener, course, split)
    }
    if (state.phase !== phase || state.round !== round) {
      if (state.phase === 'race' && phase === 'countdown') strike(startTone, 0.15, 0)
      if (state.phase === 'results' && phase === 'race') {
        const won = me?.finish != null && !state.riders.some((r) => r.finish != null && r.finish < me.finish)
        chime(won ? [523, 659, 784, 1047, 1318] : [523, 659, 784], 1.05)
      }
      if (phase === 'race') for (const bed of ski.beds) bed(0)
      phase = state.phase
      round = state.round
      count = null
      rivals.clear()
      soundtrack()
    }
    if (phase === 'countdown' && count !== Math.ceil(state.remaining)) {
      count = Math.ceil(state.remaining)
      if (count > 0 && count <= 2) hit(0, 0, 0.11, 0.17, 0, 0, startTone, 0, 0.58)
    }
    if (phase === 'race' && (focus !== focusId || state.time < lastTime || !rivals.size))
      resetListener(focusId)
    if (me && phase === 'race') motion(state, me, course)
    else {
      if (phase === 'race') for (const bed of ski.beds) bed(0)
      ski.room(0)
      lobbyWind()
      slide(null)
    }
    lastTime = state.time
  }

  let removeMenu
  function dispose() {
    removeMenu?.()
    disposed = true
    document.removeEventListener('visibilitychange', visibility)
    loading.abort()
    silence()
    if (track) {
      track.removeAttribute('src')
      track.load()
    }
    ctx?.close().catch(() => {})
  }
  function toggleMusic() {
    musicEnabled = !musicEnabled
    storage.setItem('music', musicEnabled ? 'on' : 'off')
    if (ctx) soundtrack()
  }

  return {
    unlock,
    mute,
    pause,
    update,
    review,
    dispose,
    toggleMusic,
    get context() {
      return ctx
    },
    get musicEnabled() {
      return musicEnabled
    },
  }
}
