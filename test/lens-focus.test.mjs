import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const lens = await readFile(new URL('../src/lens.js', import.meta.url), 'utf8')
const scene = await readFile(new URL('../src/scene.js', import.meta.url), 'utf8')

test('lens view-Z pack keeps the nearest surface for crash-camera focus', () => {
  assert.match(lens, /const viewZTarget = new T\.RenderTarget\(1, 1, \{[\s\S]*?depthBuffer: true/)
  assert.match(lens, /viewZMaterial\.depthTest = true/)
  assert.match(lens, /viewZMaterial\.depthWrite = true/)
  assert.match(lens, /primeDepthAttachment\(renderer, viewZTarget\)/)
  assert.match(lens, /never a DepthTexture/)
})

test('crash camera focuses the lens on the fallen jumper and keeps that subject sharp', () => {
  assert.match(scene, /const lensSubject = tumble \? focus\.clone\(\)\.setY\(focus\.y - 0\.58\) : focus/)
  assert.match(lens, /u\.subject\.value\.set\(focus\.x \* 0\.5 \+ 0\.5, 0\.5 - focus\.y \* 0\.5\)/)
  assert.match(lens, /\.mul\(float\(1\)\.sub\(mask\)\)/)
})
