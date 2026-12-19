import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { height } from '../src/pond/physics.js'
import {
  POND_CHASE_PITCH_DEG,
  POND_LOBBY_PITCH_DEG,
  framePondCamera,
  pondChaseFilmY,
  pondChasePitchDeg,
} from '../src/pond/camera.js'

function chaseShot({ s, v = 16, width = 1440, heightPx = 900, mode = 'play' }) {
  const camera = new PerspectiveCamera(47, width / heightPx, 0.07, 5700)
  const target = new Vector3()
  const run = { x: 0, s, tick: 400, v, yaw: 0, roll: 0, crashAt: 0, entryAt: s >= 54 ? 360 : 0 }
  framePondCamera(camera, target, run, mode, false, width, heightPx, null)
  const ground = height(s)
  return {
    camera,
    feet: pondChaseFilmY(camera, 0, ground, -s, heightPx),
    chest: pondChaseFilmY(camera, 0, ground + 0.76, -s, heightPx),
    head: pondChaseFilmY(camera, 0, ground + 1.45, -s, heightPx),
    sun: pondChaseFilmY(camera, 0.05 * 80, ground + 0.18 * 80, -s - 0.982 * 80, heightPx),
  }
}

test('pond lobby keeps the start pitch and a full third-person skier', () => {
  assert.equal(pondChasePitchDeg(0), POND_LOBBY_PITCH_DEG)
  const shot = chaseShot({ s: 0, v: 0, mode: 'ready' })
  assert.ok(shot.feet < 890 && shot.feet > 800)
  assert.ok(shot.head > 500 && shot.head < 650)
  assert.ok(shot.sun > 150 && shot.sun < 280)
})

test('wide vannsklie chase keeps the skier on film and the sun in the sky', () => {
  assert.equal(pondChasePitchDeg(42), POND_CHASE_PITCH_DEG)
  for (const s of [42, 64, 110]) {
    const shot = chaseShot({ s })
    assert.ok(shot.feet < 860, `s=${s} feet ${shot.feet}`)
    assert.ok(shot.chest < 760, `s=${s} chest ${shot.chest}`)
    assert.ok(shot.head > 560 && shot.head < 700, `s=${s} head ${shot.head}`)
    assert.ok(shot.sun > 40 && shot.sun < 420, `s=${s} sun ${shot.sun}`)
  }
})

test('compact vannsklie chase still frames the whole skier', () => {
  const shot = chaseShot({ s: 64, width: 390, heightPx: 844 })
  assert.ok(shot.feet < 680 && shot.feet > 540)
  assert.ok(shot.head > 440 && shot.head < 580)
})
