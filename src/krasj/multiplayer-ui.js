import { language, t } from '../i18n.js'
import { LENGTH } from './terrain.js'
import './multiplayer.css'

const $ = (id) => document.getElementById('party' + id)
const points = new Intl.NumberFormat(language).format
const text = (node, value) => {
  if (node.textContent !== value) node.textContent = value
}

function readyStatus(player, host) {
  if (player.departed) return t('Forlot rommet')
  if (!player.connected) return t('Frakoblet')
  return player.ready || host ? t('Klar') : t('Venter')
}

function eventName(leg) {
  if (leg === 1) return t('Lengste serie')
  if (leg === 2) return t('Presisjon')
  return t('Mest skade')
}

function cupGoal(leg) {
  if (leg === 1) return t('Treff flest mulig ting på rad. Ett cuppoeng per motspiller du slår i hver runde.')
  if (leg === 2) return t('Hold den gule streken i midten av måleren ved de to første passeringene (20 + 30 %). Treff midt på bjella eller kjelken (50 %).')
  return t('Knus for flest poeng. Flest cuppoeng til sammen vinner!')
}

function mark(p, leg) {
  if (leg === 1) return '×' + p.objective
  if (leg === 2) return p.objective + '%'
  return points(p.score) + ' p'
}

// Keep the position slots in place. Scores and places can change many times per second.
function standings(list) {
  const rows = Array.from({ length: 4 }, () => {
    const row = document.createElement('li')
    row.innerHTML = '<b></b><span><strong></strong><small></small></span><em></em><i></i>'
    list.append(row)
    return row
  })
  return (state, racing, result) => {
    const players = [...state.players]
    const by = result && state.leg === 3 ? 'cupPoints' : state.leg ? 'objective' : 'score'
    if (racing || result) players.sort((a, b) => Number(!!a.dnf) - Number(!!b.dnf) || b[by] - a[by])
    let place = 1
    for (const [i, row] of rows.entries()) {
      const p = players[i]
      row.hidden = !p
      if (!p) continue
      const me = p.id === state.id
      const host = p.id === state.hostId
      const [bib, identity, score, progress] = row.children
      const [name, hint] = identity.children
      row.classList.toggle('partySelf', me)
      row.style.setProperty('--jersey', p.color)
      if (i && players[i - 1][by] !== p[by]) place = i + 1
      text(bib, p.dnf ? '–' : String(racing || result ? place : i + 1))
      text(name, racing && me ? t('Du') : p.name)
      if (racing || result)
        text(
          score,
          p.dnf ? t('Brutt') : by === 'cupPoints' ? t('Cup · {0}', p.cupPoints) : mark(p, state.leg),
        )
      if (racing) {
        progress.style.transform = 'scaleX(' + Math.min(1, Math.max(0, p.s / LENGTH)) + ')'
        row.classList.toggle('partyOffline', !p.connected)
        continue
      }
      const status = readyStatus(p, host)
      const labels = []
      if (me) labels.push(t('Du'))
      if (host) labels.push(t('Vert'))
      if (result) labels.push(status)
      else text(score, status)
      if (state.leg) labels.push(by === 'cupPoints' ? mark(p, state.leg) : t('Cup · {0}', p.cupPoints))
      if (result && state.leg === 2 && p.marks && !p.dnf) labels.push(p.marks.join(' + '))
      if (p.wins) labels.push(t('Seire · {0}', p.wins))
      text(hint, labels.join(' · '))
    }
    return result ? resultTitle(players, state.id, by) : ''
  }
}

function resultTitle(players, id, by) {
  const winner = players[0]
  if (!winner || winner.dnf) return t('Resultater')
  if (players.some((p) => p !== winner && !p.dnf && p[by] === winner[by])) return t('Delt seier!')
  return winner.id === id ? t('Du vant!') : t('{0} vant!', winner.name)
}

export function multiplayerUI(actions) {
  const dialog = $('')
  const code = $('Code')
  const launch = document.getElementById('multiplayer')
  const roster = standings($('Roster'))
  const live = standings($('Live'))
  let state,
    confirmExit = false,
    copyTimer

  function close() {
    dialog.close()
    clearTimeout(copyTimer)
    $('Exit').hidden = $('Count').hidden = $('Live').hidden = true
    $('Waiting').hidden = true
    $('Link').hidden = true
    text($('Copy').lastElementChild, t('Kopier lenke'))
    state = undefined
    confirmExit = false
  }

  function open(room = '') {
    const name = actions.getName()
    text($('Identity'), name ? t('Du spiller som {0}', name) : t('Nettspill krever bekreftet e-post.'))
    code.value = room
    code.setCustomValidity('')
    update({ phase: 'menu' })
    if (room) $('Join').focus()
  }

  function update(next) {
    const changed = next.phase !== state?.phase
    state = next
    const {
      phase,
      players = [],
      count = players.length,
      id,
      hostId,
      canStart,
      canReplay,
      remaining,
      leg,
    } = state
    const racing = phase === 'run'
    const counting = phase === 'countdown'
    $('Exit').hidden = !racing && !counting
    $('Count').hidden = !counting
    $('Live').hidden = !racing
    if (changed) {
      $('Live').dataset.event = leg ? eventName(leg) : ''
      $('Count').dataset.event = leg ? eventName(leg) : ''
    }
    if (racing) live(state, true, false)
    if (counting) text($('Count'), String(Math.ceil(remaining)))
    $('Waiting').hidden = !racing || !players.some((p) => p.id === id && p.done)
    if (!racing && !counting) confirmExit = false
    if ((racing || counting || phase === 'replay') && !confirmExit) {
      if (dialog.open) {
        dialog.close()
        document.activeElement.blur()
      }
      return
    }
    if (confirmExit && dialog.open) return

    const me = players.find((p) => p.id === id)
    const host = id === hostId
    const result = phase === 'result'
    const room = result || phase === 'lobby'
    const menu = phase === 'menu'
    const error = phase === 'error'
    const locked = leg && count >= 2 && (result ? leg < 3 : leg > 1)
    $('Menu').hidden = !menu
    $('Room').hidden = !room
    $('Invite').hidden = !room || state.public || locked
    $('Format').hidden = !room || !host || state.public || leg === undefined || locked
    $('Classic').setAttribute('aria-pressed', !leg)
    $('Cup').setAttribute('aria-pressed', !!leg)
    $('Goal').hidden = !room || !leg
    $('Films').hidden = !(result && canReplay)
    $('Start').hidden = !room || !host
    $('Ready').hidden = !room || host
    $('Retry').hidden = !error || state.canRetry === false
    $('Stay').hidden = !confirmExit
    text($('Leave'), menu ? t('Tilbake') : room || confirmExit ? t('Forlat rommet') : t('Avbryt'))
    text($('Label'), room ? t('Runde {0} · {1} av 4', state.round || 1, count) : t('2–4 spillere'))
    let title = t('Flerspiller'),
      status = ''
    if (room) {
      const outcome = roster(state, false, result)
      title = result ? outcome : state.public ? t('Åpent rom') : t('Privat rom')
      text($('RoomCode'), state.code)
      text($('Start'), result ? t('Start ny runde') : t('Start runden'))
      $('Start').disabled = !canStart
      const ready = !!me?.ready
      text($('Ready'), ready ? t('Ikke klar likevel') : result ? t('Klar for revansj') : t('Jeg er klar'))
      if (leg) {
        const final = result && leg === 3
        const nextLeg = result ? (leg % 3) + 1 : leg
        text($('Label'), final ? t('Cup · Sluttstilling') : t('Cup · {0}/3 · {1}', leg, eventName(leg)))
        text($('Goal'), (result ? t('Neste · {0}', eventName(nextLeg)) + ' · ' : '') + cupGoal(nextLeg))
        text($('Start'), final ? t('Start ny cup') : t('Start · {0}', eventName(nextLeg)))
        if (!ready && !final) text($('Ready'), t('Jeg er klar'))
      }
      $('Ready').classList.toggle('primary', !ready)
      if (count < 2) status = t('Venter på en motspiller …')
      else if (players.some((p) => !p.connected && !p.departed)) status = t('Venter på ny tilkobling …')
      else if (!host && ready)
        status = t('{0} starter når alle er klare.', players.find((p) => p.id === hostId)?.name || t('Vert'))
      else if (host && !canStart) status = t('Venter på at alle skal bli klare …')
    } else if (confirmExit) {
      title = t('Forlate rommet?')
      status = t('Runden fortsetter mens du velger.')
    } else if (error) {
      title = t('Kunne ikke bli med')
      status = state.error
    } else if (!menu) {
      title = t('Kobler til …')
      if (phase === 'reconnecting')
        title = remaining ? t('Prøver å koble til igjen … {0} s', remaining) : t('Prøver å koble til igjen …')
      status = state.error || ''
    }
    text($('Title'), title)
    text($('Status'), status)
    if (!dialog.open) dialog.showModal()
    if (changed) {
      dialog.scrollTop = 0
      $('Title').focus({ preventScroll: true })
    }
  }

  function requestLeave() {
    if (state?.phase !== 'run' && state?.phase !== 'countdown') return
    confirmExit = true
    update(state)
    $('Stay').focus()
  }
  launch.hidden = false
  launch.onclick = () => open()
  $('Create').onclick = () => actions.create()
  $('Quick').onclick = () => actions.quick()
  $('Classic').onclick = () => actions.cup(false)
  $('Cup').onclick = () => actions.cup(true)
  $('Start').onclick = () => actions.start()
  $('Ready').onclick = () => actions.ready(!state.players.find((p) => p.id === state.id)?.ready)
  $('Retry').onclick = () => actions.retry()
  $('Exit').onclick = requestLeave
  $('Stay').onclick = () => {
    confirmExit = false
    update(state)
  }
  $('Leave').onclick = () => actions.leave()
  $('Replay').onclick = () => actions.replay(true)
  $('Full').onclick = () => actions.replay(false)
  dialog.oncancel = (e) => {
    e.preventDefault()
    if (confirmExit) $('Stay').click()
    else actions.leave()
  }
  code.oninput = () => {
    code.setCustomValidity('')
    code.value = code.value.toUpperCase()
  }
  code.oninvalid = () => code.setCustomValidity(t('Skriv inn romkoden på seks tegn.'))
  $('Form').onsubmit = (e) => {
    e.preventDefault()
    actions.join(code.value.toUpperCase())
  }
  $('Copy').onclick = async () => {
    const { invite } = state
    try {
      await navigator.clipboard.writeText(invite)
      if (state?.invite !== invite) return
      const label = $('Copy').lastElementChild
      text(label, t('Kopiert!'))
      clearTimeout(copyTimer)
      copyTimer = setTimeout(() => text(label, t('Kopier lenke')), 2200)
    } catch {
      if (state?.invite !== invite) return
      const link = $('Link')
      link.hidden = false
      link.value = invite
      link.focus()
      link.select()
    }
  }
  return { open, update, close, requestLeave }
}
