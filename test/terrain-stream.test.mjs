import { startFree, stepFree } from '../src/freeride.js'
import { highlights } from '../src/cuts.js'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as T from 'three/webgpu'
import { createDescent } from '../src/wild.js'
import { extraColumns } from '../src/strip.js'
import { pisteWindow, terrainStream } from '../src/terrain-stream.js'
import { tracks } from '../src/tracks.js'

for (const mobile of [false, true]) {
  test(
    'Frikjøring streams turns and reversals without replacing tracked strips (' +
      (mobile ? 'mobile' : 'desktop') +
      ')',
    () => {
      const nx = extraColumns + (mobile ? 90 : 138)
      const ny = mobile ? 75 : 105
      const mountain = createDescent(123456)
      const parts = []
      const scene = new T.Scene()
      let samples = 0
      const stream = terrainStream(
        scene,
        parts,
        new T.MeshBasicMaterial(),
        {
          ...mountain,
          height(x, s) {
            samples++
            return mountain.height(x, s)
          },
        },
        nx,
        ny,
      )
      const imprint = tracks(parts, nx, ny, mountain)
      const frames = []
      function advance(x, s) {
        samples = 0
        stream(x, s)
        // Eight new rows and at most eight lateral shifts (including seam).
        // Even entirely new positions only need three height samples each.
        assert.ok(samples < 38 * (nx + 1), 'stream touched ' + samples + ' vertices')
        const r = { tick: frames.length + 1, x, s, air: 0, sink: 0.01, pitch: 0, yaw: 0, v: 13, shock: 0 }
        frames.push(r)
        imprint(r, frames, 0)
      }
      function verify() {
        parts.forEach(({ geometry: g }, i) => {
          const p = g.attributes.position
          const prev = parts[i - 1]?.geometry
          if (prev) {
            for (const attr of ['position', 'color', 'normal'])
              assert.deepEqual(
                g.attributes[attr].array.slice(0, (nx + 1) * 3),
                prev.attributes[attr].array.slice(-(nx + 1) * 3),
              )
          }
          for (let j = 0; j <= ny; j++) {
            const row = j * (nx + 1)
            for (let k = row; k < row + nx; k++) assert.ok(p.getX(k + 1) > p.getX(k))
            if (g.userData.trackRows?.has(j)) continue
            const s = (i - 1 + j / ny) * 42
            for (let k = row; k <= row + nx; k += 7)
              assert.ok(Math.abs(p.getY(k) - mountain.height(p.getX(k), s)) < 0.0001)
          }
        })
      }
      stream(0, 78)
      for (let i = 0; i < 60; i++) advance(-i * 0.41, 78 + i * 0.15)
      const current = parts[3].geometry
      // The granular simulation still settles vertically after the turn.
      const trackX = () =>
        current.attributes.position.array.slice(0, 3 * (nx + 1)).filter((_, k) => k % 3 === 0)
      const imprintRow = trackX()
      assert.ok(current.userData.trackRows.has(0))
      // Oscillate across the old lateral threshold, then reverse to the opposite bank.
      for (let i = 0; i < 120; i++) {
        const x = i < 24 ? -21 + 3 * Math.cos(i / 6) : -24 + (i - 24) * 0.55
        advance(x, 87 + 0.19 * i)
      }
      assert.equal(parts[3].geometry, current)
      assert.deepEqual(trackX(), imprintRow)
      assert.equal(scene.children.length, 8)
      verify()
      const { x, s } = frames.at(-1)
      const versions = () => parts.map((m) => m.geometry.attributes.position.version)
      const paused = versions()
      stream(x, s)
      assert.deepEqual(versions(), paused)
      stream(0, 0)
      imprint({ tick: 0 }, [], 0)
      verify()
      assert.equal(current.userData.trackRows.size, 0)
      stream(x, s)
      imprint(frames.at(-1), frames, 0)
      assert.deepEqual(trackX(), imprintRow)
      verify()
    },
  )
}

test('Frikjøring cuts from flight to a distant landing with the track under the skier', () => {
  const mountain = createDescent(123456)
  const frames = []
  const skier = startFree(0, mountain)
  while (skier.status === 'running') {
    stepFree(skier, skier.tick >= 531 ? -1 : 0, mountain)
    frames.push({ ...skier })
  }
  const cuts = highlights(frames, mountain)
  const end = cuts.at(-1)
  const landing = frames[end.from]
  assert.ok(Math.abs(landing.x - frames[cuts.at(-2).to].x) > 90)
  for (const mobile of [false, true]) {
    const nx = extraColumns + (mobile ? 90 : 138)
    const ny = mobile ? 75 : 105
    const parts = []
    const stream = terrainStream(new T.Scene(), parts, new T.MeshBasicMaterial(), mountain, nx, ny)
    const imprint = tracks(parts, nx, ny, mountain)
    function render(frame) {
      stream(frame.x, frame.s)
      imprint(frame, frames, 0)
    }
    for (let i = 3; i < frames.length; i += 4) render(frames[i])
    for (const cut of cuts) {
      const steps = Math.round(cut.seconds * 60)
      for (let i = 0; i <= steps; i++) {
        const f = frames[cut.from + Math.round(((cut.to - cut.from) * i) / steps)]
        render(f)
        if (f === landing) {
          const row = Math.round((f.s / 42) * ny)
          const geo = parts[1 + Math.floor(row / ny)].geometry
          assert.ok(Math.abs(geo.userData.origins[row % ny] - f.x) <= 17)
          assert.ok(geo.userData.trackRows.has(row % ny))
        }
      }
    }
  }
})

test('The piste ends between adjacent rows and follows cuts in either direction', () => {
  const scene = new T.Scene()
  const { group, reveal } = pisteWindow(scene)
  const [edge] = group.clippingPlanes
  const mountain = createDescent(523131)
  const parts = []
  const nx = extraColumns + 138
  const ny = 105
  const stream = terrainStream(group, parts, new T.MeshBasicMaterial(), mountain, nx, ny)
  const delta = 0.0000625
  for (const s of [0, 5, 5 + delta, 5.4, 21, 26 - delta, 26 + delta, 47, 68, 152, 110, 26, 5 - delta]) {
    stream(0, s)
    for (const short of [false, true, false]) {
      reveal(parts, nx, ny, s, short)
      const limit = s + (short ? 137 : 205)
      assert.equal(edge.distanceToPoint(new T.Vector3(0, 0, -limit)), 0)
      // No holes or overdraw past the one partially clipped row.
      let start = Math.max(-42, 42 * (Math.floor((s - 55) / 42) + 1))
      for (; start < limit; start += 42) {
        const mesh = parts[1 + start / 42]
        assert.ok(mesh?.visible)
        assert.equal(mesh.parent, group)
        const { drawRange, index } = mesh.geometry
        assert.equal(drawRange.start, 0)
        assert.equal(drawRange.count % (6 * nx), 0)
        assert.ok(drawRange.count <= index.count)
        const end = start + (drawRange.count / index.count) * 42
        assert.ok(end >= Math.min(start + 42, limit) - 1e-8)
        assert.ok(end < limit + 42 / ny + 1e-8)
      }
      assert.ok(!parts[1 + start / 42]?.visible)
    }
  }
})
