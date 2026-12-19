import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { height } from '../src/pond/physics.js'
import {
  POND_CHASE_FOV_BOOST,
  POND_CHASE_LIFT,
  POND_CHASE_PITCH_DEG,
  POND_CHASE_RANGE,
  POND_COMPACT_CHASE_PITCH_DEG,
  POND_LOBBY_PITCH_DEG,
  framePondCamera,
  pondChaseFilmY,
  pondChasePitchDeg,
} from '../src/pond/camera.js'

// Clear-day pond sun in view.js. Evening uses a different disc and is unchanged.
const WINTER_SUN = new Vector3(0.05, 0.18, -0.982).normalize()
const PHOTO = { azimuth: 0, elevation: 0.16, zoom: 1 }

function chaseShot({
  s,
  v = 16,
  width = 1440,
  heightPx = 900,
  mode = 'play',
  photo = null,
  success = false,
}) {
  const camera = new PerspectiveCamera(47, width / heightPx, 0.07, 5700)
  const target = new Vector3()
  const run = {
    x: 0,
    s,
    tick: 400,
    v,
    yaw: 0,
    roll: 0,
    crashAt: 0,
    entryAt: s >= 54 ? 360 : 0,
    success,
  }
  framePondCamera(camera, target, run, mode, false, width, heightPx, photo)
  const ground = height(s)
  // Directional sun: a point far along the camera-to-sun ray, not a short
  // offset from the skier. The old 80-unit proxy stayed on film after the disc left.
  const sun = camera.position.clone().addScaledVector(WINTER_SUN, 3000)
  return {
    camera,
    feet: pondChaseFilmY(camera, 0, ground, -s, heightPx),
    chest: pondChaseFilmY(camera, 0, ground + 0.76, -s, heightPx),
    head: pondChaseFilmY(camera, 0, ground + 1.45, -s, heightPx),
    sun: pondChaseFilmY(camera, sun.x, sun.y, sun.z, heightPx),
  }
}

function assertSkierOnFilm(shot, heightPx, label) {
  assert.ok(shot.head > 24 && shot.head < heightPx - 24, `${label} head ${shot.head}`)
  assert.ok(shot.chest > 24 && shot.chest < heightPx - 24, `${label} chest ${shot.chest}`)
  assert.ok(shot.feet > 24 && shot.feet < heightPx - 8, `${label} feet ${shot.feet}`)
}

function assertSunDiscOnFilm(shot, heightPx, label, minY = 20) {
  // Disc radius is about 15 px. Keep the centre inside the film with that margin.
  assert.ok(shot.sun > minY && shot.sun < heightPx - 20, `${label} sun ${shot.sun}`)
}

test('pond lobby keeps the start pitch and a full third-person skier', () => {
  assert.equal(pondChasePitchDeg(0), POND_LOBBY_PITCH_DEG)
  const shot = chaseShot({ s: 0, v: 0, mode: 'ready' })
  assert.ok(shot.feet < 890 && shot.feet > 800)
  assert.ok(shot.head > 500 && shot.head < 650)
  assertSunDiscOnFilm(shot, 900, 'lobby')
  assert.ok(shot.sun > 150 && shot.sun < 280)
})

test('wide vannsklie chase keeps the skier and the directional winter sun on the ramp', () => {
  assert.equal(pondChasePitchDeg(24), POND_CHASE_PITCH_DEG)
  assert.equal(POND_CHASE_FOV_BOOST, 9)
  assert.equal(POND_CHASE_RANGE, 5.9)
  assert.equal(POND_CHASE_LIFT, 1.7)
  // 16° plus a 12° field kept skier and sun on film, but the body shrank to
  // about 131 px and sat on the HUD. Wide play now sits closer and lower.
  for (const s of [11, 18, 24, 30, 36, 42]) {
    const shot = chaseShot({ s, v: 16.4 })
    assertSkierOnFilm(shot, 900, `wide s=${s}`)
    const skierH = shot.feet - shot.head
    assert.ok(skierH > 150, `wide s=${s} skier height ${skierH}`)
    assert.ok(shot.feet < 850, `wide s=${s} feet ${shot.feet}`)
    // The readable disc sits below the practice banner, around y=164.
    assertSunDiscOnFilm(shot, 900, `wide s=${s}`, 150)
  }
  const water = chaseShot({ s: 64, v: 16.4 })
  assertSkierOnFilm(water, 900, 'wide water')
  assert.ok(water.feet - water.head > 180, `wide water skier height ${water.feet - water.head}`)
  assertSunDiscOnFilm(water, 900, 'wide water')
})

test('compact vannsklie chase still frames the skier and the winter sun', () => {
  assert.equal(pondChasePitchDeg(24, 1), POND_COMPACT_CHASE_PITCH_DEG)
  for (const s of [24, 42, 64]) {
    const shot = chaseShot({ s, v: 16.4, width: 390, heightPx: 844 })
    assertSkierOnFilm(shot, 844, `compact s=${s}`)
    assertSunDiscOnFilm(shot, 844, `compact s=${s}`)
  }
})

test('photo mode skips chase pitch and the chase field boost', () => {
  const chase = chaseShot({ s: 24, v: 16.4 })
  const photo = chaseShot({ s: 24, v: 16.4, photo: PHOTO })
  assert.equal(photo.camera.fov, 46)
  assert.ok(chase.camera.fov > 50, `chase fov ${chase.camera.fov}`)
  assert.ok(Math.abs(photo.chest - chase.chest) > 40, `photo chest ${photo.chest} chase ${chase.chest}`)
  assert.ok(photo.chest > 400 && photo.chest < 560, `photo chest ${photo.chest}`)
})

test('wide vannsklie replay and result keep the skier and the directional winter sun on the ramp', () => {
  // Cinematic replay skipped the field boost and put the s=24 sun at Y -206.7.
  // Result also skipped the boost; the reverse finish shot looked away from the sun.
  for (const mode of ['replay', 'result']) {
    for (const s of [11, 18, 24, 30, 36, 42]) {
      const shot = chaseShot({ s, v: 16.4, mode, success: mode === 'result' })
      assertSkierOnFilm(shot, 900, `${mode} s=${s}`)
      assertSunDiscOnFilm(shot, 900, `${mode} s=${s}`)
      const forward = new Vector3()
      shot.camera.getWorldDirection(forward)
      assert.ok(forward.dot(WINTER_SUN) > 0.5, `${mode} s=${s} sun behind camera`)
    }
  }
})
