import { campaignSound } from './sound.js'
import { storage } from '../storage.js'
import { language } from '../i18n.js'
import { routes, partInfo, partIndex } from './legs.js'
import { atlas, icon } from './atlas.js'
import {
  localJournal,
  complete,
  open,
  stops,
  village,
  villageCount,
  next,
  destinations,
  legs,
  cleared,
  finished,
} from './journey.js'
import { places, say, souvenir, title, unlockVillageStop } from './text.js'

document.documentElement.lang = language
document.title = title + ' · Lommehopp'
const root = document.querySelector('#trip')
const url = new URL(location.href)
const params = url.searchParams
const stop = params.get('stop')
const paper = campaignSound('map')
function rustle(flip = false) {
  if (storage.getItem('sound') === 'off') return
  paper.start()
  paper.paper(flip)
}
addEventListener('blur', paper.stop)
const card = params.has('card')
let carry = ''
try {
  if (location.hash.startsWith('#save=')) carry = decodeURIComponent(location.hash.slice(6))
} catch {}
const book = localJournal(carry)
const path = (target) => {
  const [id, part] = target.split('@')
  const page = new URL('fjellposten.html', location.href)
  for (const key of ['vaer', 'renderer', 'grafikk']) {
    const v = params.get(key)
    if (v && !['metal', 'extreme'].includes(v)) page.searchParams.set(key, v)
  }
  if (id === 'card') page.searchParams.set('card', '1')
  else if (destinations.includes(id)) {
    page.searchParams.set('stop', id)
    if (part) page.searchParams.set('part', part)
  }
  if (book.carry) page.hash = 'save=' + encodeURIComponent(book.carry)
  return page.href
}
const go = (id) => location.assign(path(id))
const notice = () =>
  book.level === 'local'
    ? ''
    : book.level === 'session'
      ? say('Lagres bare i denne fanen', 'Saved in this tab only')
      : say('Lagring blokkert. Ta vare på lenken til kartet.', 'Saving blocked. Keep a copy of the map link.')
const home = '/#modus'
function checkpoint(won = false) {
  // Reloading a stamped result should show the next destination.
  if (won || book.carry) history.replaceState(null, '', path(won ? 'map' : stop || 'map'))
}
const action = (id, label, cls = '') =>
  '<button class="' + cls + '" data-go="' + id + '">' + label + '</button>'
const top = () =>
  '<header>' +
  action(stop || card ? 'map' : 'home', icon('back') + (stop || card ? say('Kart', 'Map') : 'Lommehopp')) +
  '<strong><img src="/peak.svg" alt="">' +
  title +
  '</strong>' +
  (card
    ? action('flip', icon('letter') + say('Snu kort', 'Turn over'))
    : action('card', icon('letter') + say('Postkort', 'Postcard'))) +
  '</header>'
const name = (id) => routes[id]?.name ?? places[id]?.[0]
function requirement(id) {
  if (id === 'ridge') return say('Fullfør første sending.', 'Complete First post.')
  if (id === 'fork') return say('Kryss eggen.', 'Complete the ridge.')
  if (id === 'rock' || id === 'jump')
    return id === 'rock'
      ? say('Velg pudder til høyre i veivalget.', 'Take Powder on the right at the fork.')
      : say('Velg stup til venstre i veivalget.', 'Take Drop on the left at the fork.')
  if (village.includes(id))
    return villageCount(book.state) ? unlockVillageStop : say('Land dragen i dalen.', 'Land the kite in the valley.')
  if (id === 'rounds') return say('Få ett stempel i bygda.', 'Earn one village stamp.')
  if (id === 'kite') return say('Fullfør Luftpost eller Over steinen.', 'Clear Air mail or Over the rock.')
  if (id === 'forest') return say('Besøk to steder i bygda.', 'Clear two different village stops.')
  if (id === 'pond') return say('Kom gjennom skogen.', 'Cross the forest.')
  if (id === 'fjord') return say('Legg til ved postkaia.', 'Dock at the post quay.')
  return say('Kom over vannet i Solvika.', 'Cross the pond at Solvika.')
}
function map() {
  const s = book.state
  let chosen = s.active
  if (!open(s, chosen)) chosen = next(s)
  if (chosen === 'village') chosen = village.find((id) => !s.stamps[id])
  if (chosen === 'card') chosen = 'fjord'
  root.innerHTML =
    top() +
    '<nav class="legs" aria-label="' +
    say('Reiserute', 'Journey') +
    '">' +
    legs
      .map(
        (id, i) =>
          '<button data-stop="' +
          id +
          '"><b>' +
          (finished(s, id) ? '✓' : i + 1) +
          '</b>' +
          name(id) +
          '<span>' +
          [0, 1, 2].map((k) => '<i class="' + (k < cleared(s, id) ? 'filled' : '') + '"></i>').join('') +
          '</span></button>',
      )
      .join('') +
    '</nav>' +
    '<div class="spread">' +
    atlas(s, chosen) +
    '<section class="brief" aria-live="polite"></section></div>'
  const brief = root.querySelector('.brief')
  function select(id) {
    chosen = id
    const leg = legs.includes(id)
    const [label, location, photo, task] = leg ? partInfo(id, partIndex(s, id)) : places[id]
    const goal =
      id === 'fork' && s.first && s.exits.length === 1
        ? s.exits[0] === 'jump'
          ? say('Ta puddersporet mot høyre →', 'Take Powder on the right →')
          : say('← Velg stup mot venstre', '← Take Drop on the left')
        : task
    const locked = !open(s, id),
      earned = s.stamps[id]
    const count = villageCount(s)
    const villageOpen = next(s) === 'village'
    const intro = !s.stamps.summit
    const image = leg ? photo : id === 'cabin' ? '/fjellposten/hytta.jpg' : '/modus/' + photo + '.webp'
    const meta = leg
      ? location
      : complete(s)
        ? say('Alle ni stempler', 'All nine stamps')
        : s.first
          ? say('Kortet er levert', 'Postcard delivered')
          : villageOpen && village.includes(id) && !earned
            ? say(`Fjellvik · Velg sted ${count + 1} av 2`, `Fjellvik · Pick stop ${count + 1} of 2`)
            : intro
              ? say('Fra fjell til fjord', 'From peak to fjord')
              : (legs.includes(s.last)
                  ? say('Fullført · ', 'Completed · ')
                  : say('Siste stempel · ', 'Last stamp · ')) + name(s.last)
    const cta = locked
      ? null
      : leg && finished(s, id)
        ? say('Spill igjen', 'Play again')
        : id === 'fork' && s.first && s.exits.length < 2
          ? say('Ta det andre sporet', 'Take the other trail')
          : earned
            ? say('Spill igjen', 'Play again')
            : intro
              ? say('Start turen', 'Start trip')
              : say('Spill', 'Play') + ' · ' + label
    brief.innerHTML = `<div class="strip"></div>
       <div class="place"><img src="${image}" alt=""><span>${leg ? say('Fjellposten', 'Mountain Mail') : location}</span></div>
       <div class="note"><small>${meta}</small><h1>${label}</h1>
       <p>${intro && !locked ? say('Få postkortet ned til ferja. ', 'Get the postcard to the ferry. ') : ''}${locked ? requirement(id) : goal}</p>
       ${earned ? '<div class="best">' + icon('check') + souvenir(id, earned) + '</div>' : ''}
       ${leg && !locked && cleared(s, id) ? '<div class="parts">' + routes[id].parts.map(([title], k) => (k < cleared(s, id) ? action(id + '@' + (k + 1), '✓ ' + title, 'plain') : '')).join('') + '</div>' : ''}
       ${locked ? action('suggest', say('Vis neste stopp', 'Show next stop'), 'primary') : action(id, cta, 'primary')}
       ${notice() ? '<p class="warning">' + notice() + '</p>' : ''}
       </div>`
    root.querySelectorAll('[data-stop]').forEach((b) => {
      b.classList.toggle('closed', !open(s, b.dataset.stop))
      b.setAttribute('aria-pressed', b.dataset.stop === chosen)
      const key = b.dataset.stop
      b.setAttribute(
        'aria-label',
        name(key) +
          (s.stamps[key] || finished(s, key)
            ? say(', fullført', ', complete')
            : open(s, key)
              ? ''
              : say(', låst', ', locked')),
      )
    })
  }
  select(chosen)
  root.querySelectorAll('[data-stop]').forEach((b) => {
    b.onclick = () => {
      if (chosen !== b.dataset.stop) rustle()
      select(b.dataset.stop)
      brief.scrollIntoView({ block: 'nearest' })
    }
  })
  root.querySelector('.spread').addEventListener('click', (e) => {
    if (e.target.closest('[data-go="suggest"]')) {
      rustle()
      const n = next(s)
      select(n === 'village' ? village.find((k) => !s.stamps[k]) : n === 'card' ? 'fjord' : n)
    }
  })
}
let flipped = false,
  first =
    !!book.state.first &&
    Object.keys(book.state.first).length === Object.keys(book.state.stamps).length &&
    !complete(book.state)
function postcard() {
  const s = book.state
  const stamps = first ? s.first : s.stamps
  const count = Object.keys(stamps).length
  const trail =
    stamps.rock && stamps.jump
      ? say('Stup og Pudder', 'Drop and Powder')
      : stamps.fork && souvenir('fork', stamps.fork)
  const caption = first ? say('Første levering', 'First delivery') : say('Min samling', 'My collection')
  const collection = stops
    .map((id) => {
      const r = stamps[id]
      return (
        '<div class="seal ' +
        (r ? 'earned' : '') +
        '">' +
        icon(id) +
        '<b>' +
        name(id) +
        '</b><span>' +
        (r ? souvenir(id, r) : '—') +
        '</span></div>'
      )
    })
    .join('')
  root.innerHTML =
    top() +
    `<section class="postcard">
  <div class="strip"></div>
  <div class="paper ${flipped ? 'reverse' : ''}">
  ${flipped ? '<div class="seals">' + collection + '</div>' : atlas({ ...s, stamps, exits: first ? [stamps.jump && 'jump', stamps.rock && 'rock'].filter(Boolean) : s.exits }, '', true)}
  <div class="message"><div class="postmark">FJELLVIK<br>✦<br>LOMMEHOPP</div>
  <small>${caption} · ${count}/9</small>
  <div class="postlegs">${legs
    .filter((id) => finished(s, id))
    .map((id) => '✓ ' + name(id))
    .join(' · ')}</div>
  <h1>${s.first ? say('Hilsen fra fjorden!', 'Greetings from the fjord!') : say('På vei til fjorden', 'On the way to the fjord')}</h1>
  <p>${stamps.summit ? say('Fra Granskaret på ', 'From Granskaret in ') + souvenir('summit', stamps.summit) + '. ' : ''}
  ${stamps.summit?.ms < 6343 ? say('Raskere enn midten med ', 'Beat the centre by ') + (6343 - stamps.summit.ms) + ' ms. ' : ''}
  ${trail ? say('Gjennom ', 'Via ') + trail + '. ' : ''}
  ${stamps.fjord ? say('Ferja nådd på ', 'Caught the ferry in ') + souvenir('fjord', stamps.fjord) + '.' : say('Samle stempler på turen til ferja.', 'Collect postmarks on the way to the ferry.')}</p>
  ${complete(s) ? '<div class="reward"><img src="/postbud.svg" alt="">' + say('Postbudmerket er i Skistua', 'Mail-carrier patch unlocked in Ski Lodge') + '</div>' : ''}
  ${action('map', complete(s) ? say('Til kartet', 'Back to map') : s.first ? say('Besøk resten', 'Visit missed stops') : say('Fortsett turen', 'Continue trip'), 'primary')}
  ${s.first ? action('edition', first ? say('Vis samlingen', 'See collection') : say('Vis første levering', 'See first delivery'), 'plain') : ''}
  ${action('reset', say('Start på nytt', 'Restart trip'), 'plain')}
  </div></div><div class="strip"></div></section>`
}
root.addEventListener('click', (e) => {
  const button = e.target.closest('[data-go]')
  const id = button?.dataset.go
  if (!id || id === 'suggest') return
  if (id === 'home') {
    if (book.carry) {
      // The checkpoint contains only stop statistics. The URL fragment stays on device.
      const saved = prompt(
        say(
          'Kopier denne lenken før du går ut. Avbryt for å bli her.',
          'Copy this link before leaving. Cancel to stay.',
        ),
        path('map'),
      )
      if (saved === null) return
    }
    location.assign(home)
    return
  }
  if (id === 'flip') {
    rustle(true)
    flipped = !flipped
    postcard()
    root.querySelector('[data-go=flip]').focus({ preventScroll: true })
    return
  }
  if (id === 'edition') {
    rustle(true)
    first = !first
    postcard()
    return
  }
  if (id === 'reset') {
    if (
      confirm(
        say(
          'Slette alle stempler og etapper og starte på nytt?',
          'Clear all stamps and sections and restart the trip?',
        ),
      )
    ) {
      book.reset()
      go('map')
    }
    return
  }
  if (button.classList.contains('primary')) {
    button.textContent = say('Laster …', 'Loading…')
    button.setAttribute('aria-busy', 'true')
    button.disabled = true
  }
  go(id)
})
function boot() {
  if (stop && open(book.state, stop)) {
    history.replaceState(null, '', path(stop + (params.has('part') ? '@' + params.get('part') : '')))
    book.select(stop)
    checkpoint()
    import('./play.js')
      .then(({ play }) => play({ root, id: stop, go, book, notice, action, checkpoint, failure }))
      .catch(failure)
  } else if (card) postcard()
  else {
    history.replaceState(null, '', path('map'))
    map()
  }
}
function failure(err) {
  console.error(err)
  root.innerHTML =
    '<section class="panel"><h2>' +
    say('Kunne ikke åpne bakken', 'Could not open the hill') +
    '</h2>' +
    action('map', say('Til kartet', 'Return to map'), 'primary') +
    '</section>'
}
addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload()
})
try {
  boot()
} catch (err) {
  failure(err)
}
