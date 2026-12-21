import { storage } from './storage.js'
import { dailyGoal, disciplines } from './goals.js'
import { currentProfile } from './rewards.js'
import { t as tr } from './i18n.js'
import { recordTarget } from './progress.js'

const NEXT_KEY = 'lh-habit-next-v1'
const RUNS_KEY = 'lh-habit-runs-v1'
const DONE_KEY = 'lh-habit-done-v1'
const PIN_MS = 48 * 60 * 60 * 1000
const oslo = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo' })
const osloWeekday = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Oslo',
  weekday: 'short',
})

const hrefs = {
  race: '/',
  jump: '/?hopp',
  tur: '/?fri',
  fri: '/?fri',
  park: '/triksparken.html',
  pond: '/vannsklie.html',
  krasj: '/krasj.html',
  rush: '/fjordrush.html',
}

function canonicalMode(mode) {
  return mode === 'fri' ? 'tur' : mode
}

export function modeHref(mode) {
  return hrefs[canonicalMode(mode)] || hrefs[mode] || '/'
}

export function modeLabel(mode) {
  const key = canonicalMode(mode)
  return key === 'rush' ? 'Fjordrush' : tr(disciplines[key] || mode)
}

export function todayOslo() {
  return oslo.format(new Date())
}

export function todayChallenge() {
  const day = todayOslo()
  return { day, mode: dailyGoal(day), label: modeLabel(dailyGoal(day)), href: modeHref(dailyGoal(day)) }
}

function readJson(key) {
  try {
    return JSON.parse(storage.getItem(key))
  } catch {
    return null
  }
}

export function readPinnedNext() {
  const next = readJson(NEXT_KEY)
  if (!next?.mode || !next.expires || next.expires < Date.now()) {
    if (next) storage.setItem(NEXT_KEY, '')
    return null
  }
  return next
}

export function pinNext(next) {
  const mode = canonicalMode(next.mode)
  const value = {
    mode,
    href: next.href || modeHref(mode),
    label: next.label || modeLabel(mode),
    reason: next.reason || '',
    expires: Date.now() + PIN_MS,
  }
  storage.setItem(NEXT_KEY, JSON.stringify(value))
  return value
}

export function clearPinnedNext() {
  storage.setItem(NEXT_KEY, '')
}

export function markDoneForToday() {
  clearPinnedNext()
  storage.setItem(DONE_KEY, todayOslo())
  trackHabit('done_for_today', { day: todayOslo() })
}

export function isDoneForToday() {
  return storage.getItem(DONE_KEY) === todayOslo()
}

function runLog() {
  const log = readJson(RUNS_KEY)
  if (!log || !Array.isArray(log.days)) return { first: null, days: [], runs: [], count: 0 }
  if (!Array.isArray(log.runs)) log.runs = log.days.slice()
  return log
}

export function recordFinishedRun(mode, detail = {}) {
  const sport = canonicalMode(mode)
  const day = todayOslo()
  const log = runLog()
  const first = !log.first
  if (first) log.first = day
  if (!log.days.includes(day)) log.days.push(day)
  log.runs.push(day)
  log.count = (log.count || 0) + 1
  log.last = { day, mode: sport, at: Date.now(), ...detail }
  if (log.days.length > 60) log.days = log.days.slice(-60)
  if (log.runs.length > 200) log.runs = log.runs.slice(-200)
  storage.setItem(RUNS_KEY, JSON.stringify(log))

  const profile = currentProfile()
  const challenge = todayChallenge()
  let next
  if (profile && challenge.mode !== sport && profile.last !== day) {
    next = pinNext({
      mode: challenge.mode,
      reason: tr('Dagens utfordring'),
    })
  } else if (detail.best && detail.score != null) {
    next = pinNext({
      mode: sport,
      reason: tr('Slå din lokale rekord'),
    })
  } else {
    next = pinNext({
      mode: sport,
      reason: tr('Én runde til'),
    })
  }

  trackHabit('finished_run', { mode: sport, first, day })
  const targets = recordTarget(sport, detail.score)
  return { first, next, log, challenge, targets }
}

export function trackHabit(event, props = {}) {
  const body = JSON.stringify({ event, ...props, t: Date.now() })
  try {
    if (navigator.sendBeacon) {
      navigator.sendBeacon('/api/habit', new Blob([body], { type: 'application/json' }))
      return
    }
  } catch {
    /* fall through */
  }
  fetch('/api/habit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: true,
  }).catch(() => {})
}

function pad2(n) {
  return String(n).padStart(2, '0')
}

function localStamp(d) {
  return (
    d.getFullYear() +
    pad2(d.getMonth() + 1) +
    pad2(d.getDate()) +
    'T' +
    pad2(d.getHours()) +
    pad2(d.getMinutes()) +
    pad2(d.getSeconds())
  )
}

function utcStamp(d) {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
}

export function reminderIcs(mode) {
  const sport = canonicalMode(mode)
  const label = modeLabel(sport)
  const start = new Date()
  start.setDate(start.getDate() + 1)
  start.setHours(18, 0, 0, 0)
  const end = new Date(start.getTime() + 20 * 60 * 1000)
  const url = location.origin + modeHref(sport)
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Lommehopp//Habit//NO',
    'BEGIN:VEVENT',
    'UID:lommehopp-' + sport + '-' + localStamp(start) + '@lommehopp.com',
    'DTSTAMP:' + utcStamp(new Date()),
    'DTSTART:' + localStamp(start),
    'DTEND:' + localStamp(end),
    'SUMMARY:Lommehopp · ' + label,
    'DESCRIPTION:' + tr('Din påminnelse om en runde i ') + label + '\\n' + url,
    'URL:' + url,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')
}

export function downloadReminder(mode) {
  const blob = new Blob([reminderIcs(mode)], { type: 'text/calendar;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'lommehopp-' + mode + '.ics'
  a.click()
  URL.revokeObjectURL(a.href)
  trackHabit('reminder_opt_in', { mode })
}

function osloMonday() {
  const today = todayOslo()
  const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(osloWeekday.format(new Date()))
  const [y, m, d] = today.split('-').map(Number)
  const monday = new Date(Date.UTC(y, m - 1, d - (weekday < 0 ? 0 : weekday)))
  return monday.toISOString().slice(0, 10)
}

export function weekRunCount() {
  const start = osloMonday()
  return runLog().runs.filter((d) => d >= start).length
}
