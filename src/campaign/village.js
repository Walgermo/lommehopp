// Local stops use the same 120 Hz input masks, collision events and landing
// grades as free play. No nickname, replay, daily challenge or record writes.
import { language, trickLabel } from '../i18n.js'
import * as park from '../park/physics.js'
import { advance, freshRun } from '../krasj/run.js'
import { crashRate } from '../krasj/cinematic.js'
import { OBJECTS, routeX } from '../krasj/layout.js'
import * as cabin from '../krasj/hytta/physics.js'
import { direction, direct } from '../krasj/hytta/direction.js'
import { achievements } from '../krasj/hytta/records.js'
import { expanded } from '../krasj/hytta/profile.js'
import { courseRun, SWEET, gatesFor } from '../pond/physics.js'
import { stepWithTrail } from '../pond/wake.js'

const say = (nb, en) => (language === 'nb' ? nb : en)
function controls(i) {
  return (i.up ? 1 : 0) | (i.down ? 2 : 0) | (i.left ? 4 : 0) | (i.right ? 8 : 0) | (i.action ? 16 : 0)
}

function tricks() {
  const run = park.createRun()
  let flip = 0
  return {
    run,
    step(input) {
      const keys = controls(input)
      if (!input.guided) flip = 0
      if (input.demo || (input.guided && (input.up || input.down))) flip = input.up && !input.demo ? 1 : 2
      // An early press can arm a single rotation. Stop applying torque
      // near a full turn and let the real landing forecast judge it.
      const assisted = input.demo || (input.guided && flip)
      const rotation = run.flight < 1 ? flip : 0
      const before = run.results.length
      park.step(run, assisted ? rotation : keys)
      if (run.results.length !== before) flip = 0
    },
    hud() {
      const landed = run.results.at(-1)
      const earned = run.results.some((j) => j.points > 0)
      const bonus = say('✓ Triks landet · Bonus', '✓ Trick landed · Bonus')
      if (landed && (run.results.length === 3 || run.tick - run.landedAt < park.HZ * 1.5)) {
        if (landed.points) return trickLabel(landed.label) + ' · +' + landed.points
        if (earned) return say('✓ Trikset teller fortsatt', '✓ Earlier trick counts')
        if (landed.crash) return say('Fall · slipp på signal', 'Fall · release on cue')
        return say('Rett hopp · prøv en salto', 'Straight jump · try a flip')
      }
      if (run.ready && !flip && run.lastMask & 15) return say('Slipp nå!', 'Release now!')
      if (run.ready) return trickLabel(run.trick)
      if (flip) return say('Salto klar', 'Flip armed')
      if (earned) return bonus + ' ' + (run.results.length + 1) + '/3'
      return say('Salto med ↑ eller ↓', 'Flip with ↑ or ↓') + ' · ' + (run.results.length + 1) + '/3'
    },
    canClaim() {
      return run.results.some((j) => j.points > 0)
    },
    result(claim = false) {
      if (!run.done && !(claim && this.canClaim())) return
      const landed = run.results.filter((j) => j.points > 0)
      const stats = {
        tricks: landed.length,
        variety: new Set(landed.map((j) => j.label)).size,
        points: run.score,
      }
      const detail = landed.length
        ? trickLabel(landed[0].label) + ' · ' + run.score + ' p'
        : run.results.some((j) => j.crash)
          ? say('Slipp ved en hel rotasjon før landing.', 'Release after one rotation, before landing.')
          : say('Hold ↓ i svevet for en baklengs salto.', 'Hold ↓ in the air for a backflip.')
      return { won: landed.length > 0, detail, stats }
    },
  }
}

const panes = OBJECTS.filter((o) => o.zone === 'cafe' && o.kind === 'glass')
const lastWindow = Math.max(...panes.map((o) => o.s))
function cafe() {
  const run = freshRun()
  let steer = false,
    mask = 0
  const hit = () => panes.some((p) => run.broken[p.id])
  return {
    run,
    rate: crashRate,
    step(input) {
      steer = input.guided && (steer || input.right)
      if (input.demo || (input.guided && steer)) {
        // Follow the right-hand approach using regular steering taps.
        if (run.tick % 9 === 0) {
          const offset = routeX(run.s + run.v * 0.14, 1) - run.x - run.vx * 0.11
          mask = Math.abs(offset) < 0.52 ? 0 : offset < 0 ? 4 : 8
        }
        advance(run, mask)
      } else advance(run, controls(input))
    },
    hud() {
      if (hit()) return say('Kafé Sol · kjede ×', 'Café window · chain ×') + run.bestCombo
      if (run.s >= lastWindow) return say('Venter på kjeden …', 'Resolving chain…')
      if (steer) return say('Mot Kafé Sol →', 'Approaching Café Sol →')
      if (run.x > 13.5) return say('Slipp · sikt mot glasset', 'Release · aim for glass')
      return say('Styr mot høyre → Kafé Sol', 'Steer right → Kafé Sol')
    },
    result() {
      // Stop just past the café. Leave time for flying props to break a
      // pane, including the final secondary impacts in the same chain.
      if (
        !run.done &&
        (run.s < lastWindow + 17 || run.pending.some((p) => OBJECTS[p.id].s <= lastWindow + 5))
      )
        return
      const won = hit()
      const detail = won
        ? say('Vindu knust · kjede ×', 'Window smashed · chain ×') + run.bestCombo
        : say(
            'Hold → i omtrent halvannet sekund fra start, og slipp.',
            'Hold → for about 1.5 seconds from the start, then release.',
          )
      return { won, detail, stats: { chain: run.bestCombo } }
    },
  }
}

function firstClass() {
  if (expanded) throw new Error(say('Bruk den vanlige hytta.', 'Use the standard cabin.'))
  const run = cabin.freshRun()
  const shot = direction()
  const chandelier = () =>
    say('Lysekrone truffet!', 'Chandelier hit!') + (run.secondary ? ' · Bonus +' + run.secondary : '')
  let high = false,
    hit = false
  return {
    run,
    shot,
    rate: () => shot.rate,
    step(input, reduced) {
      high = input.guided && (high || input.up)
      const mask = input.demo || (input.guided && high) ? 1 : controls(input) & 15
      const before = run.events.length
      cabin.step(run, run.jumpAt < 0 ? mask : 0)
      direct(shot, run, reduced)
      if (!hit && run.events.length !== before) hit = achievements(run).includes('swing')
    },
    hud() {
      if (hit) return chandelier()
      if (run.jumpAt >= 0) return say('Mot lysekrona', 'Target · chandelier')
      if (high) return say('Høy sats klar', 'High launch armed')
      return say('Hold ↑ mot kanten', 'Hold ↑ to the lip')
    },
    canClaim: () => hit,
    result(claim = false) {
      // After a hit, waiting lets debris add to the secondary count.
      if (!run.done && (hit ? !claim : !run.finishAt)) return
      return {
        won: hit,
        stats: { secondary: run.secondary },
        detail: hit
          ? chandelier()
          : say(
              'Hold deg midt i sporet og hold ↑ til du letter.',
              'Stay in the centre and hold ↑ until takeoff.',
            ),
      }
    },
  }
}

function pond() {
  const run = courseRun('bay', 'open')
  const gates = gatesFor(run.course)
  let trim = false
  return {
    run,
    balance() {
      if (run.phase !== 'water' || run.crash || run.success) return null
      return (run.trim - run.target) / SWEET
    },
    step(input) {
      trim = input.guided && (trim || input.down || input.up)
      let mask = controls(input) & 15
      if (input.demo || (input.guided && trim)) {
        const lift = run.phase === 'snow' ? 1 : run.target - run.trim > SWEET / 2 ? 2 : 0
        mask = (mask & 12) | lift
        // Demonstrate the yellow route. In a guided attempt only the tip
        // angle is assisted. The player remains in charge of steering.
        if (input.demo) {
          const target = run.phase === 'water' ? gates[run.results.length] : null
          const d = (target?.x ?? 0) - run.x - run.vx * 0.16
          mask = lift | (d > 0.18 ? 8 : d < -0.18 ? 4 : 0)
        }
      }
      stepWithTrail(run, mask)
    },
    hud() {
      const gates = say('Porter ', 'Gates ') + Math.min(2, run.hits) + '/2'
      if (run.crash) return gates + ' · ' + say('Plask!', 'Splash!')
      if (run.success) return gates + ' · ' + say('På snø!', 'On snow!')
      if (run.phase === 'snow') {
        if (trim) return say('Skitupphjelp på', 'Auto trim on')
        if (run.s >= 44) return say('Slipp ↑ ved vannet', 'Release ↑ at the water')
        return say('Hold ↑ på snøen', 'Hold ↑ on snow')
      }
      if (!trim && Math.abs(run.target - run.trim) > SWEET)
        return (
          gates +
          ' · ' +
          (run.trim < run.target
            ? say('Trykk ↓ kort', 'Tap ↓ briefly')
            : say('Trykk ↑ kort', 'Tap ↑ briefly'))
        )
      return (
        gates +
        ' · ' +
        (run.hits >= 2 ? say('Nå til land', 'Reach the bank') : say('Hold kursen', 'Hold course'))
      )
    },
    result() {
      if (!run.done) return
      const stats = { gates: run.hits, centres: run.results.filter((g) => g.center).length }
      const won = run.success && run.hits >= 2
      let detail
      if (won) detail = say('På land · porter ', 'On shore · gates ') + run.hits + '/5'
      else if (run.success)
        detail = say(
          'På land! Treff minst to porter underveis.',
          'On shore! Pass at least two gates along the way.',
        )
      else if (run.crash === 'edge')
        detail = say(
          'Kortere styretrykk holder deg unna kanten.',
          'Use shorter turns to stay away from the edge.',
        )
      else if (run.crash === 'slow')
        detail = say('Hold ↑ på snøen og ta korte svinger.', 'Hold ↑ on snow and make shorter turns.')
      else if (run.crash === 'stall')
        detail = say('Senk tuppen med ↑ for å beholde farten.', 'Lower the tip with ↑ to keep your speed.')
      else detail = say('Løft tuppen med korte trykk på ↓ på vannet.', 'Tap ↓ to lift the tip on the water.')
      return { won, detail, stats }
    },
  }
}

const stops = { park: tricks, cafe, cabin: firstClass, pond }
export function create(id) {
  const make = stops[id]
  let stop = make(),
    view,
    remaining = 0,
    result,
    action = false
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
  const rate = () => stop.rate?.(stop.run, !!reduced?.matches) ?? 1
  return {
    async load(canvas) {
      const { loadView } = await import('./village-views.js')
      view = await loadView(id, canvas, make)
    },
    reset() {
      stop = make()
      remaining = 0
      action = false
      result = undefined
      view?.reset(stop.run)
    },
    step(input) {
      if (result) return
      if (input.claim && !input.demo && stop.canClaim?.()) {
        result = stop.result(true)
        return result
      }
      action ||= input.action
      remaining++
      const stride = 1 / rate()
      if (remaining < stride) return
      remaining -= stride
      view?.before(stop)
      stop.step(action && !input.action ? { ...input, action: true } : input, !!reduced?.matches)
      action = false
      result = stop.result()
      if (result && !result.won) result.stats = {}
      return result
    },
    draw(phase, time, dt) {
      view?.draw(stop, phase, time, dt, rate(), Math.min(1, remaining * rate()))
    },
    audio(enabled) {
      return view?.audio(enabled)
    },
    silence() {
      view?.audio(false)
    },
    canClaim: stop.canClaim && (() => !result && stop.canClaim()),
    balance: stop.balance && (() => stop.balance()),
    hud: () => stop.hud(),
  }
}
