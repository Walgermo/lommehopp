import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blurLimit } from '../src/gpu/miniature.js'
import { Euler, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { HZ, GATES, createRun, height, step } from '../src/pond/physics.js'
import {
  POND_CHASE_FOV_BOOST,
  POND_CHASE_PITCH_DEG,
  POND_CHASE_RANGE,
  POND_COMPACT_CHASE_PITCH_DEG,
  POND_LOBBY_PITCH_DEG,
  framePondCamera,
  pondAperture,
  pondChaseFilmY,
  pondChasePitchDeg,
} from '../src/pond/camera.js'

// hopper.glb: helmet top and the ski tail that sits nearest the chase lens.
const HELMET = new Vector3(0, 1.493, -0.856)
const SKI_TAIL = new Vector3(0, 0.004, 1.06)
const poseEuler = new Euler()
const poseQuat = new Quaternion()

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

function runTo(goal) {
  const run = createRun()
  while (!run.done && run.s < goal && run.tick < 40 * HZ) step(run, run.phase === 'snow' ? 1 : 0)
  return run
}

function posedFilmY(camera, run, local, heightPx) {
  poseEuler.set(run.pitch, -run.yaw, -run.roll, 'YXZ')
  poseQuat.setFromEuler(poseEuler)
  const world = local.clone().applyQuaternion(poseQuat).add(new Vector3(run.x, run.y, -run.s))
  return pondChaseFilmY(camera, world.x, world.y, world.z, heightPx)
}

function posedShot(run, mode = 'play', width = 1440, heightPx = 900) {
  const camera = new PerspectiveCamera(47, width / heightPx, 0.07, 5700)
  const target = new Vector3()
  framePondCamera(camera, target, run, mode, false, width, heightPx, null)
  const sun = camera.position.clone().addScaledVector(WINTER_SUN, 3000)
  return {
    camera,
    helmet: posedFilmY(camera, run, HELMET, heightPx),
    ski: posedFilmY(camera, run, SKI_TAIL, heightPx),
    sun: pondChaseFilmY(camera, sun.x, sun.y, sun.z, heightPx),
  }
}

function assertWholeSkier(shot, heightPx, label) {
  assert.ok(shot.helmet > 36 && shot.helmet < heightPx - 36, `${label} helmet ${shot.helmet}`)
  assert.ok(shot.ski > 36 && shot.ski < heightPx - 36, `${label} ski ${shot.ski}`)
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
  assert.equal(POND_CHASE_FOV_BOOST, 20)
  assert.equal(POND_CHASE_RANGE, 16)
  // The 16° / 12° chase left the ski tail below a 1440×900 water and shore
  // film. Wide play sits farther back and opens the field so helmet and ski
  // stay on film with margin, and the winter sun stays with them.
  for (const s of [11, 18, 24, 30, 36, 42, 64, 140, 168]) {
    const run = runTo(s)
    const shot = posedShot(run)
    assertWholeSkier(shot, 900, `wide s=${run.s.toFixed(1)}`)
    if (run.s < 48) assertSunDiscOnFilm(shot, 900, `wide s=${run.s.toFixed(1)}`, 150)
    else assertSunDiscOnFilm(shot, 900, `wide s=${run.s.toFixed(1)}`)
  }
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
    for (const s of [11, 18, 24, 30, 36, 42, 64]) {
      const run = runTo(s)
      if (mode === 'result') run.success = true
      const shot = posedShot(run, mode)
      assertWholeSkier(shot, 900, `${mode} s=${run.s.toFixed(1)}`)
      assertSunDiscOnFilm(shot, 900, `${mode} s=${run.s.toFixed(1)}`)
      const forward = new Vector3()
      shot.camera.getWorldDirection(forward)
      assert.ok(forward.dot(WINTER_SUN) > 0.5, `${mode} s=${run.s.toFixed(1)} sun behind camera`)
    }
  }
})

test('wide water chase leaves room to see the wake before the balance bar', () => {
  for (const [width, heightPx] of [[1280, 720], [1440, 900]]) {
    for (const s of [81, 120, 168]) {
      const run = runTo(s)
      const shot = posedShot(run, 'play', width, heightPx)
      assert.ok(shot.ski - shot.helmet > heightPx * 0.13, 'skier is too small to read the lean')
      assert.ok(shot.ski < heightPx * 0.84, 'balance bar covers the ski tail')
      assertSunDiscOnFilm(shot, heightPx, 'skim')
      const replay = posedShot(run, 'replay', width, heightPx)
      assert.equal(replay.helmet, shot.helmet)
      assert.equal(replay.ski, shot.ski)
    }
  }
})

test('the camera follows straight behind across the pond without disguising a first-gate miss', () => {
  const run = runTo(81)
  for (const x of [-3, 0, 3]) {
    for (const mode of ['play', 'replay']) {
      const { camera } = posedShot({ ...run, x }, mode, 1280, 720)
      assert.equal(camera.position.x, x)
      assert.ok(camera.position.z > -run.s)
    }
  }

  const approach = runTo(58)
  const shot = posedShot(approach, 'play', 1280, 720)
  const gate = GATES[0]
  const right = new Vector3(gate.x + gate.half, 0.5, -gate.s).project(shot.camera)
  assert.ok(right.x < 0, 'straight misses should keep the first pair to the left')
})

test('pond chase focus follows axial distance and final FOV, preserving composed shots', () => {
  const camera = new PerspectiveCamera(360 * Math.atan(12 / 30) / Math.PI, 16 / 9, 0.07, 5700)
  camera.position.set(2, 1, 10)
  camera.updateMatrixWorld()
  // A 30 mm lens at f/4 on a 24 mm gate, 630 mm in front of the lens.
  // The off-axis bib lies on the same focal plane as the centre ray.
  const bib = new Vector3(4, 3, 10 - 630 / 80)
  const radius = () => blurLimit(pondAperture(camera, bib, 'play'), 1920, 1080)
  assert.ok(Math.abs(radius() - 0.375 * 1080 / 48) < 1e-9)
  camera.position.z += 600 / 80
  camera.updateMatrixWorld()
  assert.ok(Math.abs(radius() - 0.375 * 1080 / 96) < 1e-9)
  camera.fov = 60
  assert.ok(radius() < 0.375 * 1080 / 96)
  for (const mode of ['ready', 'result', 'replay']) assert.equal(pondAperture(camera, bib, mode), 0.017)
  assert.equal(pondAperture(camera, bib, 'play', PHOTO), 0.024)
  assert.equal(pondAperture(camera, bib, 'play', null, 'dive'), 0.017)
})
