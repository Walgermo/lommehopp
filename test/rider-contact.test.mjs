import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector4 } from 'three'
import { contactSnow, packFall, pondFilm, raceFilm } from '../src/rider-contact.js'
import { createRun, HZ } from '../src/pond/physics.js'
import { stepWithTrail } from '../src/pond/wake.js'
import { demoMask } from './pond-demo.mjs'

test('Vannsklie boots stay dry until entry, wash clean, then drain more slowly than the visor', () => {
  const r = createRun()
  const film = new Vector4()
  const dry = [0, 0, 0, 0]
  while (!r.entryAt) {
    assert.deepEqual(pondFilm(film, r, HZ).toArray(), dry)
    stepWithTrail(r, demoMask(r))
  }
  const shore = { ...r }
  const entry = pondFilm(film, r, HZ).toArray()
  assert.equal(film.x, 1)
  assert.ok(film.y > 0 && film.y < film.x)
  const snow = new Vector4()
  assert.ok(contactSnow(snow, r, r.tick / HZ, true, 0).x > 0)
  assert.deepEqual(contactSnow(snow, r, r.tick / HZ, false, 0).toArray(), dry)
  while (!r.done && !r.exitAt) stepWithTrail(r, demoMask(r))
  assert.ok(r.exitAt)
  const exit = pondFilm(film, r, HZ).clone()
  while (!r.done) stepWithTrail(r, demoMask(r))
  pondFilm(film, r, HZ)
  assert.ok(film.x < exit.x && film.x > 0)
  assert.ok(film.y / exit.y < film.x / exit.x)
  assert.equal(film.z, r.y)
  assert.deepEqual(pondFilm(film, shore, HZ).toArray(), entry)
  assert.deepEqual(pondFilm(film, createRun(), HZ).toArray(), dry)
})

test('Fjordrush skim, dive and rewind are independent of the last rider in the batch', () => {
  const film = new Vector4()
  const skim = { skim: 1055, s: 1056, lean: 0.2 }
  const dive = { finish: 34930 }
  const first = raceFilm(film, skim, 34).toArray()
  assert.equal(film.x, 1)
  assert.ok(film.y > 0 && film.y < 1)
  assert.deepEqual(raceFilm(film, dive, 35.1).toArray(), [1, 1, 0, 0])
  assert.deepEqual(raceFilm(film, dive, 34.9).toArray(), [0, 0, 0, 0])
  assert.deepEqual(raceFilm(film, skim, 34).toArray(), first)
})

test('fixed-step falls keep only recently touched zones', () => {
  const snow = new Vector4(0, 0, 0, 0)
  const joints = ['ankleL', 'ankleR', 'neck', 'hipL', 'hipR', 'belly', 'wristL', 'wristR', 'head']
  const by = Object.fromEntries(joints.map((key) => [key, { contact: key === 'wristR' }]))
  packFall(snow, by)
  const initial = snow.z
  assert.ok(initial > 0 && !snow.x && !snow.y && !snow.w)
  by.wristR.contact = false
  by.head.contact = true
  for (let i = 0; i < 120; i++) packFall(snow, by)
  assert.ok(snow.z > 0 && snow.z < initial / 2 && snow.w > snow.z)
  assert.deepEqual(contactSnow(new Vector4(), {}, 2, true, 0, snow), snow)
})

test('Krasj trail and park landing restore patches on a direct seek and clear on reset', () => {
  const snow = new Vector4()
  const trail = [{ tick: 30, s: 5, snow: true, tumbling: true }]
  const run = { tick: 45, s: 7, snowTrail: trail }
  const fall = contactSnow(snow, run, 0.375, false, 0).clone()
  assert.ok(snow.y > 0 && snow.z > 0)
  const park = { landings: [{ time: 2, crash: true, impact: 8 }] }
  const landing = contactSnow(snow, park, 2.1, true, 0).clone()
  assert.ok(contactSnow(snow, park, 2.8, true, 0).x < landing.x)
  assert.deepEqual(contactSnow(snow, run, 0.375, false, 0), fall)
  assert.deepEqual(contactSnow(snow, { skim: 1060 }, 3, false, 0.45).toArray(), [0, 0, 0, 0])
  assert.deepEqual(contactSnow(snow, {}, 0, true, 0.45).toArray(), [0, 0, 0, 0])
})
