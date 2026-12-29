import { currentProfile } from '../rewards.js'

export const stops = ['summit', 'fork', 'jump', 'rock', 'park', 'cafe', 'cabin', 'pond', 'fjord']
export const village = ['park', 'cafe', 'cabin']
export const legs = ['ridge', 'kite', 'rounds', 'forest', 'channel']
export const destinations = [...stops, ...legs]
export const sections = 3
export const cleared = (s, id) => s.legs[id]?.length ?? 0
export const finished = (s, id) => cleared(s, id) === sections
export const versions = {
  ridge: 'ridge1',
  kite: 'kite1',
  rounds: 'rounds1',
  forest: 'forest1',
  channel: 'channel1',
  summit: 'drop1',
  fork: '794401-v5',
  jump: 'classic1',
  rock: 'rock1',
  park: 'park1',
  cafe: 'krasj2',
  cabin: 'launch1',
  pond: 'bay-open1',
  fjord: '547451-v3',
}
const fields = {
  summit: ['ms', 'pin'],
  fork: ['line'],
  jump: ['cm', 'gate'],
  rock: ['clearance'],
  park: ['tricks', 'variety', 'points'],
  cafe: ['chain'],
  cabin: ['secondary'],
  pond: ['gates', 'centres'],
  fjord: ['ms', 'marks', 'gold'],
}
export function fresh(epoch = 0) {
  return {
    version: 2,
    legs: {},
    epoch,
    stamps: {},
    exits: [],
    active: 'summit',
    first: null,
    guided: false,
    last: null,
  }
}
export const villageCount = ({ stamps }) => village.filter((id) => stamps[id]).length
export const complete = ({ stamps }) => stops.every((id) => stamps[id])
export function open(s, id) {
  if (id === 'summit') return true
  if (id === 'ridge') return Boolean(s.stamps.summit)
  if (id === 'fork') return finished(s, 'ridge')
  if (id === 'rock' || id === 'jump') return s.exits.includes(id)
  if (id === 'kite') return Boolean(s.stamps.rock || s.stamps.jump)
  if (village.includes(id))
    return finished(s, 'kite') && (!villageCount(s) || !!s.stamps[id] || finished(s, 'rounds'))
  if (id === 'rounds') return villageCount(s) > 0
  if (id === 'forest') return finished(s, 'rounds') && villageCount(s) >= 2
  if (id === 'pond') return finished(s, 'forest')
  if (id === 'channel') return Boolean(s.stamps.pond)
  return id === 'fjord' && finished(s, 'channel')
}
export function next(s) {
  if (!s.stamps.summit) return 'summit'
  if (!finished(s, 'ridge')) return 'ridge'
  if (!s.stamps.fork) return 'fork'
  if (!open(s, 'kite')) return s.exits.at(-1)
  if (!finished(s, 'kite')) return 'kite'
  if (villageCount(s) && !finished(s, 'rounds')) return 'rounds'
  if (villageCount(s) < 2) return 'village'
  if (!finished(s, 'forest')) return 'forest'
  if (!s.stamps.pond) return 'pond'
  if (!finished(s, 'channel')) return 'channel'
  if (!s.stamps.fjord) return 'fjord'
  if (s.exits.length < 2) return 'fork'
  return stops.find((id) => !s.stamps[id]) || 'card'
}
function cleanStamps(source) {
  const stamps = {}
  for (const id of stops) {
    const value = source?.[id]
    if (!fields[id].every((key) => Number.isFinite(value?.[key]))) continue
    if (id === 'fork' && Math.abs(value.line) !== 1) continue
    stamps[id] = Object.fromEntries(fields[id].map((k) => [k, value[k]]))
  }
  return stamps
}
function restore(raw) {
  if (!raw) return null
  try {
    const data = JSON.parse(raw)
    if (
      ![1, 2].includes(data?.version) ||
      !Number.isSafeInteger(data.epoch) ||
      !data.stamps ||
      !Array.isArray(data.exits)
    )
      return null
    const s = fresh(data.epoch)
    s.stamps = cleanStamps(data.stamps)
    if (data.version === 1) {
      // Grandfather only the crossings a player has already passed. Keep
      // the original stamps and first-delivery snapshot.
      const reached = [s.stamps.fork, villageCount(s), villageCount(s) >= 2, s.stamps.pond, s.stamps.fjord]
      legs.forEach((id, i) => {
        if (reached[i]) s.legs[id] = Array(sections).fill(0)
      })
    } else {
      for (const id of legs) {
        const scores = data.legs?.[id]
        if (scores == null) continue
        if (
          !Array.isArray(scores) ||
          scores.length > sections ||
          !scores.every((n) => Number.isSafeInteger(n) && n >= 0)
        )
          return null
        s.legs[id] = scores
      }
    }
    s.exits = [...new Set(data.exits.filter((id) => ['jump', 'rock'].includes(id)))]
    if (
      legs.some((id) => cleared(s, id) > 0 && !open(s, id)) ||
      s.exits.length !== data.exits.length ||
      !!s.stamps.fork !== !!s.exits.length ||
      Object.keys(data.stamps).some((id) => !s.stamps[id] || !open(s, id))
    )
      return null
    if (s.stamps.fjord) {
      s.first = cleanStamps(data.first)
      if (
        !s.first.fjord ||
        Object.keys(s.first).length < 7 ||
        Object.keys(data.first).some(
          (id) => !s.first[id] || !s.stamps[id] || !open({ ...s, stamps: s.first }, id),
        )
      )
        return null
    }
    s.guided = data.guided === true
    s.active = open(s, data.active) ? data.active : next(s)
    s.last = destinations.includes(data.last) ? data.last : null
    return s
  } catch {
    return null
  }
}
export function award(s, id, stats, section = cleared(s, id)) {
  if (!open(s, id)) throw Error('Locked campaign stop')
  if (legs.includes(id)) {
    if (!Number.isInteger(section) || section < 0 || section >= sections || section > cleared(s, id))
      throw Error('Locked section')
    if (!Number.isSafeInteger(stats?.points) || stats.points < 0) throw Error('Incomplete section')
    const scores = (s.legs[id] ??= [])
    scores[section] = Math.max(scores[section] ?? 0, stats.points)
    s.last = id
    s.active = next(s)
    return s
  }
  return stamp(s, id, stats)
}
// Both tabs may have started a different unlocked village event before
// either was saved. Merge both clears, still requiring rounds before forest.
function stamp(s, id, stats) {
  const record = cleanStamps({ [id]: stats })[id]
  if (!record) throw Error('Incomplete stop record: ' + id)
  const branch = id === 'fork' ? (record.line < 0 ? 'rock' : 'jump') : null
  if (branch && !s.exits.includes(branch)) s.exits.push(branch)
  const prior = s.stamps[id]
  const better = {
    summit: (r) => -r.ms,
    rock: (r) => r.clearance,
    jump: (r) => r.cm,
    park: (r) => r.variety * 1e6 + r.points,
    cafe: (r) => r.chain,
    cabin: (r) => r.secondary,
    pond: (r) => r.centres * 10 + r.gates,
    fjord: (r) => r.gold * 1e6 - r.ms,
  }[id]
  if (!prior || branch || (better && better(record) > better(prior))) s.stamps[id] = record
  s.last = id
  if (id === 'fjord' && !s.first) s.first = { ...s.stamps }
  s.active = branch || next(s)
  return s
}
export const saveKey = (owner) => 'lh-post-v1-' + (owner ? 'player-' + owner : 'guest')
const get = (store, key) => {
  try {
    return store?.getItem(key)
  } catch {
    return null
  }
}
const put = (store, key, text) => {
  try {
    store.setItem(key, text)
    return store.getItem(key) === text
  } catch {
    return false
  }
}
const read = (store, key) => restore(get(store, key)) || restore(get(store, key + '.backup'))

// A tab can have newer stamps after a quota failure. Recover them without
// overwriting a later reset in another tab or dropping that tab's progress.
function resume(local, session, key) {
  const durable = read(local, key)
  const tab = read(session, key)
  if (!tab || durable?.epoch > tab.epoch) return durable
  if (!durable || tab.epoch > durable.epoch) return tab
  const { active, last } = tab
  tab.exits = [...new Set([...tab.exits, ...durable.exits])]
  tab.first = durable.first || tab.first
  for (const id of legs) {
    if (!durable.legs[id]) continue
    const scores = (tab.legs[id] ??= [])
    durable.legs[id].forEach((value, i) => {
      scores[i] = Math.max(scores[i] ?? 0, value)
    })
  }
  for (const id of stops) {
    const record = durable.stamps[id]
    if (record && (id !== 'fork' || !tab.stamps.fork)) stamp(tab, id, record)
  }
  tab.active = open(tab, active) ? active : next(tab)
  tab.last = last || durable.last
  return tab
}

// Re-read before each write. A confirmed reset invalidates outstanding attempts.
export function journal(owner, local, session, carry = '') {
  const key = saveKey(owner)
  let state = resume(local, session, key) || restore(carry) || fresh()
  let level = 'memory'
  function write() {
    const text = JSON.stringify(state)
    if (put(local, key, text)) {
      level = 'local'
      try {
        session?.removeItem(key)
        session?.removeItem(key + '.backup')
      } catch {}
    } else if (put(session, key, text)) level = 'session'
    else level = 'memory'
    if (level !== 'memory') put(level === 'local' ? local : session, key + '.backup', text)
  }
  write()
  function edit(change) {
    const latest =
      level === 'local' ? read(local, key) : level === 'session' ? resume(local, session, key) : null
    if (latest && latest.epoch !== state.epoch) throw Error('Campaign reset')
    state = change(latest || state)
    write()
    return state
  }
  return {
    get state() {
      return state
    },
    get level() {
      return level
    },
    get carry() {
      return level === 'memory' ? JSON.stringify(state) : ''
    },
    select(id) {
      return edit((s) => {
        if (!open(s, id)) throw Error('Locked campaign stop')
        s.active = id
        return s
      })
    },
    guide(on) {
      return edit((s) => ({ ...s, guided: !!on }))
    },
    reset() {
      return edit((s) => fresh(s.epoch + 1))
    },
    attempt(id, version, demo = false, section = cleared(state, id)) {
      if (!open(state, id) || versions[id] !== version || demo) return () => false
      if (
        legs.includes(id) &&
        (!Number.isInteger(section) || section < 0 || section >= sections || section > cleared(state, id))
      )
        return () => false
      const epoch = state.epoch
      let ended = false
      return (result) => {
        if (ended) return false
        ended = true
        if (!result?.won || state.epoch !== epoch) return false
        edit((s) => (village.includes(id) ? stamp(s, id, result.stats) : award(s, id, result.stats, section)))
        return true
      }
    },
  }
}
export function localJournal(carry = '') {
  let local, session
  try {
    local = window.localStorage
  } catch {}
  try {
    session = window.sessionStorage
  } catch {}
  return journal(currentProfile()?.id, local, session, carry)
}
export function hasPatch() {
  const key = saveKey(currentProfile()?.id)
  let local, session
  try {
    local = window.localStorage
  } catch {}
  try {
    session = window.sessionStorage
  } catch {}
  const state = resume(local, session, key)
  return state ? complete(state) : false
}
