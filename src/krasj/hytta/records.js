import { storage } from '../../storage.js'
import { language } from '../../i18n.js'
import { OBJECTS } from './layout.js'
import { HZ, freshRun, step } from './physics.js'

const say = (nb, en) => (language === 'en' ? en : nb)
const medals = [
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
    say('Spark ned lysekrona', 'Kick down the chandelier'),
    (r) => r.events.some((e) => e.charged && OBJECTS[e.id].kind === 'chandelier'),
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
  const cleared = new Set((storage.getItem('hytta.medals') || '').split(','))
  return medals.map(([key, title]) => ({
    title,
    earned: cleared.has(key),
    fresh: r?.earned?.includes(key) ?? false,
  }))
}

export function record(r, tape) {
  const cleared = new Set((storage.getItem('hytta.medals') || '').split(',').filter(Boolean))
  r.earned = achievements(r).filter((key) => !cleared.has(key))
  if (r.earned.length) storage.setItem('hytta.medals', [...cleared, ...r.earned].join(','))
  if (r.score > Number(storage.getItem('hytta.best') || 0)) {
    storage.setItem('hytta.best', String(r.score))
    storage.setItem('hytta.film.1', JSON.stringify(tape))
  }
}

// A saved film is only offered if its entire input stream still produces
// the same result under the current layout and rules.
export function bestFilm() {
  try {
    const tape = JSON.parse(storage.getItem('hytta.film.1'))
    if (!Array.isArray(tape) || tape.length > 60 * HZ) return null
    const run = freshRun()
    for (const mask of tape) {
      if (run.done || !Number.isInteger(mask) || mask < 0 || mask > 31) return null
      step(run, mask)
    }
    return run.done && run.score === Number(storage.getItem('hytta.best')) ? tape : null
  } catch {
    return null
  }
}
