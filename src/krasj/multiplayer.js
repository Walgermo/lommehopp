import { t } from '../i18n.js'
import { rushProfile } from '../email-verify.js'
import { profileRequest } from '../profile-api.js'
import { cacheProfile, currentProfile, forgetProfile } from '../rewards.js'
import { connectRoom, takeSeat } from '../multiplayer/connection.js'
import { multiplayerUI } from './multiplayer-ui.js'
import { onlineRun } from './online-run.js'

const validCode = (code) => /^[A-Z0-9]{6}$/.test(code)
function address(room) {
  const url = new URL(location.href)
  if (room) url.searchParams.set('room', room)
  else url.searchParams.delete('room')
  history.replaceState(null, '', url)
}

// Keep the network lifecycle separate from the solo leaderboard and run
// tickets. Only a confirmed result can start a multiplayer highlight reel.
export function bindMultiplayer(game, invited) {
  let link, code, id, state, match, profileId, requested
  let epoch = 0,
    active = false,
    watching = false,
    online = false
  const send = (packet) => link?.send(packet)
  const ui = multiplayerUI({
    create: () => join('new'),
    quick: () => join('public'),
    join: (room) => join(room.toUpperCase()),
    retry: () => join(code || requested),
    start: () => send({ type: 'start' }),
    cup: (enabled) => send({ type: 'cup', enabled }),
    ready: (ready) => send({ type: 'ready', ready }),
    getName: () => currentProfile()?.name,
    leave,
    replay(highlights) {
      if (state?.phase !== 'results' || !match?.run.done || watching) return
      watching = true
      sync()
      game.play(highlights)
    },
  })

  function leave() {
    epoch++
    link?.stop()
    link = code = id = state = match = profileId = requested = null
    online = watching = active = false
    delete document.body.dataset.multiplayer
    delete document.body.dataset.cupLeg
    address()
    ui.close()
    game.reset()
  }

  function sync() {
    if (!online || !state) return
    const { phase, hostId, remaining, round, daily } = state
    const count = state.players.length
    // Keep anyone who departed after finishing in the standings. Only
    // current seats count for starting the next race.
    const players =
      phase === 'race' || phase === 'results'
        ? state.riders.map((r) => {
            const seat = state.players.find((p) => p.id === r.id)
            return { ...r, ...seat, departed: !seat }
          })
        : state.players
    const canStart =
      id === hostId && count >= 2 && state.players.every((p) => p.connected && (p.ready || p.id === id))
    ui.update({
      phase: watching ? 'replay' : phase === 'results' ? 'result' : phase === 'race' ? 'run' : phase,
      code,
      id,
      hostId,
      remaining,
      round,
      leg: state.leg,
      players,
      count,
      public: daily,
      canStart,
      canReplay: Boolean(match?.run.done),
      invite: location.origin + '/krasj.html?room=' + code,
    })
  }

  function receive(frame) {
    const newRound = !state || state.round !== frame.round
    const changed = newRound || frame.phase !== state.phase
    if (state?.leg !== frame.leg) {
      if (frame.leg) document.body.dataset.cupLeg = frame.leg
      else delete document.body.dataset.cupLeg
    }
    state = frame
    online = true
    if (frame.phase === 'lobby') {
      if (changed) {
        match = null
        watching = false
        game.reset()
      }
    } else {
      if (!match || newRound) {
        watching = false
        match = onlineRun(id, send)
        game.begin(match)
      }
      match.receive(frame, performance.now())
      if (changed && frame.phase === 'results') game.finish(match)
    }
    sync()
  }

  function error(message) {
    if (!active) return
    online = watching = false
    game.reset()
    ui.update({ phase: 'error', error: t(message), canRetry: true })
  }

  async function join(room, seat) {
    if (!room || (room !== 'new' && room !== 'public' && !validCode(room))) return
    const attempt = ++epoch
    link?.stop()
    requested = room
    link = profileId = state = match = code = id = null
    online = watching = false
    active = true
    document.body.dataset.multiplayer = 'true'
    ui.update({ phase: 'joining' })
    game.unlock()
    try {
      let profile = currentProfile()
      if (!seat) {
        if (!profile) {
          if (await game.joinProfile()) profile = currentProfile()
        } else profile = await rushProfile()
        if (attempt !== epoch) return
        if (!profile) {
          active = false
          delete document.body.dataset.multiplayer
          return ui.open(validCode(room) ? room : '')
        }
        cacheProfile(profile)
      }
      profileId = profile.id
      link = connectRoom(
        { type: 'join-krasj', mode: 'krasj', room },
        {
          seat,
          profileId,
          async authorize(challenge) {
            try {
              return await profileRequest('rush', { challenge })
            } catch (err) {
              throw Error(err.status ? err.message : 'Kunne ikke bekrefte profilen. Prøv igjen.')
            }
          },
          welcome(packet) {
            id = packet.id
            code = packet.room
            address(code)
          },
          update: receive,
          retry(remaining) {
            online = watching = false
            match = state = null
            game.reset()
            ui.update({ phase: 'reconnecting', remaining })
          },
          error,
        },
      )
    } catch (err) {
      if (attempt !== epoch) return
      if (err.status === 404) forgetProfile()
      error(err.status ? err.message : 'Kunne ikke bekrefte profilen.')
    }
  }

  function restore(navigation) {
    const room = new URLSearchParams(location.search).get('room')?.toUpperCase()
    const profile = currentProfile()
    const seat = takeSeat(room, profile?.id, navigation, 'krasj')
    if (seat && profile?.emailVerified) join(room, seat)
    else if (validCode(room)) ui.open(room)
    else if (new URLSearchParams(location.search).get('multiplayer') === '1') {
      const url = new URL(location.href)
      url.searchParams.delete('multiplayer')
      history.replaceState(history.state, '', url)
      ui.open()
    }
  }
  window.addEventListener('pagehide', () => link?.park())
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted || !active) return
    game.reset()
    restore('back_forward')
  })
  function checkOwner() {
    if (profileId && currentProfile()?.id !== profileId) leave()
  }
  window.addEventListener('storage', checkOwner)
  window.addEventListener('profilechange', checkOwner)
  if (invited) restore(performance.getEntriesByType('navigation')[0]?.type)

  return {
    get active() {
      return active
    },
    get info() {
      return (
        active && {
          code,
          id,
          phase: state?.phase,
          round: state?.round,
          leg: state?.leg,
          players: state?.players.length,
        }
      )
    },
    step(now, read) {
      if (!online || !match) return
      const rivals = match.step(now, read)
      return { run: match.run, inputs: match.inputs, rivals }
    },
    requestLeave: ui.requestLeave,
    exitReplay() {
      watching = false
      sync()
    },
  }
}
