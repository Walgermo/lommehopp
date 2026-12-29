import { open, stops } from './journey.js'
import { number, places } from './text.js'

// Coordinates in the postcard illustration. Keep the route on the same
// coordinate system as the HTML controls at every viewport width.
const points = {
  summit: [51, 10],
  fork: [49, 25],
  jump: [24, 39],
  rock: [76, 39],
  park: [18, 57],
  cafe: [50, 57],
  cabin: [82, 57],
  pond: [39, 74],
  fjord: [61, 89],
}
const legs = [
  ['summit', 'fork', 'M306 65Q420 103 294 162'],
  ['fork', 'jump', 'M294 162Q260 216 144 254'],
  ['fork', 'rock', 'M294 162Q352 218 456 254'],
  ['jump', 'village', 'M144 254Q151 320 300 318'],
  ['rock', 'village', 'M456 254Q451 320 300 318'],
  ...['park', 'cafe', 'cabin'].map((id) => [
    id,
    'village',
    'M300 318Q' + points[id][0] * 6 + ' 310 ' + points[id][0] * 6 + ' 371',
  ]),
  ...['park', 'cafe', 'cabin'].map((id) => [
    id,
    'pond',
    'M' + points[id][0] * 6 + ' 371 Q' + points[id][0] * 6 + ' 448 234 481',
  ]),
  ['pond', 'fjord', 'M234 481C179 560 400 515 366 579'],
]
const shape = {
  summit: 'M3 18 10 5l4 7 2-4 6 10H3Zm4-7 3 1 2-2',
  fork: 'M12 21v-9L5 5m14 0-7 7M4 10V4h6m4 0h6v6',
  jump: 'M3 6q6 11 14 6M3 20h18M14 6l6-3m-4 8 4-6',
  rock: 'M3 17Q10-4 21 15M9 19l3-6 4 6Z',
  park: 'M19 9a8 8 0 1 0 0 7m0-12v6h-6M8 14l7-4',
  cafe: 'M3 6h15v6a7 7 0 0 1-7 7H9a6 6 0 0 1-6-6Zm15 2h1a3 3 0 0 1 0 6h-1M3 21h16',
  cabin: 'M2 12 12 3l10 9M5 10v10h14V10m-9 10v-6h4v6',
  pond: 'M2 8q2 3 5 0t5 0 5 0 5 0M2 13q2 3 5 0t5 0 5 0 5 0M2 18q2 3 5 0t5 0 5 0 5 0',
  fjord: 'M2 13h20l-4 6H6ZM6 13V7h12v6M10 7V3h4v4M4 22h16',
  letter: 'M2 5h20v14H2ZM2 6l10 7L22 6',
  back: 'M10 4 2 12l8 8M3 12h19',
  pause: 'M7 4v16M17 4v16',
  lock: 'M5 10h14v11H5ZM8 10V7a4 4 0 0 1 8 0v3',
  check: 'M3 12l6 6L21 5',
  close: 'M5 5l14 14M5 19 19 5',
}
export const icon = (id) =>
  '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="' + shape[id] + '"/></svg>'

function grove(x, y, n, size) {
  return Array.from(
    { length: n },
    (_, i) =>
      '<use href="#fir" transform="translate(' +
      (x + ((i * 19) % 83)) +
      ' ' +
      (y + ((i * 11) % 42)) +
      ') scale(' +
      size * (0.55 + (0.45 * ((i * 7) % 13)) / 12) +
      ')"/>',
  ).join('')
}
// Ink and ornaments belong to the selected edition of the card.
function ornaments(stamps) {
  return `<g fill="none" stroke-linecap="round" stroke-width="5">
    ${stamps.rock ? '<path stroke="#ed792d" d="M395 245q64-137 122-1l-4-24m4 24-20-11"/>' : ''}
    ${stamps.jump ? '<text x="68" y="195" font-size="29" font-weight="900" fill="#b73125" transform="rotate(-9 68 195)">' + number(stamps.jump.cm / 100, 2) + ' m</text>' : ''}
    ${stamps.jump?.cm >= 300 ? '<circle cx="127" cy="182" r="57" stroke="#c53727" stroke-dasharray="4 7"/>' : ''}
    ${stamps.cafe ? '<path stroke="#386075" stroke-width="3" d="M0 0 44 39 41 61 74 89M44 39 79 32 89 43 114 42M44 39 20 54 0 51M44 39 56 14 55 0"/>' : ''}
    ${stamps.cabin ? '<path stroke="#985721" d="M546 0v48"/><path fill="#e9fcff" stroke="#397893" d="M546 48 528 83 546 117 564 83ZM546 48v69M528 83h36"/>' : ''}
    ${stamps.park?.variety > 1 ? '<path stroke="#cf4527" d="M59 407q-55 8 11 25t29-10q-21-11-22 15t68-4"/>' : ''}
    ${stamps.pond?.centres === 5 ? '<path stroke="#084b95" stroke-width="14" stroke-dasharray="1 19" d="M191 535h83"/>' : ''}
  </g>`
}
export function atlas(s, selected, card = false) {
  const routes = legs
    .map(([a, b, path]) => {
      const active =
        b === 'village' ? s.stamps[a] : a === 'fork' ? s.exits.includes(b) : s.stamps[a] && s.stamps[b]
      return (
        '<path d="' +
        path +
        '" stroke="#f8ffff" stroke-width="10"/><path d="' +
        path +
        '" stroke="' +
        (active ? '#d04024' : '#43778b') +
        '" ' +
        (active ? '' : 'stroke-dasharray="4 10"') +
        ' stroke-width="5"/>'
      )
    })
    .join('')
  const pins = stops
    .map((id) => {
      const [x, y] = points[id],
        done = s.stamps[id],
        locked = !open(s, id)
      const at = 'style="left:' + x + '%;top:' + y + '%"'
      if (card) return done ? '<span class="stamp" ' + at + '>' + icon(id) + '</span>' : ''
      return (
        '<button data-stop="' +
        id +
        '" aria-pressed="' +
        (selected === id) +
        '" ' +
        at +
        ' class="pin ' +
        (done ? 'ink' : locked ? 'locked' : 'available') +
        '">' +
        icon(id) +
        '<span>' +
        places[id][0] +
        '</span>' +
        (done ? icon('check') : locked ? icon('lock') : '') +
        '</button>'
      )
    })
    .join('')
  return `<div class="atlas"><svg class="land" aria-hidden="true" viewBox="0 0 600 650" preserveAspectRatio="none">
 <defs>
 <linearGradient id="sky" x2="0" y2="1"><stop stop-color="#82c2dc"/><stop offset=".32" stop-color="#ffebce"/></linearGradient>
 <linearGradient id="snow" x2=".2" y2="1"><stop stop-color="#fffcf1"/><stop offset="1" stop-color="#c3e6ec"/></linearGradient>
 <linearGradient id="lake" x2=".3" y2="1"><stop stop-color="#73c9d7"/><stop offset="1" stop-color="#347e9d"/></linearGradient>
 <g id="fir"><path fill="#86acbf" d="M0 0 41-4 24 2Z"/><path fill="#194862" d="M0-44-10-19-6-20-15 0 0-4 15 0 6-20 10-19Z"/><path fill="#fcfff8" d="M0-44-9-21 0-26 6-24ZM-6-18-12-5 0-14 6-11 0-20Z"/></g>
 <g id="hut"><path fill="#9d3d32" d="M0 0v-21l16-17 16 17V0Z"/><path fill="#642e32" d="M32 0v-21h28V0Z"/><path fill="#faf7e7" d="M-6-20 16-42h30l20 22H30L16-34 2-19Z"/><path fill="#ffc865" d="M6-16h7v8H6Zm34 1h11v8H40Z"/><path fill="#593638" d="M19 0v-18h8V0Z"/></g>
 </defs>
 <path fill="url(#sky)" d="M0 0h600v650H0Z"/><circle cx="480" cy="80" r="51" fill="#ffdb91"/>
 <path d="M0 115 100 36 211 148 302 16 428 152 572 37 600 59V600H0" fill="#93bace"/>
 <path d="M0 114 100 36 63 99 92 89 49 148 0 160M600 60 572 37 491 127 550 97 541 131Z" fill="#e2edf0"/>
 <path d="M0 170 110 134 164 141 219 74 237 84 302 16 392 128 433 93 536 182 600 152V624H0" fill="url(#snow)"/>
 <path fill="#a3cbdf" d="M302 16 275 81 290 101 182 189 245 110 222 127ZM433 93 477 182 414 172 434 212 365 150 392 128ZM0 170 110 134 52 201 0 228"/>
 <path fill="#fff" d="M0 260Q118 181 322 250T600 198V317Q372 242 210 323T0 378"/>
 <path d="M0 304Q157 394 319 337T600 359V510L0 577" fill="#b0d1d8"/>
 <path d="M0 364Q113 305 255 391T600 348V650H0" fill="url(#snow)"/>
 <path d="M0 540C44 514 211 555 214 500S173 427 250 431 369 499 321 517 489 538 600 497V650H0Z" fill="url(#lake)"/>
 <path d="M0 545Q92 513 171 548M479 541l105-13M11 599h111m286-30h64M67 628h160m203-9h128M201 471h58m-33 27h61M457 607h93" fill="none" stroke="#9fdce5" stroke-width="5"/>
 ${grove(2, 210, 13, 1.2) + grove(489, 207, 12, 1.25) + grove(200, 252, 10, 0.74) + grove(314, 237, 7, 0.9) + grove(31, 446, 9, 1.4) + grove(506, 469, 11, 1.42) + grove(290, 468, 9, 0.8)}
 <use href="#hut" transform="translate(95 328) scale(.82)"/><use href="#hut" transform="translate(162 334) scale(.58)"/><use href="#hut" transform="translate(389 335) scale(.8)"/><use href="#hut" transform="translate(424 488)"/>
 <g fill="none" stroke-linecap="round">${routes}</g>
 ${card ? ornaments(s.stamps) : ''}
 <g class="boat" transform="translate(93 584)"><path fill="${card && s.stamps.fjord?.gold ? '#ffbf27' : '#ed5540'}" d="M0 0h102L83 18H19Z"/><path fill="#fff6dc" d="M0 0h102L72-12H26ZM9-11h84V3H9Z"/><path fill="#1a4051" d="M29-11v-16h37v16ZM47-25v-13h10v13Z"/><path stroke="#ffecb2" stroke-width="6" stroke-dasharray="6" d="M34-20h30"/></g>
 </svg>${pins}</div>`
}
