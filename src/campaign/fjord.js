import { language, decimal } from '../i18n.js'
import { createCourse } from '../rush/course.js'
import { startTrial } from '../rush/trial.js'
import { playableWardrobe } from '../wardrobe-play.js'
const say = (nb, en) => (language === 'nb' ? nb : en)
// Upper route from test/rush-sector.test.mjs. Steer until the first exit.
// All movement, contacts and marks come from the ordinary trial.
function glade(tick) {
  if (tick < 168) return 0
  if (tick < 258) return 1
  return (tick >= 288 && tick < 312) || tick >= 342 ? -1 : 0
}
export function create() {
  const course = createCourse(547451)
  const player = { id: 'solo', start: 0, name: '', color: playableWardrobe().color }
  let trial, view, sound, armed, post, result, jump, half
  function reset() {
    trial = startTrial(course, player, null)
    armed = jump = half = false
    result = null
    post = 0
    trial.advance(3)
  }
  function step(input) {
    if (result) return
    const tick = trial.frame.tick
    if (input.demo || (input.guided && input.right && tick < 168)) armed = true
    jump ||= input.action
    half = !half
    if (half) return
    const steer = Number(!!input.right) - Number(!!input.left)
    const tilt = Number(!!input.down) - Number(!!input.up)
    trial.control(armed && tick < 375 ? { steer: glade(tick) } : { steer, tilt, jump })
    jump = false
    trial.advance(1 / 60)
    if (!trial.result) return
    const marks = trial.carves + trial.shortcuts
    const ms = trial.splits[2]
    result = {
      won: ms != null && marks > 0,
      stats: { marks, ms, gold: Number(trial.result.rank === 0) },
      detail:
        ms == null
          ? say('Tiden gikk ut. Følg sporet til vannet.', 'Time ran out. Follow the trail to open water.')
          : !marks
            ? say(
                'Ingen merker. Vent på «Hold →» og slipp på signalet.',
                'No mark. Wait for “Hold →” and release on cue.',
              )
            : (ms / 1000).toFixed(3).replace('.', decimal) + say(' s · Merker ', ' s · Route marks ') + marks,
    }
    return result
  }
  function hud() {
    const rider = trial.frame.riders[0]
    const { s, fall } = rider
    const [upper, lower] = course.glades
    const marked = trial.carves + trial.shortcuts > 0
    if (fall) return (marked ? '✓ ' : '0/1 · ') + say('Slipp · Snart på beina', 'Release · Recovering')
    if (marked) {
      if (trial.shortcuts && s < upper.exit + 35 && !armed)
        return say('✓ Hold ← inn på løypa', '✓ Hold ← to rejoin')
      if (s < upper.exit + 65 && !armed) return say('✓ Slipp · Mot fjorden', '✓ Release · Reach the fjord')
      return say('✓ Merke · Kjør til fjorden', '✓ Mark · Reach the fjord')
    }
    if (armed && trial.frame.tick < 375) return say('→ Følger øvre snarvei', '→ Following upper shortcut')
    // Approach distances on 547451. A sustained turn from the start sends
    // the ski wide. Let it coast through the gate after a short steering hold.
    if (s < upper.start - 17) return say('0/1 · Vent på signalet', '0/1 · Wait for the cue')
    if (s < upper.start + 37) return say('0/1 · Hold →', '0/1 · Hold →')
    if (s <= upper.exit) return say('0/1 · Slipp nå!', '0/1 · Release now!')
    if (s < lower.start - 22) return say('0/1 · Ny sjanse til venstre', '0/1 · Next chance on the left')
    if (s < lower.start + 32) return say('0/1 · Hold ←', '0/1 · Hold ←')
    if (s <= lower.exit) return say('0/1 · Slipp nå!', '0/1 · Release now!')
    return say('0/1 · Sving i le for bonus', '0/1 · Carve in shelter for a bonus')
  }
  async function load(canvas) {
    const [{ makeView }, { ridersReady }, { createSound }] = await Promise.all([
      import('../rush/view.js'),
      import('../rush/riders.js'),
      import('../rush/sound.js'),
    ])
    view = await makeView(canvas, document.createElement('div'), () => player.id)
    await Promise.all([view.ready, ridersReady])
    view.setCourse(course)
    sound = createSound(true, false)
  }
  function draw(phase, time, dt) {
    if (result) post += dt
    const shot = trial.picture()
    view.draw(post ? { ...shot, time: trial.frame.time + post } : shot, player.id, trial.frame.phase)
    if (phase === 'run') sound.update(trial.frame, player.id, course)
  }
  reset()
  return {
    load,
    reset,
    step,
    hud,
    draw,
    audio(enabled) {
      sound.mute(!enabled)
      sound.pause(!enabled)
      return sound.context
    },
    silence() {
      sound.pause(true)
    },
  }
}
