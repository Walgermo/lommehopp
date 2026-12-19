import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Vector3 } from 'three'
import { CHEST_OFFSET, crashLensFocus } from '../src/crash-focus.js'

const lens = await readFile(new URL('../src/lens.js', import.meta.url), 'utf8')
const scene = await readFile(new URL('../src/scene.js', import.meta.url), 'utf8')

function focalPlaneY(subject) {
  return subject.y + CHEST_OFFSET
}

function resultFocus(belly) {
  const focus = belly.clone()
  focus.y -= CHEST_OFFSET
  return focus
}

test('lens view-Z pack keeps the nearest surface for crash-camera focus', () => {
  assert.match(lens, /const viewZTarget = new T\.RenderTarget\(1, 1, \{[\s\S]*?depthBuffer: true/)
  assert.match(lens, /viewZMaterial\.depthTest = true/)
  assert.match(lens, /viewZMaterial\.depthWrite = true/)
  assert.match(lens, /primeDepthAttachment\(renderer, viewZTarget\)/)
  assert.match(lens, /never a DepthTexture/)
})

test('lens view-Z pack is DoubleSide so summit ridges keep a skyline', () => {
  // Summit atmosphere is DoubleSide. A FrontSide override writes no viewZ on the
  // back faces the chase camera sees, and the sky composite then hides the ridge.
  assert.match(lens, /viewZMaterial\.side = T\.DoubleSide/)
})

test('crash camera focuses the lens on the fallen jumper and keeps that subject sharp', () => {
  assert.match(lens, /u\.subject\.value\.set\(focus\.x \* 0\.5 \+ 0\.5, 0\.5 - focus\.y \* 0\.5\)/)
  assert.match(lens, /\.mul\(float\(1\)\.sub\(mask\)\)/)
})

test('live crash camera keeps the focal plane on the ragdoll belly', () => {
  const belly = new Vector3(0.4, 3.2, -18)
  const subject = crashLensFocus(belly, { tumbled: true, chestCancelled: false })
  assert.equal(focalPlaneY(subject), belly.y)
  assert.equal(subject.x, belly.x)
  assert.equal(subject.z, belly.z)
})

test('pause, photo, and the result orbit keep the focal plane on the ragdoll belly', () => {
  const belly = new Vector3(-1.1, 2.7, -40)
  const focus = resultFocus(belly)
  for (const view of ['pause', 'photo', 'result']) {
    const subject = crashLensFocus(focus, { tumbled: true, chestCancelled: true })
    assert.equal(focalPlaneY(subject), belly.y, view)
    assert.notEqual(focalPlaneY(focus.clone().setY(focus.y - CHEST_OFFSET)), belly.y, view)
  }
  assert.match(scene, /const result = paused \|\| mode === 'result'/)
  assert.match(scene, /focus = centre\.clone\(\)\s*focus\.y -= 0\.58\s*chestCancelled = true/)
  assert.match(scene, /crashLensFocus\(focus, \{ tumbled: !!tumble, chestCancelled \}\)/)
})

test('standing chase still focuses the chest', () => {
  const ski = new Vector3(0, 1.4, -6)
  const subject = crashLensFocus(ski, { tumbled: false, chestCancelled: false })
  assert.equal(focalPlaneY(subject), ski.y + CHEST_OFFSET)
})
