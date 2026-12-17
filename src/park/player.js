import { language, trickLabel, t as tr } from '../i18n.js'
import { cameras, replay } from './replay.js'

const $ = (id) => document.getElementById(id)
const choices = Object.keys(cameras)
const num = new Intl.NumberFormat(language).format
const clock = (seconds) => '0:' + String(Math.floor(seconds)).padStart(2, '0')

export function player(audio, reduced, exit) {
  const timeline = $('timeline')
  const pause = $('replayPause')
  const camera = $('replayCamera')
  const speed = $('speed')
  let movie, draw, at, last, choice, rate, paused, shot, dragging

  function render(cut = false) {
    shot = movie.seek(at, choice, reduced.matches)
    shot.cut ||= cut
    shot.speed *= rate
    const { jump, feature } = shot
    const info = $('filmTitle').querySelector('span')
    const label = cameras[shot.camera] + (shot.speed < 1 ? ' · ' + num(shot.speed) + '×' : '')
    if (info.textContent !== label) info.textContent = label
    const title = tr('Hopp ') + (jump.i + 1) + (feature && jump.result.points ? tr(' · Beste hopp') : '')
    if ($('jumpNumber').textContent !== title) {
      $('jumpNumber').textContent = title
      $('jumpTitle').textContent =
        trickLabel(jump.result.label) + ' · ' + (jump.result.crash ? tr('Fall') : num(jump.result.points) + ' p')
    }
    const position = clock(at) + ' / ' + clock(movie.duration)
    if ($('clock').textContent !== position) {
      $('clock').textContent = position
      timeline.setAttribute('aria-valuetext', position)
    }
    timeline.value = at
    if (!paused) audio.update(movie.frame, 'replay', shot)
    draw(movie.frame, at, 'replay', null, shot.camera)
  }

  function setPaused(value) {
    paused = value
    pause.querySelector('use').setAttribute('href', paused ? '#play' : '#bars')
    pause.title = pause.ariaLabel = paused ? tr('Fortsett reprise') : tr('Sett reprise på pause')
    if (paused) audio.update(movie.frame, 'pause')
    else {
      audio.unlock()
      last = performance.now()
      render(true)
    }
  }

  function selectCamera(index) {
    choice = choices[index]
    const label = cameras[choice]
    camera.querySelector('span').textContent = label
    camera.title = camera.ariaLabel = tr('Bytt kamera (C) · ') + label
  }

  function setRate(value) {
    rate = value
    speed.textContent = num(rate) + '×'
    speed.setAttribute('aria-pressed', String(rate < 1))
  }

  $('exitReplay').onclick = exit
  pause.onclick = () => setPaused(!paused)
  speed.onclick = () => {
    setRate(rate === 1 ? 0.5 : 1)
    render()
  }
  camera.onclick = () => {
    selectCamera((choices.indexOf(choice) + 1) % choices.length)
    render()
  }
  timeline.onpointerdown = (e) => {
    if (paused || e.button !== 0) return
    dragging = true
    timeline.setPointerCapture(e.pointerId)
    setPaused(true)
  }
  timeline.onlostpointercapture = () => {
    if (dragging && !$('film').hidden) setPaused(false)
    dragging = false
  }
  timeline.oninput = () => {
    at = timeline.valueAsNumber
    last = performance.now()
    render(true)
  }

  return {
    start(run, inputs, highlights, view) {
      movie = replay(run, inputs, highlights)
      draw = view
      at = 0
      dragging = false
      $('jumpNumber').textContent = ''
      timeline.max = movie.duration
      $('filmTitle').querySelector('b').textContent = highlights ? tr('Høydepunkter') : tr('Reprise')
      selectCamera(0)
      setRate(1)
      setPaused(false)
      pause.focus({ preventScroll: true })
    },
    advance(now) {
      if (paused) return
      at += Math.max(0, Math.min(0.25, (now - last) / 1000)) * rate
      last = now
      if (at >= movie.duration) return exit()
      render()
    },
    redraw() {
      draw(movie.frame, at, 'replay', null, shot.camera)
    },
    pause() {
      dragging = false
      setPaused(true)
    },
    key(e) {
      const button =
        e.code === 'Escape'
          ? $('exitReplay')
          : e.code === 'KeyC'
            ? camera
            : e.code === 'Space' && (!e.target.closest('button') || e.target === pause)
              ? pause
              : null
      if (!button) return
      e.preventDefault()
      if (!e.repeat) button.click()
    },
  }
}
