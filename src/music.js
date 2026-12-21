import { storage } from './storage.js'
import { slideMusicLevel } from './sluff-sound.js'
import { clamp } from './physics.js'
import { assets } from './core/assets.js'

const query = new URLSearchParams(location.search),
  route = location.pathname.split('/')[1]
const freeride =
  ['fri', 'tur'].includes(route) ||
  ((!route || route === 'index.html') && !query.has('hopp') && query.has('fri'))
export let music = storage.getItem('music') !== 'off'

// Fjorden at Dusk has a half-beat pickup into each of these phrases at 98 BPM.
// Leave the quiet outro and the final tempo change for continuous playback.
const entries = [12.74, 22.53, 42.12, 61.72, 81.31, 100.9, 140.09, 179.27]
function nextEntry() {
  const last = Number(storage.getItem('dusk-entry'))
  const choices = entries.filter((time) => time !== last)
  const entry = choices[Math.floor(Math.random() * choices.length)]
  storage.setItem('dusk-entry', entry)
  return entry
}

const dusk = { file: 'fjorden-at-dusk', level: 0.12 }
// Match the measured integrated loudness of each recording to -14.2 LUFS.
const rides = [
  { file: 'fjord-breakbeat', title: 'Fjord Breakbeat', trim: 1 },
  { file: 'half-down-the-slope', title: 'Half-Down the Slope', trim: 10 ** (0.1 / 20) },
  { file: 'half-down-the-slope-2', title: 'Half-Down the Slope (2)', trim: 1 },
  { file: 'fjord-ascent', title: 'Fjord Ascent', trim: 10 ** (-0.5 / 20) },
]
let ride,
  duck,
  selected = rides.find((song) => song.file === storage.getItem('ride-music'))

// Play each track once before repeating, even across new mountains and reloads. Only advance when
// the player can hear the music, never for a pause, replay or saved movie.
function nextRide() {
  const recent = (storage.getItem('ride-history') || '').split(',').slice(1 - rides.length)
  const choices = rides.filter((song) => !recent.includes(song.file))
  const song = selected || choices[Math.floor(Math.random() * choices.length)]
  storage.setItem('ride-history', [...recent, song.file].slice(1 - rides.length).join(','))
  return song
}

// Keep the lobby and the avalanche envelope independent of the ride mix.
let volume = clamp(Number(storage.getItem('ride-volume') ?? 70) || 0, 0, 100)
// Fixed cruising level, independent of speed, steering and airtime.
const rideGain = (song) => 0.576 * song.trim * (volume / 100) ** 2

export function setupRideMusic(select, slider, percent) {
  function display() {
    slider.value = volume
    slider.setAttribute('aria-valuetext', volume + ' prosent')
    percent.value = volume + ' %'
  }
  display()
  slider.oninput = () => {
    volume = slider.valueAsNumber
    display()
    storage.setItem('ride-volume', volume)
    if (!lobby && ride?.track && !ride.track.paused)
      ride.fader.gain.setTargetAtTime(rideGain(ride), output.context.currentTime, 0.05)
  }

  for (const song of rides) select.add(new Option(song.title, song.file))
  select.value = selected?.file ?? 'auto'
  select.onchange = () => {
    selected = rides.find((song) => song.file === select.value)
    storage.setItem('ride-music', select.value)
    if (selected && selected !== ride) ride = null
    playback()
  }
}

let output,
  lobby = true,
  newEntry = true,
  target = 1,
  paused = false,
  muted = false

// Join after the effects compressor so carving cannot turn down the music.
// Both paths still share the safety ceiling, mute switch and recorder.
export function scoreBus(ceiling) {
  output = ceiling
  muted = false
  playback()
}

function connect(song) {
  const ctx = output.context
  const track = (song.track = new Audio())
  track.loop = true
  song.fader = ctx.createGain()
  song.fader.gain.value = 0
  ctx.createMediaElementSource(track).connect(song.fader)
  if (song === dusk) song.fader.connect(output)
  else {
    if (!duck) {
      duck = ctx.createGain()
      duck.gain.value = target
      duck.connect(output)
    }
    song.fader.connect(duck)
  }
  track.src = assets.media('/music/' + song.file + '.mp3')
}

function play(song) {
  if (!song.track) connect(song)
  const { track, fader } = song
  clearTimeout(song.stop)
  const ctx = output.context
  if (song === dusk && newEntry) {
    newEntry = false
    const time = nextEntry()
    const seek = () => (track.currentTime = time)
    if (track.readyState) seek()
    else track.addEventListener('loadedmetadata', seek, { once: true })
  }
  // WebKit needs play() in the gesture itself, before awaiting resume().
  if (track.paused) {
    if (ctx.state !== 'running') ctx.resume().catch(() => {})
    track.play().catch(() => {})
  }
  fader.gain.setTargetAtTime(song === dusk ? dusk.level : rideGain(song), ctx.currentTime, 0.22)
}

function stop(song, immediate) {
  if (!song.track || song.track.paused) return
  clearTimeout(song.stop)
  song.fader.gain.setTargetAtTime(0, output.context.currentTime, immediate ? 0.015 : 0.06)
  if (immediate) song.track.pause()
  else song.stop = setTimeout(() => song.track.pause(), 380)
}

function playback() {
  if (!output) return
  const silent = !music || muted || paused || document.hidden
  const active = silent ? null : lobby ? dusk : freeride ? (ride ??= nextRide()) : null
  for (const song of [dusk, ...rides]) {
    if (song === active) play(song)
    else stop(song, silent)
  }
}

export function menuMix(open) {
  dusk.level = open ? 0.21 : 0.12
  if (lobby && dusk.track && !dusk.track.paused && !paused && !muted && music && !document.hidden)
    dusk.fader.gain.setTargetAtTime(dusk.level, output.context.currentTime, 0.22)
}

export function setLobby(value, newRun = false) {
  if (newRun) ride = null
  if (lobby === value) return
  lobby = value
  newEntry = lobby
  playback()
}
export function pauseMusic(value) {
  paused = value
  playback()
}
export function muteScore() {
  muted = true
  playback()
}

// The avalanche has an independent envelope, including during slow motion.
export function duckScore(sides) {
  if (!freeride) return
  const next = slideMusicLevel(sides)
  if (next === target) return
  target = next
  if (!duck) return
  const gain = duck.gain
  gain.setTargetAtTime(next, output.context.currentTime, next < gain.value ? 0.14 : 0.7)
}

export function toggleMusic() {
  music = !music
  storage.setItem('music', music ? 'on' : 'off')
  playback()
}

document.addEventListener('visibilitychange', playback)
