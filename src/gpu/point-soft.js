import { Fn, float, length, smoothstep, pointUV } from 'three/tsl'

/**
 * Soft circular falloff for PointsNodeMaterial on the WebGL backend.
 * Uses gl_PointCoord via pointUV — not valid on the native WebGPU point list
 * path (1px points), so only multiply this into opacity when backend is webgl.
 */
export function softPointDisc() {
  return Fn(() => {
    const r = length(pointUV.sub(0.5)).mul(2)
    return float(1).sub(smoothstep(0.28, 1, r))
  })()
}
