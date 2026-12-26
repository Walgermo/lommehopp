import * as T from 'three/webgpu'
import { column, extraColumns, stitch } from './strip.js'

// The old visibility test submitted a whole strip when its first row
// reached 184. Keep the same mean distance (184 + half a strip) and
// intersect the final row with the moving plane between grid samples.
const reach = 205
export function pisteWindow(scene) {
  const group = new T.ClippingGroup()
  const edge = new T.Plane(new T.Vector3(0, 0, 1))
  group.clippingPlanes.push(edge)
  scene.add(group)
  function reveal(parts, nx, ny, s, short) {
    edge.constant = s + (short ? 116 + 21 : reach)
    for (let i = 0; i < parts.length; i++) {
      const mesh = parts[i]
      if (!mesh) continue // holes left by streamed strips
      const start = (i - 1) * 42
      mesh.visible = start < edge.constant && start > s - 55
      if (!mesh.visible) continue
      // Both grid and stitch emit 2 * nx triangles per row.
      const rows = Math.min(ny, Math.ceil(((edge.constant - start) * ny) / 42))
      mesh.geometry.setDrawRange(0, rows * nx * 6)
    }
  }
  return { group, reveal }
}

// A skier can cross strips in either direction. Keep the geometry that carries
// the tracks, and move only untouched rows ahead, on an integer grid. Each
// row retains its own origin until it is re-centred or retired.
export function terrainStream(scene, parts, mat, terrain, nx, ny) {
  const pitch = 84 / (nx - extraColumns - 16)
  const stride = nx + 1
  const ds = 42 / ny
  const columns = Array.from({ length: stride }, (_, i) => column(i, nx, false))
  const indices = new Uint16Array(nx * ny * 6)
  for (let j = 0, k = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const a = j * stride + i
      indices[k++] = a
      indices[k++] = a + 1
      indices[k++] = a + stride + 1
      indices[k++] = a
      indices[k++] = a + stride + 1
      indices[k++] = a + stride
    }

  // The wide outer cells and the dense imprint reserve are nonuniform.
  // For the two regular spans, reuse every sample still in the window.
  const regular = new Map()
  for (let i = 8; i <= nx - 8; i++) {
    const cell = Math.round(columns[i] / pitch)
    if (Math.abs(columns[i] - cell * pitch) < 1e-8) regular.set(cell, i)
  }
  const cells = new Float64Array(stride).fill(NaN)
  for (const [cell, i] of regular) cells[i] = cell
  const source = new Int16Array(stride)
  let previousShift
  function fill(geo, line, j, origin, move) {
    const { position, color, normal } = geo.attributes
    const origins = geo.userData.origins
    const shift = Math.round((origin - origins[j]) / pitch)
    if (move && shift !== previousShift) {
      previousShift = shift
      for (let i = 0; i <= nx; i++) source[i] = regular.get(cells[i] + shift) ?? -1
    }
    origins[j] = origin
    const s = (line * ny + j) * ds
    const base = Math.round(origin / pitch)
    const first = j * stride
    // Traverse in copyWithin order so the next source is never overwritten.
    for (let k = 0; k <= nx; k++) {
      const i = shift < 0 ? nx - k : k
      const idx = first + i
      if (move && source[i] >= 0) {
        const src = first + source[i]
        position.copyAt(idx, position, src)
        normal.copyAt(idx, normal, src)
        color.copyAt(idx, color, src)
        continue
      }
      const x = Number.isNaN(cells[i]) ? origin + columns[i] : (base + cells[i]) * pitch
      position.setXYZ(idx, x, terrain.height(x, s), -s)
      color.setXYZ(idx, terrain.ice(x, s), terrain.powder(x, s), 0)
    }
  }

  // Compute gradients as rows arrive. A shared edge always uses the same
  // two world samples, even if only one neighbour has streamed in.
  function normals(geo, line, j, move) {
    const { position, normal } = geo.attributes
    const s = (line * ny + j) * ds
    const first = j * stride
    const border = move || !j || j === ny
    for (let i = 0; i <= nx; i++) {
      if (move && j && j !== ny && source[i] >= 0) continue
      const idx = first + i
      const x = position.getX(idx)
      const lo = i ? idx - 1 : idx
      const hi = i < nx ? idx + 1 : idx
      const hx = (position.getY(hi) - position.getY(lo)) / (position.getX(hi) - position.getX(lo))
      const hs = border
        ? (terrain.height(x, s + ds) - terrain.height(x, s - ds)) / (2 * ds)
        : (position.getY(idx + stride) - position.getY(idx - stride)) / (2 * ds)
      const d = Math.sqrt(1 + hx * hx + hs * hs)
      normal.setXYZ(idx, -hx / d, 1 / d, hs / d)
    }
  }

  function build(line, origin) {
    const geo = new T.BufferGeometry()
    geo.setIndex(new T.BufferAttribute(indices.slice(), 1))
    for (const name of ['position', 'color', 'normal'])
      geo.setAttribute(name, new T.BufferAttribute(new Float32Array(stride * (ny + 1) * 3), 3))
    geo.userData.origins = new Float64Array(ny + 1)
    return { line, origin, geo, row: 0 }
  }

  function advance(job, count) {
    const { line, origin, geo } = job
    for (; count && job.row <= ny; count--, job.row++) {
      fill(geo, line, job.row, origin, false)
      if (job.row) normals(geo, line, job.row - 1, false)
    }
    if (job.row <= ny) return false
    normals(geo, line, ny, false)
    // A lateral move may have happened while preparing this strip. Share
    // the exact border with either neighbour before it becomes visible.
    for (const side of [-1, 1]) {
      const neighbour = parts[line + 1 + side]?.geometry
      if (!neighbour) continue
      const j = side < 0 ? 0 : ny
      const adjacent = neighbour.userData.origins[ny - j]
      if (adjacent !== origin) {
        fill(geo, line, j, adjacent, false)
        normals(geo, line, j, false)
        stitch(geo, nx, j ? ny - 1 : 0)
      }
    }
    const mesh = new T.Mesh(geo, mat)
    mesh.receiveShadow = true
    parts[line + 1] = mesh
    scene.add(mesh)
    return true
  }

  function slide(geo, line, from, to, origin) {
    for (let j = from; j <= to; j++) {
      fill(geo, line, j, origin, true)
      normals(geo, line, j, true)
    }
    const { position, normal, color } = geo.attributes
    const { originals, origins } = geo.userData
    const start = from * stride * 3
    const end = (to + 1) * stride * 3
    // One upload per attribute. Keep the clean copy for replay seeks
    // consistent with the terrain outside any existing track.
    for (const [i, attr] of [position, normal, color].entries()) {
      attr.addUpdateRange(start, end - start)
      attr.needsUpdate = true
      if (originals) originals[i].set(attr.array.subarray(start, end), start)
    }
    const a = Math.max(0, from - 1) * nx * 6
    const b = Math.min(ny, to + 1) * nx * 6
    geo.index.array.set(indices.subarray(a, b), a)
    geo.index.addUpdateRange(a, b - a)
    geo.index.needsUpdate = true
    if (from && origins[from - 1] !== origin) stitch(geo, nx, from - 1)
    if (to < ny && origins[to + 1] !== origin) stitch(geo, nx, to)
    if (originals) originals[3].set(geo.index.array.subarray(a, b), a)
    geo.boundingSphere = null
  }

  let pending, lastX, lastS
  return (x, s) => {
    terrain.focus(x, s)
    const section = Math.floor((s + 21) / 42)
    const origin = Math.round(x / pitch / 16) * 16 * pitch
    const first = Math.max(-1, section - 2)
    const last = section + 5
    for (const index of Object.keys(parts)) {
      const line = Number(index) - 1
      if (line >= first && line <= last) continue
      const mesh = parts[index]
      scene.remove(mesh)
      mesh.geometry.userData.retired = true
      mesh.geometry.dispose()
      delete parts[index]
    }
    // Start staging half a strip earlier. Keep the same 26 units of
    // lead time, eight-strip pool and eight-row staging budget.
    if (pending && pending.line !== last) pending = null
    for (let line = first; line <= last; line++) {
      if (parts[line + 1]) continue
      if (line < last || 42 * line - s <= reach) {
        advance(pending?.line === line ? pending : build(line, origin), ny + 1)
        pending = null
      } else {
        pending ??= build(line, origin)
        if (advance(pending, 8)) pending = null
      }
    }
    // Hold the visible mesh still when paused or when the crash inset
    // owns the index rows around a stationary landing.
    if (x === lastX && s === lastS) return
    // A film cut can jump across a whole flank while keeping the same
    // strips loaded. Centre the landing inset (−5…+11) and the track under
    // the skis before imprinting the first frame of the new shot.
    const cut = Math.abs(lastX - x) > 17 || Math.abs(lastS - s) > 17
    const start = cut ? s - 6 : s + 2
    lastX = x
    lastS = s
    // Move the nearest rows first. Do not touch cut tracks or their
    // adjoining triangles. Both copies of each border move together.
    let budget = cut ? Math.ceil(18 / ds) + 1 : 7
    for (let line = Math.max(first, Math.floor(start / 42)); line <= last; line++) {
      const geo = parts[line + 1]?.geometry
      if (!geo) continue
      const { origins, trackRows } = geo.userData
      for (let j = Math.max(0, Math.ceil(start / ds) - line * ny); j < ny; j++) {
        if (Math.abs(x - origins[j]) <= 17) continue
        if (trackRows?.has(j - 1) || trackRows?.has(j) || trackRows?.has(j + 1)) continue
        const prev = !j && parts[line]?.geometry
        if (prev && prev.userData.trackRows?.has(ny - 1)) continue
        const from = j
        while (
          j + 1 < ny &&
          j + 1 - from < budget &&
          Math.abs(x - origins[j + 1]) > 17 &&
          !trackRows?.has(j + 2)
        )
          j++
        slide(geo, line, from, j, origin)
        if (prev) slide(prev, line - 1, ny, ny, origin)
        budget -= j + 1 - from
        if (budget <= 0) return
      }
    }
  }
}
