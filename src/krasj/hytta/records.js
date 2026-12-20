import { expanded } from './profile.js'
import { storage } from '../../storage.js'
import { language } from '../../i18n.js'
import { OBJECTS } from './layout.js'
import { HZ, freshRun, step } from './physics.js'

const say = (nb, en) => (language === 'en' ? en : nb)
// The launch course uses a different approach, controls and scoring.
// Preserve the old scores on disk without comparing across courses.
const course = expanded ? 'hytta.metal' : 'hytta.launch'
export const bestKey = course + '.best'
export const filmKey = course + '.film.1'
const medalsKey = course + '.medals'
const medals = [
  [
    'ribbe',
    say('Knus alle seks ribbefatene', 'Smash all six ribbe platters'),
    (r) => r.events.some((e) => e.sweep),
  ],
  ['tree', say('Velt juletreet', 'Topple the Christmas tree'), (_, kinds) => kinds.has('juletre')],
  [
    'china',
    say('Knus 3 typer porselen', 'Break 3 kinds of china'),
    (_, kinds) => ['rosemal', 'plates', 'cupstack'].every((k) => kinds.has(k)),
  ],
  [
    'kitchen',
    say('Treff både skap og komfyr', 'Hit the cupboard and stove'),
    (_, kinds) => kinds.has('cabinet') && kinds.has('cookstove'),
  ],
  [
    'band',
    say('Knus fela og trekkspillet', 'Smash the fiddle and accordion'),
    (_, kinds) => kinds.has('accordion') && kinds.has('fiddle'),
  ],
  ['bell', say('Ring med bjella', 'Ring the bell'), (_, kinds) => kinds.has('bell')],
  [
    'swing',
    say('Knus lysekrona i svevet', 'Hit the chandelier in flight'),
    (r) => r.events.some((e) => e.source < 0 && OBJECTS[e.id].kind === 'chandelier'),
  ],
  [
    'bank',
    say('Treff pokalen via en annen gjenstand', 'Hit the trophy with flying debris'),
    (r) => r.events.some((e) => OBJECTS[e.id].kind === 'trophy' && e.source >= 0 && !e.fall),
  ],
  ['chain', say('Hold kjeden i gang til 45', 'Chain 45 breaks together'), (r) => r.bestCombo >= 45],
  [
    'tour',
    say('Knus noe i alle fire soner', 'Break something in all four areas'),
    (r) => new Set(r.events.map((e) => OBJECTS[e.id].zone)).size === 4,
  ],
]
export function achievements(r) {
  const kinds = new Set(r.events.map((e) => OBJECTS[e.id].kind))
  return medals.filter(([, , won]) => won(r, kinds)).map(([key]) => key)
}

export function goals(r) {
  const cleared = new Set((storage.getItem(medalsKey) || '').split(','))
  return medals.map(([key, title]) => ({
    key,
    title,
    earned: cleared.has(key),
    fresh: r?.earned?.includes(key) ?? false,
  }))
}

export function record(r, tape) {
  const cleared = new Set((storage.getItem(medalsKey) || '').split(',').filter(Boolean))
  r.earned = achievements(r).filter((key) => !cleared.has(key))
  if (r.earned.length) storage.setItem(medalsKey, [...cleared, ...r.earned].join(','))
  if (r.score > Number(storage.getItem(bestKey) || 0)) {
    storage.setItem(bestKey, String(r.score))
    storage.setItem(filmKey, JSON.stringify(tape))
  }
}

// A saved film is only offered if its entire input stream still produces
// the same result under the current layout and rules.
export function bestFilm() {
  try {
    const tape = JSON.parse(storage.getItem(filmKey))
    if (!Array.isArray(tape) || tape.length > 60 * HZ) return null
    const run = freshRun()
    for (const mask of tape) {
      if (run.done || !Number.isInteger(mask) || mask < 0 || mask > 15 || (run.jumpAt >= 0 && mask !== 0))
        return null
      step(run, mask)
    }
    return run.done && run.score === Number(storage.getItem(bestKey)) ? tape : null
  } catch {
    return null
  }
}
