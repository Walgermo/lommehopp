// Metres to texels. A single linear texture covers both forks. Each pane
// has its own extra irradiance footprint, clipped to the nearby receivers.
import { OBJECTS } from './layout.js'

export const DENSITY = 3,
  WIDTH = 192,
  HEIGHT = 936,
  START = 64
export const PATCH = 64
export const panes = OBJECTS.filter((o) => o.kind === 'glass')
export const xIndex = (x) => Math.round(x * DENSITY) + WIDTH / 2
export const rowIndex = (s) => Math.round((s - START) * DENSITY)
const area = WIDTH * HEIGHT
export const dataLength = area + panes.length * PATCH * PATCH

// Apply all changes in one upload even for a seek across the whole course.
// Integer addition allows exact undo and leaves overlapping beams intact.
export function composeField(baked) {
  if (baked.length !== dataLength) throw Error('Invalid village light field')
  const pixels = new Uint8Array(baked.subarray(0, area))
  const energy = new Uint16Array(pixels)
  const open = new Uint8Array(panes.length)
  function update(broken) {
    let dirty = false
    for (let i = 0; i < panes.length; i++) {
      const pane = panes[i]
      const value = Number(!!broken[pane.id])
      if (value === open[i]) continue
      const direction = value - open[i]
      open[i] = value
      dirty = true
      let patch = area + i * PATCH * PATCH
      const x0 = xIndex(pane.x) - PATCH / 2,
        y0 = rowIndex(pane.s) - PATCH / 2
      for (let y = 0; y < PATCH; y++) {
        let j = (y + y0) * WIDTH + x0
        for (let x = 0; x < PATCH; x++, j++) {
          energy[j] += direction * baked[patch++]
          pixels[j] = Math.min(255, energy[j])
        }
      }
    }
    return dirty
  }
  return { pixels, update }
}
