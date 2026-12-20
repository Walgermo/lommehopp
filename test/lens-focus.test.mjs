import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { DoubleSide, FloatType, NearestFilter, NoBlending, RGBAFormat, Vector3 } from 'three/webgpu'
import { makeViewZBuffer } from '../src/gpu/view-z-target.js'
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

test('lens view-Z uses a nearest-filtered colour attachment and keeps private depth on fallback', () => {
  assert.match(lens, /makeViewZBuffer\(renderer, 'lensViewZ'\)/)
  assert.match(lens, /primeDepthAttachment\(renderer, viewZTarget\)/)
  const { target, pass } = makeViewZBuffer({}, 'lensViewZ')
  assert.equal(target.depthBuffer, true)
  assert.equal(target.depthTexture, null)
  assert.equal(target.samples, 0)
  assert.equal(target.texture.type, FloatType)
  assert.equal(target.texture.format, RGBAFormat)
  assert.equal(target.texture.minFilter, NearestFilter)
  assert.equal(target.texture.magFilter, NearestFilter)
  pass.dispose()
  target.dispose()
})

test('view-Z pack depth-tests double-sided summits without blending', () => {
  const { target, pass } = makeViewZBuffer({}, 'lensViewZ')
  const scene = {}
  let drawn = false
  pass.render(
    {
      render() {
        drawn = true
        const material = scene.overrideMaterial
        assert.equal(material.depthTest, true)
        assert.equal(material.depthWrite, true)
        assert.equal(material.blending, NoBlending)
        assert.equal(material.side, DoubleSide)
      },
    },
    scene,
    {},
  )
  assert.ok(drawn)
  pass.dispose()
  target.dispose()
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
