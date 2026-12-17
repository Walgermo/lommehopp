import { decimal, t } from '../i18n.js'
import './podium.css'

function awards() {
  return [
  ['finish', t('Fjordkongen'), t('Først i vannet'), duration],
  ['speed', t('Raketten'), t('Toppfart'), (n) => n + t(' km/t')],
  ['jump', t('Ørna'), t('Lengste stående hopp'), (n) => n.toFixed(2).replace('.', decimal) + ' m'],
  ['spin', t('Vaskemaskinen'), t('Mest rotasjon'), (n) => n + '°'],
  ['fall', t('Katastrofen'), t('Villeste fall'), (n) => n + ' p'],
  ['splash', t('Tsunamien'), t('Største plask'), (n) => n + ' p'],
  ['rocks', t('Steinsamleren'), t('Flest steintreff'), (n) => n + t(' treff')],
  ['style', t('Stilisten'), t('Best stil'), (n) => n + ' p'],
  ]
}
function duration(ms) {
  const n = Math.round(ms)
  return (
    Math.floor(n / 60000) +
    ':' +
    String(Math.floor(n / 1000) % 60).padStart(2, '0') +
    decimal +
    String(n % 1000).padStart(3, '0')
  )
}
function el(tag, text, cls) {
  const node = document.createElement(tag)
  if (text != null) node.textContent = text
  if (cls) node.className = cls
  return node
}
function button(label, click) {
  const b = el('button', label)
  b.type = 'button'
  b.addEventListener('click', click)
  return b
}
function showAwards(riders) {
  const list = el('ul', null, 'prizes')
  for (const [key, name, reason, format] of awards()) {
    const metric = (r) => (key === 'finish' ? -(r.finish ?? Infinity) : r.stats[key])
    const best = Math.max(...riders.map(metric))
    const winners = riders.filter(
      (r) => metric(r) === best && (key === 'finish' ? r.finish != null : best > 0),
    )
    const row = el('li')
    const what = el('div', name)
    what.append(el('small', reason))
    row.append(
      what,
      el('strong', winners.map((r) => r.name).join(', ') || t('Ingen')),
      el('span', winners.length ? format(Math.abs(best)) : '–'),
    )
    list.append(row)
  }
  return list
}
function showClips(clips, replay, save) {
  const group = el('div', null, 'clips')
  for (const clip of clips) {
    const row = el('div')
    const play = button(clip.title, () => replay(clip))
    const film = button(t('Lagre film'), () => save(clip))
    film.setAttribute('aria-label', t('Lagre film · ') + clip.title)
    row.append(play, film)
    group.append(row)
  }
  return group
}

export function createPodium(container, { vote, replay, save, ready }) {
  // IDs only exist in the current room. Two identical nicknames need not
  // belong to the same skier. Count a duel once per completed round.
  const duels = new Map()
  let lastRound, localId, countdown, ballots, timer, choices, auto

  function build(state, myId, clips) {
    for (const id of duels.keys()) {
      if (!state.players.some((p) => p.id === id)) duels.delete(id)
    }
    const ranked = [...state.riders].sort(
      (a, b) => (a.finish ?? Infinity) - (b.finish ?? Infinity) || b.s - a.s,
    )
    const me = ranked.find((r) => r.id === myId)
    const winner = ranked.find((r) => r.finish != null)
    const header = el('div', null, 'podium-head')
    header.append(
      el('div', 'Heat ' + state.round + ' · ' + (winner ? t('Først i fjorden') : t('Tiden er ute')), 'overline'),
    )
    const tied = winner && ranked[1]?.finish === winner.finish
    const title = el(
      'h2',
      tied
        ? t('Delt seier!')
        : winner
          ? winner === me
            ? t('Du vant!')
            : winner.name + t(' vant!')
          : t('Ingen i fjorden'),
    )
    if (winner) title.append(el('span', duration(winner.finish)))
    header.append(title)
    const runner = ranked[1]
    const streak = state.players.find((p) => p.id === winner?.id)?.streak
    if (!tied && (runner?.finish != null || streak > 1)) {
      const parts = []
      if (runner?.finish != null)
        parts.push(
          (Math.round(runner.finish - winner.finish) || '<1') +
            t(' ms foran ') +
            (runner === me ? t('deg') : runner.name),
        )
      if (streak > 1) parts.push(streak + t(' seire på rad'))
      header.append(el('div', parts.join(' · '), 'margin'))
    }
    const choice = el('div', null, 'ballot')
    const prompt = el('div', state.daily ? t('Dagens fjord · Neste løp') : t('Stem på fjellet'))
    if (ready) {
      const next = el('label')
      auto = el('input')
      auto.type = 'checkbox'
      auto.onchange = () => ready(auto.checked)
      next.append(auto, t('Bli med på neste heat'))
      choice.append(next)
    }
    countdown = el('span')
    prompt.append(countdown)
    choice.append(prompt)
    choices = state.choices.map((seed) => {
      const b = button(seed === state.seed ? t('Samme fjell') : t('Nytt fjell'), () => vote(seed))
      b.append(el('span'))
      choice.append(b)
      return [seed, b]
    })
    const nav = el('div', null, 'podium-nav')
    const results = el('ol', null, 'standings')
    results.setAttribute('aria-label', t('Plassering og innbyrdes seire i dette rommet'))
    for (const r of ranked) {
      const row = el('li', null, r === me ? 'mine' : '')
      const position = el(
        'b',
        r.finish == null ? '–' : ranked.findIndex((other) => other.finish === r.finish) + 1,
      )
      position.style.borderColor = r.color
      const name = el('strong', r.name + (r === me ? t(' (du)') : ''))
      if (r.finish != null && r.finish === winner.finish) name.classList.add('champion')
      row.append(position, name)
      if (me && r !== me && (me.finish != null || r.finish != null)) {
        const scores = duels.get(r.id) ?? [0, 0]
        if (r.finish !== me.finish) scores[(me.finish ?? Infinity) < (r.finish ?? Infinity) ? 0 : 1]++
        duels.set(r.id, scores)
        const duel = el('small', scores.join('–'))
        duel.title = t('Seire i rommet · du mot ') + r.name
        row.append(duel)
      }
      row.append(el('span', r.finish == null ? t('Brutt') : duration(r.finish)))
      results.append(row)
    }
    const table = el('div')
    table.append(results)
    if (me && results.querySelector('small'))
      table.append(el('p', t('Innbyrdes seire her i rommet · dine står først.')))
    const tabs = [
      [t('Resultat'), table],
      [t('Kåringer'), showAwards(ranked)],
    ]
    if (clips.length) tabs.push([t('Reprise'), showClips(clips, replay, save)])
    const content = el('div', null, 'podium-content')
    for (const [label, page] of tabs) {
      const b = button(label, () => {
        for (const tab of nav.children) tab.setAttribute('aria-pressed', String(tab === b))
        content.replaceChildren(page)
      })
      nav.append(b)
    }
    nav.firstChild.click()
    container.replaceChildren(header, choice, nav, content)
    container.scrollTop = 0
    timer = ballots = null
  }
  function update(state, myId, clips = []) {
    if (myId !== localId) {
      localId = myId
      lastRound = undefined
      duels.clear()
    }
    if (state.round !== lastRound) {
      lastRound = state.round
      build(state, myId, clips)
    }
    const seconds = Math.max(0, Math.ceil(state.remaining))
    if (timer !== seconds) {
      timer = seconds
      countdown.textContent = (state.daily ? t('Om ') : t('Avgjøres om ')) + seconds + ' s'
    }
    const local = state.players.find((p) => p.id === myId)
    if (auto) auto.checked = !!local?.ready
    const pick = local?.vote
    const votes = state.players.filter((p) => p.connected).map((p) => p.vote)
    const key = pick + '/' + votes.join(',')
    if (key === ballots) return
    ballots = key
    for (const [seed, b] of choices) {
      b.lastChild.textContent = votes.filter((v) => v === seed).length
      b.setAttribute('aria-pressed', String(seed === pick))
    }
  }
  return {
    update,
    dispose() {
      duels.clear()
      container.replaceChildren()
    },
  }
}
