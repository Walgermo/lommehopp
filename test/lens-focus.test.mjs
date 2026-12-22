import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  HalfFloatType,
  MaterialBlending,
  Mesh,
  MeshBasicNodeMaterial,
  NearestFilter,
  NoColorSpace,
  Points,
  RGBAFormat,
  Vector3,
} from 'three/webgpu'
import { makeViewZTarget, writesViewZ } from '../src/gpu/view-z-mrt.js'
import { lensSamples } from '../src/lens.js'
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

test('lens draws colour and nearest-filtered view-Z in one MRT pass with private depth', () => {
  assert.match(lens, /makeViewZTarget\(\{ colour: 'lensScene', viewZ: 'lensViewZ', samples, type: hdr \}\)/)
  assert.match(lens, /primeDepthAttachment\(renderer, target\)/)
  assert.doesNotMatch(lens, /overrideMaterial|makeViewZBuffer|viewZPass/)
  const { target, mrt } = makeViewZTarget({ colour: 'lensScene', viewZ: 'lensViewZ' })
  assert.equal(target.depthBuffer, true)
  assert.equal(target.depthTexture, null)
  assert.equal(target.samples, 0)
  const [colour, viewZ] = target.textures
  assert.equal(colour.name, 'lensScene')
  assert.equal(viewZ.name, 'lensViewZ')
  assert.equal(viewZ.type, HalfFloatType)
  assert.equal(viewZ.format, RGBAFormat)
  assert.equal(viewZ.minFilter, NearestFilter)
  assert.equal(viewZ.magFilter, NearestFilter)
  // The sky sentinel is the clear value; unowned draws keep the distance below.
  assert.equal(mrt.getClearColor('lensViewZ').a, 0)
  assert.equal(mrt.getBlendMode('lensViewZ').blending, CustomBlending)
  assert.equal(mrt.getBlendMode('lensScene').blending, MaterialBlending)
  target.dispose()
  // Scene-linear HDR colour: half float, stored linear (no sRGB encode).
  const hdr = makeViewZTarget({ colour: 'lensScene', viewZ: 'lensViewZ', type: HalfFloatType })
  assert.equal(hdr.colour.type, HalfFloatType)
  assert.equal(hdr.colour.colorSpace, NoColorSpace)
  hdr.dispose()
})

test('no target asks for a transient multisampled depth buffer (crashes WebGPU on iPhone)', async () => {
  for (const file of ['lens.js', 'gpu/compact-lens.js', 'gpu/view-z-mrt.js'])
    assert.doesNotMatch(
      await readFile(new URL('../src/' + file, import.meta.url), 'utf8'),
      /storeMultisampledDepthBuffer\s*[=:]\s*false/,
    )
})

test('quality and ultra multisample the lens target; ytelse stays single-sampled', () => {
  assert.equal(lensSamples(0), 0)
  assert.equal(lensSamples(1), 4)
  assert.equal(lensSamples(2), 4)
  // WEBGL_multisampled_render_to_texture only covers attachment 0.
  const ext = (has) => ({ backend: { isWebGLBackend: true, extensions: { has: () => has } } })
  assert.equal(lensSamples(2, ext(true)), 0)
  assert.equal(lensSamples(2, ext(false)), 4)
  assert.equal(lensSamples(1, { backend: { isWebGPUBackend: true } }), 4)
})

test('every lens read of view-Z unpacks the MSAA-resolved mean distance', async () => {
  const { readFileSync } = await import('node:fs')
  const lens = readFileSync(new URL('../src/lens.js', import.meta.url), 'utf8')
  const reads = lens.match(/u\.viewZ\.sample\(/g).length
  const unpacked = lens.match(/unpackViewZ\(u\.viewZ\.sample\(/g).length
  // The blur needs the background at the far plane, not a hole in the distance.
  const film = (lens.match(/filmDistance\(u\.viewZ\.sample\(/g) ?? []).length
  // Coverage reads (alpha-to-coverage sky floor) take the alpha, not a distance.
  const coverage = (lens.match(/viewZCoverage\(u\.viewZ\.sample\(/g) ?? []).length
  // A read shared by the colour and the distance is unpacked on the next line.
  const shared = lens.match(/const packed = u\.viewZ\.sample\(\w+\)\.toVar\(\)\n[^\n]*(unpackViewZ|filmDistance)\(packed\b/g) ?? []
  assert.equal(unpacked + coverage + film + shared.length, reads)
  assert.ok(coverage <= 1)
  // Hytta draws its dome in the scene pass, not through withSkyDome().
  const hytta = readFileSync(new URL('../src/krasj/hytta/view.js', import.meta.url), 'utf8')
  assert.match(hytta, /skyDome\.layers\.enable\(0\)/)
})

test('only opaque depth writers own view-Z, matching the old override pass', () => {
  const mesh = new Mesh()
  assert.equal(writesViewZ(new MeshBasicNodeMaterial(), mesh, mesh.geometry), true)
  const glass = new MeshBasicNodeMaterial({ depthWrite: false, transparent: true })
  assert.equal(writesViewZ(glass, mesh, mesh.geometry), false)
  const pinned = new MeshBasicNodeMaterial()
  pinned.allowOverride = false
  assert.equal(writesViewZ(pinned, mesh, mesh.geometry), false)
  const points = new Points()
  assert.equal(writesViewZ(new MeshBasicNodeMaterial(), points, points.geometry), false)
  const quads = new BufferGeometry()
  quads.setAttribute('particleCenter', new BufferAttribute(new Float32Array(3), 3))
  assert.equal(writesViewZ(new MeshBasicNodeMaterial(), new Mesh(quads), quads), false)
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

test('the crash focus reuses the caller\'s vector instead of cloning every tumbling frame', () => {
  const belly = new Vector3(0.3, 1.2, -5)
  const out = new Vector3()
  const subject = crashLensFocus(belly, { tumbled: true, chestCancelled: false }, out)
  assert.equal(subject, out)
  assert.deepEqual(subject.toArray(), crashLensFocus(belly, { tumbled: true, chestCancelled: false }).toArray())
  assert.equal(crashLensFocus(belly, { tumbled: false, chestCancelled: false }, out), belly)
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
  assert.match(
    scene,
    /focus = (?:centre\.clone\(\)|focusAt\.copy\(centre\))\s*focus\.y -= 0\.58\s*chestCancelled = true/,
  )
  assert.match(
    scene,
    /crashLensFocus\(focus, \{ tumbled: !!tumble, chestCancelled \}\)|lensFocus\.tumbled = !!tumble\s*lensFocus\.chestCancelled = chestCancelled\s*const lensSubject = crashLensFocus\(focus, lensFocus(?:, \w+)?\)/,
  )
})

test('standing chase still focuses the chest', () => {
  const ski = new Vector3(0, 1.4, -6)
  const subject = crashLensFocus(ski, { tumbled: false, chestCancelled: false })
  assert.equal(focalPlaneY(subject), ski.y + CHEST_OFFSET)
})

test('a disposed world releases its sky dome', async () => {
  const T = await import('three/webgpu')
  const { markSkyDome, forEachSkyDomeMesh, releaseSkyDomes } = await import('../src/gpu/atmosphere-pass.js')
  const scene = new T.Scene()
  const oldWorld = new T.Group()
  oldWorld.add(markSkyDome(new T.Mesh()))
  scene.add(oldWorld)
  // Fjordrush builds the next world before it is in the scene: its dome must stay.
  const nextWorld = new T.Group()
  const nextDome = markSkyDome(new T.Mesh())
  nextWorld.add(nextDome)
  scene.remove(oldWorld)
  releaseSkyDomes(oldWorld)
  scene.add(nextWorld)
  scene.add(oldWorld) // only to prove the old entry is gone, not merely skipped
  const seen = []
  forEachSkyDomeMesh(scene, (mesh) => seen.push(mesh))
  assert.deepEqual(seen, [nextDome])
  const source = (await import('node:fs')).readFileSync(new URL('../src/rush/world.js', import.meta.url), 'utf8')
  assert.match(source, /scene\.remove\(root\)\n\s*releaseSkyDomes\(root\)/)
})
