// Discipline of the main game page, from the URL: Fjellside (race), Hoppbakke
// (jump), Frikjøring on a seeded mountain (fri) or the timed descent (tur).

import { language, decimal, t as tr } from '../i18n.js'
import { venue } from '../jump-hills.js'
import { formatPoints } from '../jump-score.js'
import { createArchivedDescent } from '../archived-descent.js'
import { createDescent, TOUR_VERSION } from '../wild.js'
import { dailySeed, mountainName, validSeed, createMountain, startFree, stepFree } from '../freeride.js'
import { createJump, stepJump, EDGE, HILL } from '../jump.js'
import { LIMIT } from '../wild.js'
import { createRun as race, step as ski, clamp, LENGTH as raceLength } from '../physics.js'

export const params = new URLSearchParams(location.search)
export const route = location.pathname.split('/')[1]
export const home = !route || route === 'index.html'
export const jump = route === 'hopp' || (home && params.has('hopp'))
export const free = route === 'tur' || route === 'fri' || (home && !jump && params.has('fri'))
export const endless = free && route !== 'fri' && !(params.has('review') && params.has('legacy'))
export const rawSeed = Number(
  route === 'tur' || route === 'fri' ? location.pathname.split('/')[2] : params.get('fri'),
)
export const seed = validSeed(rawSeed) ? rawSeed : dailySeed()
export const archive = endless && params.has('review') && params.has('archive')
export const version = !endless ? 1 : archive ? Number(params.get('archive')) : TOUR_VERSION
export const mountain = endless
  ? version === 1
    ? createArchivedDescent(seed)
    : createDescent(seed, version)
  : free
    ? createMountain(seed)
    : undefined
export const LENGTH = mountain?.LENGTH ?? raceLength
export const sport = endless ? 'tur' : free ? 'fri' : jump ? 'jump' : 'race'
export function boardFor(sport, seed) {
  const seeded = sport === 'tur' || sport === 'fri'
  const competition = seeded ? '?sport=' + sport + '&seed=' + seed : sport === 'jump' ? '?sport=jump' : ''
  return {
    sport,
    competition,
    rankingQuery: sport === 'jump' ? competition + '&scoring=points' : competition,
    fallQuery: (competition || '?sport=race') + '&scoring=fall',
    course: seeded
      ? tr('Frikjøring · ') + mountainName(seed) + ' · ' + seed
      : sport === 'jump'
        ? tr('Hoppbakke · Hagehoppet')
        : tr('Fjellside · Granskaret'),
  }
}
export const currentBoard = boardFor(sport, seed)
export const competition = currentBoard.competition,
  rankingQuery = currentBoard.rankingQuery,
  fallQuery = currentBoard.fallQuery
export const legacyDuel = jump && /^\/hopp\/\d+$/.test(location.pathname)
/**
 * The rules that differ between the four disciplines, in one table instead of
 * `jump`/`free`/`endless` branches through the game (a strategy object per
 * discipline). Add a discipline by adding a row; the game reads `discipline`.
 * @typedef {object} Discipline
 * @property {'race' | 'jump' | 'fri' | 'tur'} id Board and record sport.
 * @property {'race' | 'jump' | 'tur'} menu Entry in the mode picker and pause menu.
 * @property {boolean} higherIsBetter Points (higher wins) or time (lower wins).
 * @property {(r: any) => number} liveScore Score shown on the HUD clock during a run.
 * @property {(r: any) => number} progress 0…1 for the HUD progress bar.
 * @property {(r: any) => boolean} won Whether the run counts as completed.
 * @property {(slow: boolean) => number} rate Simulated seconds per real second in a run.
 * @property {number} finishHold Seconds of post-finish film kept when skipping a replay.
 * @property {() => string} lapLabel HUD label above the clock.
 * @property {() => string} finishLabel HUD label once the course is finished.
 * @property {(x?: number) => any} createRun Fresh run state.
 * @property {(r: any, input: number) => any} step One fixed 120 Hz physics step.
 */
const finished = (r) => r.status === 'finished'
/** @type {Record<string, Discipline>} */
const DISCIPLINES = {
  race: {
    id: 'race',
    menu: 'race',
    higherIsBetter: false,
    liveScore: (r) => r.ms,
    progress: (r) => clamp(r.s / LENGTH),
    won: finished,
    rate: (slow) => (slow ? 0.125 : 0.5),
    finishHold: 3.8,
    lapLabel: () => tr('Tid'),
    finishLabel: () => tr('Sluttid'),
    createRun: race,
    step: ski,
  },
  jump: {
    id: 'jump',
    menu: 'jump',
    higherIsBetter: true,
    liveScore: (r) => r.ms,
    progress: (r) => clamp(r.took ? r.flight / (110 * HILL) : r.s / EDGE),
    won: finished,
    // Score in actual SI time. Keep the inrun rate through takeoff. Only slow the landing.
    rate: (slow) => (slow ? 0.1 : 0.24),
    finishHold: 1.46,
    lapLabel: () => tr('Til kanten'),
    finishLabel: () => tr('Sluttid'),
    createRun: createJump,
    step: stepJump,
  },
  fri: {
    id: 'fri',
    menu: 'tur',
    higherIsBetter: true,
    liveScore: (r) => r.points,
    progress: (r) => clamp(r.s / LENGTH),
    won: finished,
    rate: (slow) => (slow ? 0.125 : 0.5),
    finishHold: 3.8,
    lapLabel: () => tr('Poeng'),
    finishLabel: () => tr('I dalen · +100'),
    createRun: (x) => startFree(x, mountain),
    step: (r, d) => stepFree(r, d, mountain),
  },
}
// The timed descent: freeride scoring on a run with a tick limit and no finish line.
DISCIPLINES.tur = {
  ...DISCIPLINES.fri,
  id: 'tur',
  progress: (r) => 1 - r.tick / LIMIT,
  won: (r) => r.points > 0,
}
export const discipline = DISCIPLINES[sport]
export const createRun = discipline.createRun,
  step = discipline.step
export const bestKey = endless
  ? 'frikjoring-v' + version + '-' + seed
  : free
    ? 'fjell-v1-' + seed
    : jump
      ? venue.practice
        ? 'jump-local-v1-' + venue.hill.id + '-best'
        : 'mini-best-points-v1'
      : 'granskaret-v2-best'
export const metres = (cm) => (cm / 100).toFixed(2).replace('.', decimal) + ' m'
export const clock = (ms, kind = sport) =>
  kind === 'tur' || kind === 'fri'
    ? ms.toLocaleString(language) + ' p'
    : kind === 'jump'
      ? formatPoints(ms, decimal) + ' p'
      : Math.floor(ms / 60000) +
        ':' +
        String(Math.floor(ms / 1000) % 60).padStart(2, '0') +
        decimal +
        String(ms % 1000).padStart(3, '0')
export const isBetter = (score, previous) =>
  !previous || (discipline.higherIsBetter ? score > previous : score < previous)
