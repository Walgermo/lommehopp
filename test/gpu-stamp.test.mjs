import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { attachGpuTimestamps, resolveGpuPassFrame } from '../src/gpu/pass-timing.js'

const source = (path) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')

test('Hovedspillet, Fjordrush og Vannsklie kobler GPU-tidsstempler til rendereren sin.', () => {
  // The main scene attaches its own; mode views get them from the shared render host.
  for (const path of ['scene.js', 'core/render-host.js']) {
    assert.match(source(path), /attachGpuTimestamps\(renderer\)/, path)
  }
  for (const path of ['rush/view.js', 'pond/view.js']) assert.match(source(path), /createRenderHost\(/, path)
})

test('GPU-tidsstempler er av når rendereren ikke sporer dem.', async () => {
  assert.equal(attachGpuTimestamps({ backend: { trackTimestamp: false } }), false)
  assert.equal(attachGpuTimestamps(null), false)
  assert.equal(await resolveGpuPassFrame(), null)
})

test('GPU-tidsstempler leses fra rendereren som sporer dem.', async () => {
  const renderer = { backend: { trackTimestamp: true }, resolveTimestampsAsync: async () => 4.5 }
  assert.equal(attachGpuTimestamps(renderer), true)
  assert.equal(await resolveGpuPassFrame(), 4.5)
  attachGpuTimestamps(null)
})
