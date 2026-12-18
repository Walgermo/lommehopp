/**
 * Classical diffuse form factor (cosine coupling with area-regularized denominator).
 * Port of shader-skills shading.glsl `diffusePatchWeight` (MIT, gokayfem).
 * @see https://github.com/gokayfem/shader-skills/blob/main/skills/shader-art-coding/glsl/shading.glsl
 */
const PI = Math.PI

export function diffusePatchWeight(px, py, pz, nx, ny, nz, cx, cy, cz, pnx, pny, pnz, area) {
  const dx = cx - px
  const dy = cy - py
  const dz = cz - pz
  const distance2 = dx * dx + dy * dy + dz * dz
  const invLen = 1 / Math.sqrt(Math.max(distance2, 1e-10))
  const dirX = dx * invLen
  const dirY = dy * invLen
  const dirZ = dz * invLen
  const coupling = Math.max(nx * dirX + ny * dirY + nz * dirZ, 0) * Math.max(-(pnx * dirX + pny * dirY + pnz * dirZ), 0)
  const a = Math.max(area, 0)
  return (coupling * a) / Math.max(PI * distance2 + a, 1e-10)
}

/** Hemisphere sky→ground fill (shader-skills `hemisphereLight`). */
export function hemisphereLight(nx, ny, nz, skyR, skyG, skyB, groundR, groundG, groundB, out = new Float32Array(3)) {
  const t = 0.5 + 0.5 * ny
  out[0] = groundR + (skyR - groundR) * t
  out[1] = groundG + (skyG - groundG) * t
  out[2] = groundB + (skyB - groundB) * t
  return out
}
