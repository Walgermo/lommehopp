import * as T from 'three/webgpu'
import { LIP, START } from './physics.js'

// Resample the fixed-step contacts by distance. Rebuilding the short visible
// wake from the run also makes seeks and rewinds independent of render FPS.
export const DENSITY = 16
export const STATIONS = (LIP - START) * DENSITY + 1

export function skiPrint() {
  const data = new Uint8Array(STATIONS * 4)
  const map = new T.DataTexture(data, STATIONS, 1)
  map.name = 'Hytta · skispor'
  map.minFilter = map.magFilter = T.LinearFilter
  map.needsUpdate = true
  let active = false

  function update({ trail, jumpAt }) {
    const first = trail[0]
    const touching = trail.length > 1 && !first.air && (jumpAt < 0 || first.tick < jumpAt)
    if (!active && !touching) return
    active = touching
    data.fill(0)
    map.needsUpdate = true
    if (!touching) return
    const start = Math.ceil((first.s - START) * DENSITY)
    let i = start
    for (let j = 1; j < trail.length; j++) {
      const a = trail[j - 1]
      const b = trail[j]
      if (b.air && b.tick !== jumpAt) break
      const slope = (b.x - a.x) / (b.s - a.s)
      for (; i < STATIONS - 1 && START + i / DENSITY <= b.s; i++) {
        const s = START + i / DENSITY
        // Linear interpolation commutes with unpacking the two position bytes.
        const x = Math.round((4 + a.x + slope * (s - a.s)) * 8192)
        data[i * 4] = x >> 8
        data[i * 4 + 1] = x & 255
        data[i * 4 + 2] = Math.round(127.5 * (1 + slope))
        data[i * 4 + 3] = Math.round(255 * Math.min(1, (s - first.s) / 0.65))
      }
      if (b.air) break
    }
    // Extend position through the fade to zero, avoiding a streak to x = -4.
    if (i === start) return
    if (start > 0) data.copyWithin(start * 4 - 4, start * 4, start * 4 + 3)
    data.copyWithin(i * 4, i * 4 - 4, i * 4 - 1)
  }
  return { map, update }
}
