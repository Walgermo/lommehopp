// Discipline of the main game page, from the URL: Fjellside (race), Hoppbakke
// (jump), Frikjøring on a seeded mountain (fri) or the timed descent (tur).

import { language, decimal, t as tr } from '../i18n.js'
import { venue } from '../jump-hills.js'
import { formatPoints } from '../jump-score.js'
import { createArchivedDescent } from '../archived-descent.js'
import { createDescent, TOUR_VERSION } from '../wild.js'
import { dailySeed, mountainName, validSeed, createMountain, startFree, stepFree } from '../freeride.js'
import { createJump, stepJump } from '../jump.js'
import { createRun as race, step as ski, LENGTH as raceLength } from '../physics.js'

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
export const createRun = free ? (x) => startFree(x, mountain) : jump ? createJump : race,
  step = free ? (r, d) => stepFree(r, d, mountain) : jump ? stepJump : ski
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
export const clock = (ms, discipline = sport) =>
  discipline === 'tur' || discipline === 'fri'
    ? ms.toLocaleString(language) + ' p'
    : discipline === 'jump'
      ? formatPoints(ms, decimal) + ' p'
      : Math.floor(ms / 60000) +
        ':' +
        String(Math.floor(ms / 1000) % 60).padStart(2, '0') +
        decimal +
        String(ms % 1000).padStart(3, '0')
export const isBetter = (score, previous) => !previous || (free || jump ? score > previous : score < previous)
