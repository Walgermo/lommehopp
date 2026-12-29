// A local run on the ordinary downhill, Freeride or ski jump. Never boot the
// ranked game shell. The same input path drives live runs and the line preview.
import { renderPose } from '../core/fixed-step.js'
import { recordSnowFrame } from '../edge-spray.js'
import { crossing, passed, rock, rockClearance } from '../fjell-lines.js'
import { forkEntry, outer, startFree, stepFree } from '../freeride.js'
import { resolveWeatherName, tiers } from '../graphics.js'
import { language, decimal } from '../i18n.js'
import { createJump, EDGE, HILL, stepJump, styleMarks } from '../jump.js'
import { classic } from '../jump-hills.js'
import { controls, createRun, LENGTH, METRE, SECOND, step as downhill } from '../physics.js'
import { storage } from '../storage.js'
import { cmToEdge, timingPhase } from '../timing.js'
import { playableWardrobe } from '../wardrobe-play.js'
import { createDescent } from '../wild.js'

const say = (nb, en) => (language === 'nb' ? nb : en)
const number = (n, precision) => n.toFixed(precision).replace('.', decimal)
const miss = (detail) => ({ won: false, detail, stats: {} })
const win = (detail, stats) => ({ won: true, detail, stats })

// One demonstrated centre-start steering pulse on this version of the mountain.
// Only the actual exit event from stepFree earns the stamp.
const turnAt = 420,
  releaseAt = 760
const lineName = (line) => (line < 0 ? say('Pudder', 'Powder') : say('Stup', 'Drop'))

function forkResult(r) {
  if (r.exitTick)
    return win(
      lineName(r.line) +
        (r.line < 0 ? say(' → Over steinen', ' → Over the rock') : say(' → Luftpost', ' → Air mail')),
      { line: r.line },
    )
  if (r.status === 'crash')
    return miss(say('Du falt. Slipp svingen tidligere.', 'You fell. Release the turn sooner.'))
  if (r.s >= forkEntry && !r.line && Math.abs(r.x) > outer)
    return miss(say('Du svingte for langt. Slipp tidligere.', 'You went too wide. Release the turn sooner.'))
  if (r.s >= forkEntry && !r.line)
    return miss(
      say(
        'Du bommet på første port. Sving mellom flaggene.',
        'Missed the first gate. Aim between the flags.',
      ),
    )
  // The scorer still allows a clean landing beyond the second pair of flags.
  if (r.missedLine || r.s >= 182)
    return miss(say('Følg samme spor og land mykt.', 'Stay in the same lane and land softly.'))
}

function jumpResult(r, late) {
  if (r.status === 'running') return
  const marks = styleMarks(r)
  if (!marks) return miss(say('Du falt. Prøv en lavere bom.', 'You fell. Try a lower gate.'))
  if (late || (r.trigger !== null && !marks.takeoff && timingPhase(cmToEdge(r.trigger)) !== 'early'))
    return miss(say('For sent. Sats på signalet før kanten.', 'Too late. Push on the cue before the lip.'))
  if (r.trigger === null)
    return miss(say('Du landet uten sats. Vent på signalet før kanten.', 'No push. Watch for the cue before the lip.'))
  if (!marks.takeoff) return miss(say('For tidlig. Vent på «Sats nå!»', 'Too early. Wait for “Push now!”'))
  return win(number(r.cm / 100, 2) + say(' m fra bom ', ' m from gate ') + r.gate, { cm: r.cm, gate: r.gate })
}

export function create(id) {
  const jump = id === 'jump'
  const hop = id === 'rock'
  const mountain = id === 'fork' ? createDescent(794401, 5) : undefined
  const pose = renderPose([
    'x',
    'y',
    's',
    'yaw',
    'pitch',
    'roll',
    'lean',
    'trim',
    'bank',
    'sink',
    'vx',
    'v',
    'vy',
    'snowRoll',
  ])
  let scene, sound, playing, marker, followFlags
  let late, early, windowPassed
  let run, pin, frames, post, elapsed, ticks, armed, side, clearance, result, guided, jumpCue, impact

  async function load(canvas) {
    const [{ makeScene }, effects] = await Promise.all([import('../scene.js'), import('../audio.js')])
    sound = effects
    sound.pauseMusic(true)
    scene = await makeScene(canvas, jump, mountain, { clearBranches: !jump && !mountain })
    const params = new URLSearchParams(location.search)
    const tier = params.get('grafikk') || storage.getItem('graphics')
    scene.environment(
      resolveWeatherName(params, storage.getItem('light')),
      tiers.includes(tier) ? tier : scene.defaultTier,
    )
    const { model, color, outfit } = playableWardrobe()
    scene.setType(model, outfit)
    scene.setColor(color)
    if (mountain) {
      const { followFork } = await import('../fri-flags.js')
      followFlags = followFork(mountain, scene.mountGuide)
    }
    if (hop) {
      const { fjellMarkers } = await import('../fjell-markers.js')
      marker = fjellMarkers('rock', scene.mountGuide, [rock])
      marker.state(true)
    }
    await scene.ready
  }

  function reset(start = 0) {
    pin = jump ? Math.round(start) : id === 'summit' ? start : 0
    run = mountain ? startFree(pin, mountain) : jump ? createJump(pin, classic) : createRun(pin)
    frames = []
    post = elapsed = ticks = side = 0
    armed = guided = jumpCue = false
    late = early = windowPassed = false
    result = clearance = impact = undefined
    marker?.state(true)
    pose.cut()
  }

  function finishHill() {
    if (run.status === 'running') return
    if (run.status === 'crash')
      return miss(
        hop
          ? say('Du falt. Hold rett kurs mot mål.', 'You fell. Keep a straight line to the finish.')
          : say('Prøv å slippe fra midten.', 'Try releasing from the centre.'),
      )
    if (hop) {
      return win(number(clearance, 1) + say(' cm over streken', ' cm above the bar'), { clearance })
    }
    return win('Granskaret · ' + number(run.ms / 1000, 3) + ' s', { ms: run.ms, pin })
  }

  function tick(input, steer, slow) {
    const r = run
    const trim = Number(!!input.down) - Number(!!input.up)
    const prior = frames.at(-1)
    pose.before(r)
    if (mountain) {
      const lean = guided ? (r.tick >= turnAt && r.tick < releaseAt ? side : 0) : steer
      stepFree(r, lean, mountain)
    } else if (jump) {
      const gap = cmToEdge(r.s)
      if (!jumpCue && !r.took && gap <= 22 && r.trigger === null) {
        jumpCue = true
        if (playing) sound.tone(640)
      }
      const push = armed && r.trigger === null && (!guided || gap <= 10)
      const pitch = input.demo ? (r.airSteps < 25 || r.air < 2.4 ? -1 : 0) : -trim || steer
      stepJump(r, r.took ? pitch : push ? 2 : 0)
      if (r.trigger !== null) armed = false
    } else if (hop) {
      const lean = guided ? 0 : steer
      const lit = rockClearance(r, controls(lean, guided ? 0 : trim))
      if (playing && !jumpCue && lit) sound.tone(640)
      if (jumpCue && !lit) windowPassed = true
      jumpCue = lit
      const pop = armed && (!guided || lit)
      if (pop && !lit) {
        late = windowPassed
        early = !late
      }
      downhill(r, controls(lean, guided ? 0 : trim, pop))
      if (pop) armed = false
    } else downhill(r, 0)
    const frame = recordSnowFrame(r, prior, elapsed)
    frames.push(frame)
    if (hop && prior?.s < rock.s && r.s >= rock.s) {
      const point = crossing([prior, frame], rock.s)
      const clear = passed(rock, point)
      if (clear) clearance = Math.round((point.air - rock.height) * METRE * 1000) / 10
      marker?.crossed(0, clear)
      // The bar cannot be cleared once the ski has crossed it.
      if (!clear) {
        if (Math.abs(point.x - rock.x) > rock.radius)
          return miss(say('Hold rett kurs mot streken.', 'Stay straight to cross the bar.'))
        // The foam prop has no collider. Score at its centre, but freeze the
        // recap just before the ski tip reaches its uphill face.
        impact = frames.findLast((f) => f.s <= rock.s - 2.5)
        if (late)
          return miss(say('For sent. Hopp idet signalet vises.', 'Too late. Jump as the cue appears.'))
        if (early) return miss(say('For tidlig. Vent på «Hopp nå!»', 'Too early. Wait for “Jump now!”'))
        return miss(say('Du kom ikke over streken.', 'You didn’t clear the bar.'))
      }
    }
    if (playing) {
      if ((r.trigger != null && prior?.trigger == null) || (r.hopLaunch && !prior?.hopLaunch))
        sound.takeoffInput(r)
      if (r.took && !prior?.took) sound.releaseSki(r)
      if (frame.snowContact === 'landing') sound.land(r, slow)
      if (r.exitTick === r.tick) sound.moveAward(r)
      if (mountain && (r.tick === turnAt || r.tick === releaseAt)) sound.tone(640)
    }
    return mountain ? forkResult(r) : jump ? jumpResult(r, late) : finishHill()
  }

  function step(input) {
    if (result) return
    guided = input.guided || input.demo
    const steer = Number(!!input.right) - Number(!!input.left)
    if (mountain && guided && !side) side = input.demo ? (input.side === -1 ? -1 : 1) : steer
    if (jump && run.took && input.action && run.trigger === null) late = true
    if ((hop || jump) && (input.action || input.demo)) armed = true
    // 120 Hz wall clock → 120 Hz in toy-scale units, including the same
    // final slow motion as the original disciplines. Retain sub-tick taps.
    const slow = jump
      ? run.took && run.flight > 10 * HILL && run.air < 3 * HILL
      : !mountain && run.s >= LENGTH - 11
    // Give a manual player roughly half a second to respond to the visible
    // cue. Change playback only. Each press still takes the next physics tick.
    const pushWindow = jump && !run.took && run.trigger === null && cmToEdge(run.s) <= 22
    const rate = jump ? (slow || pushWindow ? 0.1 : 0.24) : slow ? 0.125 : hop && jumpCue ? 0.18 : 0.5
    elapsed += 1 / 120
    ticks += rate / SECOND
    while (ticks >= 1 && !result) {
      ticks--
      result = tick(input, steer, slow)
    }
    return result
  }

  function hud() {
    const r = run
    if (mountain) {
      if (r.line) return lineName(r.line) + say(' · Land mykt', ' · Land softly')
      if (r.tick >= releaseAt) return say('Slipp nå!', 'Release now!')
      if (r.tick >= turnAt)
        return side
          ? (side < 0 ? '← ' : '→ ') + lineName(side * mountain.wind)
          : say('Sving nå!', 'Turn now!')
      if (side) return lineName(side * mountain.wind) + say(' · Klar', ' · Ready')
      const left = lineName(-mountain.wind),
        right = lineName(mountain.wind)
      return (guided ? say('Velg ', 'Pick ') : say('Vent · ', 'Wait · ')) + '← ' + left + ' · ' + right + ' →'
    }
    if (jump) {
      if (r.took) return number((r.s - EDGE) * METRE, 2) + ' m'
      if (r.trigger !== null) return say('Sats', 'Push') + ' · ' + Math.round(cmToEdge(r.trigger)) + ' cm'
      if (armed) return say('Sats klar', 'Push armed')
      const cm = cmToEdge(r.s)
      if (cm <= 22) return say('Sats nå!', 'Push now!')
      return cm <= 60
        ? say('Gjør deg klar', 'Get ready')
        : Math.ceil(cm) + say(' cm til kanten', ' cm to lip')
    }
    if (hop && r.s < rock.s) {
      if (r.hopLaunch) return say('I lufta', 'In flight')
      if (armed) return say('Hopp klart', 'Jump armed')
      if (jumpCue) return say('Hopp nå!', 'Jump now!')
      if (windowPassed) return say('For sent', 'Too late')
      return r.s >= 215
        ? say('Gjør deg klar', 'Get ready')
        : Math.ceil((rock.s - r.s) * METRE) + say(' m til hopp', ' m to jump')
    }
    if (hop) return clearance == null ? say('Bom', 'Miss') : '+' + number(clearance, 1) + ' cm'
    return number(run.ms / 1000, 3) + ' s'
  }

  function draw(phase, time, dt) {
    if (phase === 'result') post += dt
    if (phase === 'run') scene.adapt(dt)
    const rider = impact ?? (phase === 'run' && !result ? pose.sample(run, ticks) : run)
    marker?.update(run)
    followFlags?.(rider.s)
    const frame = scene.frame(rider, phase, time)
    frame.frames = frames
    frame.post = post
    const snow = scene.draw(frame)
    if (playing && phase === 'run' && !result) {
      sound.ambience(run, false, mountain)
      sound.avalanche(snow, false)
    }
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

  reset()
  return { load, reset, step, draw, hud, silence, audio }
}
