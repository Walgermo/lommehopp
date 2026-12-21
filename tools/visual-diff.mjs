// Perceptual-ish image comparison for the visual regression suite (tools/visual.mjs).
// Two measures, both on RGB in 0..255:
//  - pixel: share of pixels whose largest channel difference exceeds `pixel` (noise floor);
//  - window: the largest mean difference over any `window`×`window` block (default 8),
//    which catches a real local change (a missing tree, a moved shadow) even when it
//    covers a tiny share of the frame, while single-pixel shimmer averages out.
// A comparison fails when either measure is over its tolerance. Pure: works on
// { width, height, data } RGBA buffers as decoded by pngjs.
import { PNG } from 'pngjs'

// Tuned from three identical runs of every scene on SwiftShader (docs/testing.md): the worst
// run-to-run spread outside Hytta was 0.006% of pixels over 16 levels and a 4.9 block mean.
export const defaults = { pixel: 16, share: 0.001, window: 8, block: 12 }

/**
 * @param {{ width: number, height: number, data: Uint8Array }} a
 * @param {{ width: number, height: number, data: Uint8Array }} b
 * @param {Partial<typeof defaults>} [tolerance]
 */
export function compare(a, b, tolerance = {}) {
  const t = { ...defaults, ...tolerance }
  if (a.width !== b.width || a.height !== b.height) {
    return {
      ok: false,
      reason: `size ${a.width}×${a.height} ≠ ${b.width}×${b.height}`,
      share: 1,
      block: 255,
      max: 255,
    }
  }
  const { width, height } = a
  const delta = new Uint8Array(width * height)
  let over = 0,
    max = 0
  for (let i = 0, p = 0; p < delta.length; p++, i += 4) {
    const d = Math.max(
      Math.abs(a.data[i] - b.data[i]),
      Math.abs(a.data[i + 1] - b.data[i + 1]),
      Math.abs(a.data[i + 2] - b.data[i + 2]),
    )
    delta[p] = d
    if (d > t.pixel) over++
    if (d > max) max = d
  }
  // Mean difference per block, on a grid with half-block stride so a change on a block
  // edge is not split in two.
  const w = t.window,
    step = Math.max(1, w >> 1)
  let block = 0,
    at = [0, 0]
  for (let y = 0; y + w <= height; y += step) {
    for (let x = 0; x + w <= width; x += step) {
      let sum = 0
      for (let j = y; j < y + w; j++) for (let i = x; i < x + w; i++) sum += delta[j * width + i]
      const mean = sum / (w * w)
      if (mean > block) ((block = mean), (at = [x, y]))
    }
  }
  const share = over / delta.length
  const ok = share <= t.share && block <= t.block
  const reason = ok
    ? ''
    : [
        share > t.share && `${(share * 100).toFixed(2)}% pixels differ by >${t.pixel}`,
        block > t.block && `${w}px block at ${at} differs by ${block.toFixed(1)} on average`,
      ]
        .filter(Boolean)
        .join('; ')
  return { ok, reason, share, block, max, at, delta }
}

/** Grey copy of the expected image with differing pixels in red, scaled by difference. */
export function diffImage(expected, delta, threshold = defaults.pixel) {
  const png = new PNG({ width: expected.width, height: expected.height })
  for (let p = 0, i = 0; p < delta.length; p++, i += 4) {
    const grey =
      (expected.data[i] * 0.3 + expected.data[i + 1] * 0.59 + expected.data[i + 2] * 0.11) * 0.35 + 140
    const d = delta[p]
    const hot = d > threshold
    png.data[i] = hot ? 255 : grey
    png.data[i + 1] = hot ? Math.max(0, 200 - d * 2) : grey
    png.data[i + 2] = hot ? 0 : grey
    png.data[i + 3] = 255
  }
  return png
}
