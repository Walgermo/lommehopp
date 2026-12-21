import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { frameBudget, SCALE_FLOOR } from '../src/gpu/frame-budget.js'
import { compactViewport } from '../src/gpu/view-policy.js'

const visible = { hidden: false }

// Feed `seconds` of frames at `hz`, returning how many times scale changed.
function run(budget, hz, seconds, options = visible) {
  let changes = 0
  for (let t = 0; t < seconds; t += 1 / hz) if (budget.sample(1 / hz, options)) changes++
  return changes
}

test('Oppløsningen holdes ved 60 bilder i sekundet.', () => {
  const budget = frameBudget({ settle: 0 })
  assert.equal(run(budget, 60, 30), 0)
  assert.equal(budget.scale, 1)
})

test('Treg bildefrekvens senker oppløsningen trinnvis ned til nivåets gulv.', () => {
  for (const tier of [0, 1, 2]) {
    const budget = frameBudget({ settle: 0, tier })
    run(budget, 40, 2.5)
    assert.ok(Math.abs(budget.scale - 0.9) < 1e-9, 'første steg er 10 %')
    run(budget, 40, 120)
    assert.ok(Math.abs(budget.scale - SCALE_FLOOR[tier]) < 1e-9, `gulv ${tier}`)
  }
})

test('Enkeltstående hakk endrer ikke oppløsningen.', () => {
  const budget = frameBudget({ settle: 0 })
  for (let i = 0; i < 2000; i++) budget.sample(i % 100 === 0 ? 0.2 : 1 / 60, visible)
  assert.equal(budget.scale, 1)
})

test('Oppløsningen kommer tilbake i små steg når bildefrekvensen tar seg opp.', () => {
  const budget = frameBudget({ settle: 0, tier: 1 })
  run(budget, 40, 60)
  const low = budget.scale
  run(budget, 60, 6)
  assert.ok(budget.scale > low && budget.scale <= low + 0.05 + 1e-9)
  run(budget, 60, 120)
  assert.equal(budget.scale, 1)
})

test('Mellom 49 og 58 Hz står oppløsningen stille (hysterese).', () => {
  const budget = frameBudget({ settle: 0, tier: 1 })
  run(budget, 40, 3)
  const scale = budget.scale
  assert.equal(run(budget, 54, 60), 0)
  assert.equal(budget.scale, scale)
})

test('Mobil reagerer raskere og tar større steg under 35 Hz.', () => {
  const budget = frameBudget({ settle: 0, mobile: true })
  run(budget, 30, 1.4)
  assert.ok(Math.abs(budget.scale - 0.82) < 1e-9)
})

test('Låst oppløsning (film, reprise, foto) går straks tilbake til full oppløsning.', () => {
  const budget = frameBudget({ settle: 0 })
  run(budget, 40, 10)
  assert.ok(budget.scale < 1)
  assert.equal(budget.sample(1 / 40, { hidden: false, locked: true }), true)
  assert.equal(budget.scale, 1)
  assert.equal(run(budget, 20, 30, { hidden: false, locked: true }), 0)
  assert.equal(budget.scale, 1)
})

test('Skjult fane og lange pauser måles ikke som trege bilder.', () => {
  const hidden = frameBudget({ settle: 0 })
  assert.equal(run(hidden, 10, 30, { hidden: true }), 0)
  assert.equal(hidden.scale, 1)
  const paused = frameBudget({ settle: 0, maxGap: 0.25 })
  for (let i = 0; i < 40; i++) paused.sample(2, visible)
  assert.equal(paused.scale, 1)
})

test('Nytt nivå starter på full oppløsning og venter før første måling.', () => {
  const budget = frameBudget({ settle: 0, tier: 2 })
  run(budget, 40, 10)
  budget.reset(0)
  assert.equal(budget.scale, 1)
  assert.equal(budget.tier, 0)
  run(budget, 40, 1.1)
  assert.equal(budget.scale, 1)
})

test('En ny visning venter mens de første rørledningene kompileres.', () => {
  const budget = frameBudget()
  // Loading hitches right after start: 6 frames of 200 ms, then 60 Hz.
  run(budget, 5, 1.2)
  run(budget, 60, 10)
  assert.equal(budget.scale, 1)
  const eager = frameBudget({ settle: 0 })
  run(eager, 5, 1.2)
  run(eager, 60, 1.3)
  assert.ok(eager.scale < 1, 'without settle the same hitches cost resolution')
})

test('Strupede menyer (idle) senker aldri oppløsningen.', () => {
  const budget = frameBudget({ settle: 0, maxGap: 0.25 })
  // A lobby preview at 25 Hz for half a minute on a fast machine.
  run(budget, 25, 30, { hidden: false, idle: true })
  assert.equal(budget.scale, 1)
  // The same cadence without the idle flag would have cost resolution.
  run(budget, 25, 30, visible)
  assert.ok(budget.scale < 1)
})

test('Faseskifte beholder skalaen, men venter før neste måling.', () => {
  const budget = frameBudget({ settle: 0 })
  budget.phase('ready')
  run(budget, 40, 3)
  const scale = budget.scale
  assert.ok(scale < 1)
  budget.phase('run')
  assert.equal(budget.scale, scale, 'a slow device keeps its lower scale into the run')
  // Compile hitches right after the switch: 6 frames of 200 ms, then 60 Hz.
  run(budget, 5, 1.2)
  run(budget, 60, 1.3)
  assert.equal(budget.scale, scale)
  budget.phase('run')
  run(budget, 60, 3.5)
  assert.ok(budget.scale > scale, 'recovers at 60 Hz')
})

test('tick() måler intervallet selv og teller flere tegninger i samme bilde én gang.', () => {
  const budget = frameBudget({ settle: 0 })
  let now = 0
  for (let i = 0; i < 400; i++) {
    budget.tick(now, visible)
    budget.tick(now, visible) // second half of a split frame
    now += 1000 / 40
  }
  assert.ok(budget.scale < 1)
})

test('compactViewport skalerer pikselforholdet etter bildebudsjettet.', () => {
  const calls = []
  const renderer = { backend: {}, setDrawingBufferSize: (w, h, ratio) => calls.push(ratio) }
  const camera = {}
  const frame = { scale: 1 }
  const viewport = compactViewport(renderer, camera, { tier: 1, mobile: false, frame })
  viewport.update(1280, 720, 2)
  viewport.update(1280, 720, 2)
  assert.equal(calls.length, 1)
  frame.scale = 0.8
  viewport.update(1280, 720, 2)
  assert.equal(calls.length, 2)
  assert.ok(Math.abs(calls[1] - calls[0] * 0.8) < 1e-9)
})

test('Alle spillvisninger bruker den delte logikken, ikke egne kopier.', () => {
  const source = (path) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
  // The main scene and the shared render host (src/core/render-host.js) own the budget.
  for (const path of ['scene.js', 'core/render-host.js']) {
    const text = source(path)
    assert.match(text, /frameBudget\(/, path)
    assert.doesNotMatch(text, /hz < 49/, path)
  }
  // A phase change waits for its pipelines; ?opplosning=native pins full resolution on ultra.
  const host = source('core/render-host.js')
  assert.match(host, /budget\.phase\(phase\)/)
  assert.match(host, /const native = nativeRequested && !mobile && tier === 2/)
  assert.match(host, /locked: \(native && nativeLock\) \|\| locked, idle/)
  for (const path of ['rush/view.js', 'pond/view.js', 'park/view.js', 'krasj/view.js']) {
    const text = source(path)
    // Every mode view goes through the host, never a copy of the budget.
    assert.match(text, /createRenderHost\(/, path)
    assert.doesNotMatch(text, /frameBudget\(|hz < 49/, path)
    // Throttled menus and ready screens never count as slow frames.
    assert.match(text, /host\.frame\([^)]*\bidle\b/s, path)
  }
  // Film links, photos and replays render at full resolution.
  assert.match(source('krasj/view.js'), /locked: !!shot \|\| !!photo \|\| phase === 'replay'/)
  // Split screen measures once per frame, before either half sets its viewport.
  const rush = source('rush/view.js')
  const split = rush.slice(rush.indexOf('function drawSplit'))
  assert.ok(split.indexOf('adapt(state.phase, null)') < split.indexOf('renderer.setViewport('))
  assert.match(rush, /if \(!split\) adapt\(mode, clip\)/)
})
