// Loaded only for a visible stage. The simulation and practice preview can
// run without Three, the DOM, audio contexts, profile data or a score ticket.
import { interpolator } from '../krasj/interpolation.js'
import { OBJECTS } from '../krasj/layout.js'
import { motionFrames } from '../krasj/hytta/direction.js'

async function park(canvas) {
  const [{ makeView }, { makeAudio }] = await Promise.all([
    import('../park/view.js'),
    import('../park/audio.js'),
  ])
  const draw = await makeView(canvas)
  return {
    sound: makeAudio(),
    warm: draw.prewarm,
    draw({ run }, phase, time) {
      draw(run, time, phase)
      this.sound.update(run, phase)
    },
  }
}

async function cafe(canvas) {
  const [{ makeView }, { createAudio }] = await Promise.all([
    import('../krasj/view.js'),
    import('../krasj/audio.js'),
  ])
  const view = await makeView(canvas)
  const motion = interpolator(OBJECTS.length, 'air')
  return {
    sound: createAudio(),
    warm: view.prewarm,
    before({ run }) {
      motion.before(run)
    },
    draw({ run }, phase, time, dt, rate, alpha) {
      const image = phase === 'run' && run.tick ? motion.sample(run, alpha) : run
      view.draw(
        image,
        phase === 'ready' ? time : image.tick / 120,
        phase,
        undefined,
        undefined,
        undefined,
        phase === 'run',
      )
      this.sound.update(run, phase, rate)
    },
  }
}

async function cabin(canvas) {
  const [{ makeView }, { createAudio }, { programmeVideo }] = await Promise.all([
    import('../krasj/hytta/view.js'),
    import('../krasj/hytta/audio.js'),
    import('../krasj/hytta/television.js'),
  ])
  const tv = programmeVideo()
  const view = await makeView(canvas, tv, { keepRider: true })
  const motion = motionFrames()
  return {
    // Keep the optional television insert silent in this short mission.
    sound: createAudio(),
    warm: view.prewarm,
    before({ run, shot }) {
      motion.before(run, shot)
    },
    pause() {
      tv.pause()
    },
    draw({ run, shot }, phase, time, dt, rate, alpha) {
      const moving = phase === 'run' && run.tick > 0
      const image = moving ? motion.sample(run, alpha) : run
      if (moving) motion.shot.age = (image.tick - motion.shot.cut) / 120
      view.draw(
        image,
        phase === 'ready' ? time : image.tick / 120,
        phase,
        dt,
        moving ? motion.shot : shot,
        rate,
        false,
      )
      this.sound.update(run, phase, view.camera, dt, rate)
    },
  }
}

async function pond(canvas) {
  const [{ makeView }, { createAudio }] = await Promise.all([
    import('../pond/view.js'),
    import('../pond/audio.js'),
  ])
  const view = await makeView(canvas)
  return {
    sound: createAudio(),
    warm: () => view.prewarm('bay'),
    reset(run) {
      view.reset()
      this.sound.reset(run)
    },
    draw({ run }, phase, time) {
      const mode = phase === 'run' ? 'play' : phase
      view.draw(run, phase === 'ready' ? time : run.tick / 120, mode)
      this.sound.update(run, mode)
    },
  }
}

const views = { park, cafe, cabin, pond }
export async function loadView(id, canvas, make) {
  const scene = await views[id](canvas)
  const sound = scene.sound
  const mute = sound.mute ?? sound.setMuted
  const music = sound.music ?? sound.setMusic
  music(false)
  function audio(enabled) {
    mute(!enabled)
    if (enabled) return sound.unlock()
    scene.pause?.()
  }
  audio(false)
  // Exercise the shaders on a separate run. Never advance a player's attempt.
  const start = make()
  const ready = () => scene.draw(start, 'ready', 0, 0, 1, 0)
  await scene.warm([
    ready,
    () => {
      const preview = make()
      const at = { park: 480, cafe: 580, cabin: 540 }[id]
      for (let tick = 0; tick < at; tick++) {
        scene.before?.(preview)
        preview.step({ demo: true }, false)
      }
      scene.draw(preview, 'run', at / 120, 1 / 60, 1, 0)
    },
    ready,
  ])
  scene.reset?.(start.run)
  return {
    audio,
    draw: scene.draw.bind(scene),
    before: (stop) => scene.before?.(stop),
    reset: (run) => scene.reset?.(run),
  }
}
