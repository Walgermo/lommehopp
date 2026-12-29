import { language, decimal } from '../i18n.js'
export const say = (nb, en) => (language === 'nb' ? nb : en)
export const number = (n, d = 0) => n.toFixed(d).replace('.', decimal)
export const title = say('Fjellposten', 'Mountain Mail')
// Completing the quota must not look like the score went back to zero.
export function quota(hits, goal) {
  const progress = Math.min(hits, goal) + '/' + goal
  return hits > goal ? progress + ' +' + (hits - goal) : progress
}
export function crossingBadge(hit, miss = say('Bom', 'Miss')) {
  return { hit, text: hit ? say('✓ Treff', '✓ Clear') : '× ' + miss }
}
export function missLimit(misses, allowed) {
  return say(`${misses} bom (maks ${allowed}).`, `${misses} misses (limit ${allowed}).`)
}
export const unlockVillageStop = say(
  'Fullfør Posten for å velge neste sted.',
  'Finish Rounds to choose your next stop.',
)
export const places = {
  summit: [
    say('Første sending', 'First post'),
    'Granskaret',
    'fjellside',
    say('Velg start og slipp. Nå mål uten å styre.', 'Pick a start and release. Finish without steering.'),
    say(
      'Midten er trygg. Prøv 8 cm mot høyre for mer fart.',
      'The centre is safe. Try 8 cm right for more speed.',
    ),
  ],
  fork: [
    say('Velg spor', 'Pick a trail'),
    'Frikjøring',
    'fri',
    say('← Luftpost · Over steinen →', '← Air mail · Over the rock →'),
    say(
      'Sving på signalet, slipp og land mellom flaggene.',
      'Turn on cue, release and settle between the flags.',
    ),
    say('Trykk ← eller → én gang rett etter start.', 'Tap ← or → once just after release.'),
  ],
  jump: [
    say('Luftpost', 'Air mail'),
    'Hagehoppet',
    'hoppbakke',
    say('Sats like før kanten og land på skien.', 'Push just before the lip and land upright.'),
    say(
      'Start på bom 10. Trykk Sats når du ser «Sats nå!»',
      'Start at gate 10. When “Push now!” appears, tap Push.',
    ),
    say(
      'Trykk Sats på vei ned. Hjelpen treffer kanten.',
      'Tap Push during the approach to time your launch.',
    ),
  ],
  rock: [
    say('Over steinen', 'Over the rock'),
    'Granskaret',
    'fjellside',
    say('Hopp over streken ved 20 m og nå mål.', 'Clear the bar at 20 m and reach the finish.'),
    say('Hold rett kurs. Trykk Hopp når du ser «Hopp nå!»', 'Stay straight. When “Jump now!” appears, tap Jump.'),
    say('Trykk Hopp på vei ned for å klargjøre hoppet.', 'Tap Jump on the approach to arm your hop.'),
  ],
  park: [
    say('Sett signaturen', 'Sign your name'),
    'Triksparken',
    'triksparken',
    say('Land ett triks på tre hopp.', 'Land one trick in three jumps.'),
    say('Hold ↓ i svevet for salto. Slipp på signalet.', 'Hold ↓ in the air to flip. Release on cue.'),
    say('Trykk ↓ før hoppet for å få hjelp med saltoen.', 'Tap ↓ before takeoff for an assisted flip.'),
  ],
  cafe: [
    say('Ekspressbud', 'Special delivery'),
    'Kafé Sol',
    'krasj',
    say('Knus et vindu på kafeen.', 'Break a café window.'),
    say(
      'Hold → fra start. Slipp når du sikter på glasset.',
      'Hold → from the start. Release as you line up with the glass.',
    ),
    say('Trykk → rett etter start for hjelp med svingen.', 'Tap → just after release for steering help.'),
  ],
  cabin: [
    say('Førsteklasse', 'First class'),
    'Hytta',
    'hytta',
    say('Treff lysekrona i svevet.', 'Hit the chandelier in flight.'),
    say('Hold ↑ til du er i lufta. Sikt rett fram.', 'Hold ↑ until takeoff. Aim straight ahead.'),
    say('Trykk ↑ på vei ned for et høyt hopp.', 'Tap ↑ on the approach for a high launch.'),
  ],
  pond: [
    say('Tørrskodd', 'Keep it dry'),
    'Solvika',
    'vannsklie',
    say('Passér to porter og kom over på snøen.', 'Pass two gates and reach the far bank.'),
    say(
      'Hold ↑ på snøen. Hold streken i det grønne på vannet. Trykk kort ↓ for å løfte tuppen, ↑ for å senke.',
      'Hold ↑ on snow. On water, keep the line in the green. Tap ↓ to lift the tip, ↑ to lower it.',
    ),
    say(
      'Trykk ↑ fra start for hjelp med skituppen. Styr selv.',
      'Tap ↑ at the start for automatic trim. You steer.',
    ),
  ],
  fjord: [
    say('Rekk ferja', 'Catch the ferry'),
    'Fjordrush',
    'fjordrush',
    say(
      'Ta en snarvei eller et bonusskjær og nå fjorden.',
      'Take a shortcut or earn a carve bonus, then reach the fjord.',
    ),
    say(
      'Vent på signalet. Hold → og slipp. Neste snarvei går til venstre.',
      'Wait for the cue. Hold → and release. The next shortcut goes left.',
    ),
    say(
      'Trykk → rett etter start for hjelp gjennom første snarvei.',
      'Tap → just after release to follow the first shortcut.',
    ),
  ],
}
export function souvenir(id, r) {
  switch (id) {
    case 'summit':
      return number(r.ms / 1000, 3) + ' s · ' + number(r.pin * 8, 0) + ' cm'
    case 'fork':
      return r.line < 0 ? say('Pudder', 'Powder') : say('Stup', 'Drop')
    case 'rock':
      return '+' + number(r.clearance, 1) + ' cm'
    case 'jump':
      return number(r.cm / 100, 2) + ' m' + (r.cm >= 300 ? ' ★' : '')
    case 'park':
      return r.tricks + say(' triks', r.tricks === 1 ? ' trick' : ' tricks') + (r.variety > 1 ? ' ★' : '')
    case 'cafe':
      return say('Kjede ×', 'Chain ×') + r.chain
    case 'cabin':
      if (!r.secondary) return say('Lysekrone truffet!', 'Chandelier hit!')
      return r.secondary + say(' følgebrudd', r.secondary === 1 ? ' indirect hit' : ' indirect hits')
    case 'pond':
      return r.gates + '/5' + (r.centres === 5 ? ' ★' : '')
    case 'fjord':
      return number(r.ms / 1000, 3) + ' s' + (r.gold ? ' ★' : '')
  }
}
