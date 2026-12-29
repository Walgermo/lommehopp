import { say as t } from './text.js'
import { cleared, sections } from './journey.js'

const ski = t('Styr med ← →. Slipp når du er på linje.', 'Steer with ← →. Release as you line up.')
const timber = t(
  'Hold ↓ under greiner. Slipp ↓ og hopp over stokker med ↑ eller Hopp.',
  'Hold ↓ under branches. Release ↓ and jump over logs with ↑ or Jump.',
)
const flight = t(
  'Styr mot vinden med ← →. Klatre med ↑ og dykk med ↓.',
  'Counter the wind with ← →. Climb with ↑ and dive with ↓.',
)
const sail = t('Styr med ← →. Korriger for strømmen.', 'Steer with ← →. Correct for the current.')
const village = t(
  'Hold pilene for å kjøre. Slipp for å bremse og trykk Lever i ringen.',
  'Hold arrows to move. Release to brake, then press Hand over inside the ring.',
)
export const routes = {
  ridge: {
    name: t('Eggen', 'Ridge'),
    parts: [
      [
        t('Røde porter', 'Red gates'),
        t('Kjør gjennom 8 av 12 porter.', 'Ski through 8 of 12 gate pairs.'),
        ski,
      ],
      [
        t('Brev i vinden', 'Letters in the wind'),
        t('Fang 9 av 13 løse brev.', 'Catch 9 of 13 drifting letters.'),
        t(
          'Kryss den blå streken under brevet mens det driver.',
          'Cross the moving blue line beneath each letter.',
        ),
      ],
      [
        t('Fjellpasset', 'The narrow pass'),
        t('Finn 10 av 14 åpninger i ura.', 'Find 10 of 14 openings between the rocks.'),
        t(
          'Åpningene kommer parvis. Hold linjen gjennom begge før du svinger.',
          'Gaps come in pairs. Hold your line through both before turning.',
        ),
      ],
    ],
  },
  kite: {
    name: t('Dragen', 'Kite'),
    parts: [
      [
        t('Oppdrift', 'Rising air'),
        t('Fang 8 av 12 gylne luftstrømmer.', 'Catch 8 of 12 golden thermals.'),
        t('Styr med ← → gjennom spiralene.', 'Steer through the spirals with ← →.'),
      ],
      [
        t('Skylag', 'Cloud layers'),
        t('Fly gjennom 8 ringer i ulik høyde.', 'Fly through 8 high or low hoops.'),
        flight,
      ],
      [
        t('Dalbunnen', 'Valley landing'),
        t(
          'Treff 8 ringer. Sikt mellom flaggene og hold ↓ helt til du er på bakken.',
          'Hit 8 hoops. Aim between the flags and hold ↓ until you touch down.',
        ),
        flight,
      ],
    ],
  },
  rounds: {
    name: t('Posten', 'Rounds'),
    parts: [
      [
        t('Dør til dør', 'Door to door'),
        t('Kjør kjelken til fire postkasser i tur og orden.', 'Ride the sled to four mailboxes in order.'),
        village,
      ],
      [
        t('Over elva', 'Across the river'),
        t(
          'Hent tre pakker i valgfri rekkefølge. Bruk broene og lever på torget.',
          'Collect three parcels in any order. Use the bridges to reach the square.',
        ),
        t(
          'Stopp i ringen og trykk Hent. Lever på torget til slutt.',
          'Stop in a ring and press Pick up. Hand over all three at the square.',
        ),
      ],
      [
        t('Blankis', 'Black ice'),
        t(
          'Lever fire ekspressbrev. Brems tidligere på isen.',
          'Deliver four express letters. Brake early on the ice.',
        ),
        village,
      ],
    ],
  },
  forest: {
    name: t('Skogen', 'Forest'),
    parts: [
      [
        t('Lyktestien', 'Lantern road'),
        t(
          'Kjør gjennom 10 av 15 lysporter. Se opp for lave greiner.',
          'Clear 10 of 15 lantern gates. Watch for low branches.',
        ),
        t('Styr med ← →. Hold ↓ under de gule merkene.', 'Steer with ← →. Hold ↓ under the yellow chevrons.'),
      ],
      [t('Innesnødd', 'Snowbound'), t('Klar 11 av 16 hindringer.', 'Clear 11 of 16 barriers.'), timber],
      [
        t('Skjør last', 'Handle with care'),
        t('Før posten trygt forbi 13 av 18 hindringer.', 'Keep the mail safe past 13 of 18 obstacles.'),
        timber,
      ],
    ],
  },
  channel: {
    name: t('Sundet', 'Channel'),
    parts: [
      [
        t('Skjærgården', 'The skerries'),
        t('Før postbåten gjennom 9 av 14 porter.', 'Pilot the mail boat through 9 of 14 buoy gates.'),
        sail,
      ],
      [t('Tapt post', 'Lost mail'), t('Fisk opp 9 drivende pakker.', 'Retrieve 9 drifting parcels.'), sail],
      [
        t('Postkaia', 'Post quay'),
        t(
          'Hent 9 pakker. Hold ↓ i begge havner og ved kai.',
          'Collect 9 parcels. Hold ↓ in both slow zones and at the quay.',
        ),
        t(
          'Maks 2,5 m/s ved gule skilt. Legg til mellom flaggene i 2 m/s.',
          'Stay under 2.5 m/s at the yellow signs. Dock between the flags at 2 m/s.',
        ),
      ],
    ],
  },
}
export function partIndex(s, id) {
  return cleared(s, id) % sections
}
export function partInfo(id, i) {
  const route = routes[id]
  const [name, goal, tip] = route.parts[i]
  return [
    name,
    route.name + ' · ' + (i + 1) + '/' + sections,
    '/fjellposten/' + id + '.jpg',
    goal,
    tip,
    id === 'rounds'
      ? t(
          'Trykk i pilens retning for å kjøre til neste stopp.',
          'Press the indicated direction to reach the next stop.',
        )
      : t('Trykk i pilens retning for styrehjelp.', 'Press the indicated direction for steering help.'),
  ]
}
export function buttons(id, i) {
  const pair = ['left', 'right']
  if (id === 'forest' && !i) return [...pair, 'down']
  if (id === 'forest' && i) return ['left', 'right', 'action', 'down']
  if (id === 'rounds') return ['left', 'right', 'action', 'up', 'down']
  if (id === 'kite' && i) return [...pair, 'up', 'down']
  if (id === 'channel' && i === 2) return [...pair, 'down']
  return pair
}
