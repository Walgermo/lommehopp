// Replay cameras and the film: camera choice, the recorded movie, and sharing it.

import { t as tr } from '../i18n.js'
import { replayShot, cameras } from '../replay-camera.js'
import { venue } from '../jump-hills.js'
import { playFilm } from '../film.js'
import * as sound from '../audio.js'
import { session } from './session.js'
import { $ } from './dom.js'
import { jump, free, seed, mountain } from './discipline.js'
import { shell } from './loop.js'
import { game } from './context.js'

export let movieFile
export let cameraButton
export let cameraNames
export let cameraChoice = 'auto'
export function setReplayCamera(choice) {
  cameraChoice = choice
  const label = cameras[choice]
  cameraButton.querySelector('span').textContent = label
  cameraButton.ariaLabel = tr('Bytt reprisekamera, nå ') + label
  cameraButton.title = tr('Bytt kamera (C)')
}
export function currentShot() {
  if (!session.replay || session.mode !== 'run') return ''
  return replayShot(cameraChoice, session.r, session.frames, session.cuts, game.quietMotion.matches)
}
export function clearMovie() {
  movieFile = null
  if ($('saveMovie').href) URL.revokeObjectURL($('saveMovie').href)
  $('saveMovie').removeAttribute('href')
  $('movieLinks').hidden = $('movieNote').hidden = true
  $('movie').disabled = false
}
export function exitMovie() {
  session.cancelFilm?.()
  session.cancelFilm = null
  $('cinema').close()
  sound.setLobby(true)
  session.resized = true
  shell.retime()
}

export function bindReplay() {
  session.cuts = []
  cameraButton = $('replayCamera')
  cameraNames = Object.keys(cameras)
  cameraButton.onclick = () =>
    setReplayCamera(cameraNames[(cameraNames.indexOf(cameraChoice) + 1) % cameraNames.length])
  $('skipMovie').onclick = exitMovie
  $('cinema').oncancel = (e) => {
    e.preventDefault()
    exitMovie()
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && session.cancelFilm) exitMovie()
  })
  $('movie').onclick = () => {
    if (!session.cuts.length || session.cancelFilm) return
    clearMovie()
    sound.setLobby(false)
    $('cinema').showModal()
    session.cancelFilm = playFilm({
      scene: game.scene,
      frames: session.frames,
      cuts: session.cuts,
      mountain,
      canvas: $('screen'),
      caption: jump ? venue.hill.name : free ? mountain.name : 'Granskaret',
      score: $('resultTitle').textContent,
      done(blob) {
        session.cancelFilm = null
        exitMovie()
        if (!blob) {
          $('movieNote').hidden = false
          $('movieNote').textContent = tr('Du kan se filmen her, men nettleseren støtter ikke lagring.')
          return
        }
        const filename =
          'Lommehopp-' +
          (free ? seed : jump ? venue.hill.name : 'Granskaret') +
          (blob.type.includes('mp4') ? '.mp4' : '.webm')
        movieFile = new File([blob], filename, { type: blob.type })
        $('saveMovie').href = URL.createObjectURL(blob)
        $('saveMovie').download = filename
        $('movieLinks').hidden = false
        $('sendMovie').hidden = !navigator.canShare?.({ files: [movieFile] })
        $('saveMovie').focus()
      },
    })
  }
  $('sendMovie').onclick = async () => {
    try {
      await navigator.share({ files: [movieFile], title: 'Lommehopp' })
    } catch (e) {
      if (e.name !== 'AbortError') $('saveMovie').focus()
    }
  }
}
