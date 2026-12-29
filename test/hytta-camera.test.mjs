import assert from 'node:assert/strict'
import test from 'node:test'
import { MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three/webgpu'
import { follow } from '../src/krasj/hytta/camera.js'
import { direct, direction } from '../src/krasj/hytta/direction.js'
import { fireworksShow, ignition } from '../src/krasj/hytta/fireworks-show.js'
import { freshRun, HZ, LIP, step } from '../src/krasj/hytta/physics.js'
import { BODY_HEIGHT } from '../src/krasj/hytta/scale.js'

test('Hytta tracks the toy continuously through side impacts, banks and long chains', () => {
  for (const aspect of [0.46, 16 / 9, 2.5]) {
    const camera = new PerspectiveCamera(55, aspect, 0.015, 5700)
    const focus = new Vector3()
    const projected = new Vector3()
    const previous = new Quaternion()
    for (const turn of [-54, -18, -16, -6, 0, 8, 32, 48]) {
      for (const pitch of [0, 1, 2]) {
        const run = freshRun()
        const shot = direction()
        while (!run.done && run.tick < 17 * HZ) {
          const remain = ((LIP - run.s) / run.v) * HZ
          const steer = remain > Math.abs(turn) ? 0 : turn < 0 ? 4 : 8
          step(run, pitch | steer)
          direct(shot, run)
          if (run.jumpAt < 0) continue
          const hit = run.events.length > 0 || run.wallAt > 0 || run.landAt > 0 || run.chimneyAt > 0
          if (!hit) assert.equal(shot.rate, 0.32)
          // The fireworks crate's barrage runs at close to real speed.
          else assert.ok(shot.rate > 0 && shot.rate <= (run.fireworksAt ? 0.85 : 0.5))
          if (run.chimneyAt) continue
          previous.copy(camera.quaternion)
          follow({ camera, reduced: false }, run, 'run', focus, shot)
          if (!hit) continue
          projected.set(run.x, run.y + BODY_HEIGHT / 2, -run.s).project(camera)
          assert.ok(Math.abs(projected.x) < 0.3 && Math.abs(projected.y) < 0.3)
          assert.ok(Math.abs(projected.z) < 1)
          assert.ok(previous.angleTo(camera.quaternion) < 0.12, 'abrupt camera cut')
        }
        assert.ok(run.done)
      }
    }
  }
})

test('Hytta reveals the spreading banquet and settles back on the toy', () => {
  for (const aspect of [9 / 16, 16 / 9]) {
    const camera = new PerspectiveCamera(55, aspect, 0.015, 5700)
    const focus = new Vector3()
    const run = freshRun()
    const shot = direction()
    const table = new Vector3()
    const distance = () => camera.position.distanceTo(focus)
    while (!run.done && run.tick < 17 * HZ) {
      step(run, 0)
      direct(shot, run)
      if (!shot.cut) continue
      follow({ camera, reduced: false }, run, 'run', focus, shot)
      if (run.tick === shot.cut + 8) assert.ok(distance() < 1, 'first impact stays close')
      if (run.tick !== shot.cut + HZ) continue
      assert.ok(run.events.length > 30)
      assert.ok(distance() > 4, 'the lens rises clear of the banquet')
      table.set(0, 0.8, -run.s + 4).project(camera)
      assert.ok(Math.max(Math.abs(table.x), Math.abs(table.y), Math.abs(table.z)) < 1)
      const wide = camera.position.clone()
      follow({ camera, reduced: true }, run, 'run', focus, shot)
      assert.ok(distance() < 1)
      follow({ camera, reduced: false }, run, 'replay', focus, shot)
      assert.ok(camera.position.equals(wide))
    }
    assert.ok(run.done && shot.age > 1 && distance() < 1)
  }
})

test('Førsteklasse keeps the skier in frame as the fireworks start', () => {
  for (const aspect of [0.46, 16 / 9, 2.5]) {
    const camera = new PerspectiveCamera(55, aspect, 0.015, 5700)
    const focus = new Vector3()
    const projected = new Vector3()
    const previous = new Quaternion()
    const run = freshRun()
    const shot = direction()
    const fireworks = { weight: 0, focus: new Vector3() }
    while (!run.done && run.tick < 10 * HZ) {
      // Release just before the lip to hit the chandelier and ignite the crate.
      step(run, run.tick < 431 ? 1 : 0)
      direct(shot, run)
      if (!run.fireworksAt) continue
      if (run.tick === run.fireworksAt) {
        const [x, y, s] = fireworksShow(ignition(run)).origin
        fireworks.focus.set(x, y + 1.1, -s)
      }
      fireworks.weight = MathUtils.smoothstep((run.tick - run.fireworksAt) / HZ, 0.25, 1.1)
      previous.copy(camera.quaternion)
      follow({ camera, keepRider: true, reduced: false, fireworks }, run, 'run', focus, shot)
      if (!fireworks.weight) continue
      projected.set(run.x, run.y + BODY_HEIGHT / 2, -run.s).project(camera)
      assert.ok(Math.abs(projected.x) < 0.85 && Math.abs(projected.y) < 0.85)
      assert.ok(Math.abs(projected.z) < 1)
      assert.ok(previous.angleTo(camera.quaternion) < 0.12, 'abrupt cut to the crate')
      if (fireworks.weight === 1) {
        projected.copy(fireworks.focus).project(camera)
        assert.ok(Math.max(Math.abs(projected.x), Math.abs(projected.y), Math.abs(projected.z)) < 1)
      }
    }
    assert.equal(fireworks.weight, 1)
  }
})
