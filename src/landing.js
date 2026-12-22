import { computeVertexNormals } from './gpu/fast-normals.js'
import * as T from 'three/webgpu'
import { clamp } from './physics.js'

// Replace only the rows around the fall. Matching both boundary rows
// exactly avoids cracks at tile edges or on the previously cut ski track.
export function landingMesh(scene, parts, nx, ny, terrain, mobile) {
  let inset = null,
    centreX,
    centreS
  const removed = []
  const step = 42 / ny
  function row(k) {
    const part = 1 + Math.floor(k / ny)
    return [parts[part].geometry, (k - (part - 1) * ny) * (nx + 1)]
  }
  function clear() {
    if (!inset) return
    scene.remove(inset)
    inset.geometry.dispose()
    inset = null
    for (const [index, offset, old] of removed) {
      index.array.set(old, offset)
      index.addUpdateRange(offset, old.length)
      index.needsUpdate = true
    }
    removed.length = 0
  }
  function insert(x, s) {
    const begin = Math.floor((s - 5) / step),
      end = Math.ceil((s + 11) / step)
    const count = mobile ? 120 : 202
    const geometry = new T.PlaneGeometry(1, 1, nx, count)
    geometry.index.array.reverse()
    const { position, normal } = geometry.attributes
    const color = new T.BufferAttribute(new Float32Array(position.count * 3), 3)
    geometry.setAttribute('color', color)
    // Read delta and compression from the existing narrow strip only.
    const samples = []
    for (let k = begin; k <= end; k++) {
      const [g, first] = row(k)
      const { position: p, color: c } = g.attributes
      const line = []
      for (let i = first; i <= first + nx; i++) {
        const u = p.getX(i)
        const near = (i > first && u - p.getX(i - 1) < 0.14) || (i < first + nx && p.getX(i + 1) - u < 0.14)
        if (near) line.push([u, p.getY(i) - terrain.height(u, k * step), c.getZ(i)])
      }
      samples.push(line)
      if (k === end) break
      const offset = (first / (nx + 1)) * nx * 6
      removed.push([g.index, offset, g.index.array.slice(offset, offset + nx * 6)])
      g.index.array.fill(0, offset, offset + nx * 6)
      g.index.addUpdateRange(offset, nx * 6)
      g.index.needsUpdate = true
    }
    const transfer = (line, u, weight) => {
      if (!line.length || u < line[0][0] || u > line.at(-1)[0]) return
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1],
          b = line[i]
        if (u > b[0]) continue
        const t = (u - a[0]) / (b[0] - a[0])
        elevation += weight * (a[1] + (b[1] - a[1]) * t)
        mark += weight * (a[2] + (b[2] - a[2]) * t)
        break
      }
    }
    let elevation, mark
    for (let j = 0; j <= count; j++) {
      const f = ((end - begin) * j) / count,
        y = (begin + f) * step
      const k = Math.floor(f),
        t = f - k
      const [border, offset] = row(j < count / 2 ? begin : end)
      const blend = clamp(Math.min(j, count - j) / (count * 0.115))
      for (let i = 0; i <= nx; i++) {
        const idx = j * (nx + 1) + i
        if (j === 0 || j === count) {
          position.copyAt(idx, border.attributes.position, offset + i)
          color.copyAt(idx, border.attributes.color, offset + i)
          continue
        }
        const u = (i * 2) / nx - 1,
          a = Math.abs(u)
        const local = x + 6.1 * u + Math.sign(u) * (34 * Math.pow(a, 10) + 120 * Math.pow(a, 60))
        const xx = local * blend + border.attributes.position.getX(offset + i) * (1 - blend)
        elevation = mark = 0
        transfer(samples[k], xx, 1 - t)
        transfer(samples[k + 1], xx, t)
        position.setXYZ(idx, xx, terrain.height(xx, y) + elevation, -y)
        color.setXYZ(idx, terrain.ice(xx, y), terrain.powder(xx, y), mark)
      }
    }
    // The shader adds the exact relief of the track (src/gpu/ski-track.js), so
    // the vertex normals keep the undisturbed slope.
    const groove = position.array.slice()
    for (let k = 0; k < position.count; k++) {
      position.setY(k, terrain.height(position.getX(k), -position.getZ(k)))
    }
    computeVertexNormals(geometry)
    position.array.set(groove)
    for (const j of [0, count]) {
      const [g, base] = row(j ? end : begin)
      for (let i = 0; i <= nx; i++) normal.copyAt(j * (nx + 1) + i, g.attributes.normal, base + i)
    }
    inset = new T.Mesh(geometry, parts[1 + Math.floor(begin / ny)].material)
    inset.receiveShadow = true
    scene.add(inset)
    centreX = x
    centreS = s
  }
  return (r, crash) => {
    if (!crash) clear()
    else if (!inset || Math.abs(r.x - centreX) > 3.5 || r.s - centreS > 8 || r.s - centreS < -2) {
      clear()
      insert(r.x, r.s)
    }
  }
}
