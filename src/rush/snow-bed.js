import * as T from 'three/webgpu'
import { uniform } from 'three/tsl'
import { jointNames } from './joints.js'
const { abs, round, hypot, max, min } = Math
const radii = jointNames.map((name) =>
  /belly/.test(name)
    ? 0.25
    : /head|shoulder|hip/.test(name)
      ? 0.17
      : /tip|mount|heel/.test(name)
        ? 0.09
        : 0.115,
)

// Use the decaying contact impulse already present in replay and network
// frames. Small terrain chatter should not bury the skis between jumps.
export function powderImpact(r, course) {
  if (!(r.shock > 0.08) || r.air || r.skim || r.grind || r.fall || r.onDeck || r.support?.deck) return 0
  if (r.finish != null || r.dnf || r.s <= 0 || r.s >= course.length) return 0
  if (course.surface(r.x, r.s) !== 'powder' || abs(r.y - course.height(r.x, r.s)) > 0.47) return 0
  const force = min(1, (r.shock - 0.08) / 0.92)
  return force * (2 - force)
}

// The same support samples feed the snow surface and the airborne plume.
// The centre of a tumbling body can be airborne while its shoulder is loaded.
export function contacts(r, course) {
  const samples = []
  if (!r.fall && (r.onDeck || r.support?.deck)) return samples
  if (r.finish != null || r.dnf || r.s <= 0 || r.s > course.length + 2) return samples
  const impact = powderImpact(r, course)
  function add(id, x, s, radius, depth, volume, side) {
    if (s >= course.length || s < 0) return
    const type = course.surface(x, s)
    if (type === 'dock' || type === 'ice') return
    const y = course.height(x, s)
    if (!r.fall && abs(r.y - y) > 0.47) return // roof or raised obstacle
    const deep = type === 'powder'
    const shock = r.shock || 0
    depth ??= r.fall ? (0.034 + 0.061 * shock + 0.026 * +deep) * min(1, radius * 6) : deep ? 0.058 : 0.017
    const plunge = deep && side ? impact : 0
    volume ??= depth * 0.57
    depth += 0.15 * plunge
    if (depth <= 0) return
    samples.push({
      id,
      x,
      y,
      s,
      radius: radius + 0.07 * plunge,
      depth,
      volume: volume + 0.08 * plunge,
      plunge,
      side,
    })
  }
  if (r.fall) {
    if (r.joints) {
      for (let i = 0; i < radii.length; i++) {
        if (!(r.touch & (1 << i))) continue
        const x = r.x + r.joints[i * 3] * 0.01
        const s = r.s - r.joints[i * 3 + 2] * 0.01
        if (s < course.length && r.y + r.joints[i * 3 + 1] * 0.01 - course.height(x, s) > 0.48) continue
        add(i, x, s, radii[i])
      }
    } else if (!r.air) add(0, r.x, r.s, 0.29)
  } else if (!r.air) {
    const heading = r.yaw ?? Math.atan2(r.vx, max(2, r.v))
    for (const side of [-1, 1]) {
      const x = r.x + side * 0.126 * Math.cos(heading),
        s = r.s - side * 0.126 * Math.sin(heading)
      const depth = r.sink == null ? null : r.sink + side * 0.5 * (r.edgeDepth || 0)
      add(
        side === -1 ? -1 : -2,
        x,
        s,
        0.099 + 0.025 * abs(r.lean),
        depth,
        side < 0 ? r.throwL : r.throwR,
        side,
      )
    }
  }
  return samples
}

// Record the short spill once at physics frequency. Both split-screen beds
// consume the same segments, including on frames that skipped a bounce.
export function fruitTracks(course) {
  const marks = [], byRow = new Map(), last = new Map()
  function trace(f, x, s, load) {
    const surface = x == null ? null : course.surface(x, s)
    if (!surface || surface === 'ice' || surface === 'dock') {
      last.delete(f)
      return
    }
    const a = last.get(f)
    if (a && abs(x - a.x) + abs(s - a.s) < 0.07 && load < 0.8) return
    const impact = min(1, load / 6)
    const depth = (surface === 'powder' ? 0.042 : 0.021) + 0.027 * impact
    const b = { x, s, depth, radius: Math.sqrt(0.94 * depth), volume: depth * 0.56 }
    const row = Math.floor(s)
    if (!byRow.has(row)) byRow.set(row, [])
    byRow.get(row).push(marks.length)
    marks.push([a ?? b, b])
    last.set(f, b)
  }
  return { marks, byRow, trace }
}

// Circular strip spanning 128 ski units. Each unit is 15 texels across
// and 8 downhill. RG store cut and heave, in millimetres. Recycle rows as
// the spectator moves. Each camera owns its own 4 MiB bed.
const W = 2048,
  H = 1024,
  SX = 15,
  SS = 8
export function snowBed(course, backend) {
  const bytes = new Uint8Array(W * H * 2)
  const map = new T.DataTexture(bytes, W, H, T.RGFormat)
  map.wrapT = T.RepeatWrapping
  map.magFilter = map.minFilter = T.LinearFilter
  map.needsUpdate = true
  // Crossing an empty row during flight or on ice should not trigger an upload.
  const used = new Uint8Array(H)
  // Bound the number of queue writes even with many skiers. Separate bands
  // keep a wrap at row zero or a recycled row from spanning the whole bed.
  const first = new Uint16Array(4).fill(H)
  const endRow = new Uint16Array(4)
  let dirty = false
  function mark(row) {
    const band = row >>> 8
    first[band] = min(first[band], row)
    endRow[band] = max(endRow[band], row + 1)
    dirty = true
  }
  function flush() {
    const target = backend?.isWebGPUBackend && backend.get(map)
    const texture = target?.texture
    // Three still owns initialization, recovery, full clears and WebGL.
    if (
      target?.version !== map.version ||
      texture?.width !== W ||
      texture.height !== H ||
      texture.format !== 'rg8unorm'
    ) {
      map.needsUpdate = true
    } else {
      const stride = W * 2
      for (let i = 0; i < first.length; i++) {
        const start = first[i]
        if (start >= endRow[i]) continue
        backend.device.queue.writeTexture(
          { texture, origin: [0, start] },
          bytes.subarray(start * stride, endRow[i] * stride),
          { bytesPerRow: stride },
          [W, endRow[i] - start],
        )
      }
    }
    first.fill(H)
    endRow.fill(0)
    dirty = false
  }
  function raise(row, channel, value) {
    if (value <= bytes[channel]) return
    bytes[channel] = value
    used[row] = 1
    mark(row)
  }
  function stamp(a, b) {
    const dx = b.x - a.x,
      ds = b.s - a.s
    const len = dx * dx + ds * ds
    const reach = b.radius + 0.123
    const x0 = max(0, Math.floor((min(a.x, b.x) - reach) * SX + W / 2))
    const x1 = min(W - 1, Math.ceil((max(a.x, b.x) + reach) * SX + W / 2))
    if (x1 < x0) return
    const start = Math.floor((min(a.s, b.s) - reach) * SS)
    const end = Math.ceil((max(a.s, b.s) + reach) * SS)
    for (let j = start; j <= end; j++) {
      const row = j & (H - 1)
      const z = j / SS - a.s
      for (let i = x0; i <= x1; i++) {
        const x = (i - W / 2) / SX - a.x
        const t = len ? max(0, min(1, (x * dx + z * ds) / len)) : 1
        const u = x - t * dx,
          v = z - t * ds
        const d = Math.sqrt(u * u + v * v)
        if (d >= reach) continue
        const k = (row * W + i) * 2
        if (d < b.radius) {
          const cut = (a.depth + (b.depth - a.depth) * t) * min(1, (b.radius - d) * 19)
          raise(row, k, min(240, round(1000 * cut)))
        } else if (!b.side || b.side * u > 0) {
          const lip = 1 - abs((d - b.radius) * 16 - 1)
          const ridge = lip * b.volume * (b.side ? 1.18 : 0.92)
          raise(row, k + 1, min(135, round(1000 * ridge)))
        }
      }
    }
  }
  const history = new Map()
  const focus = uniform(0)
  let prevTime = -1,
    center = 0
  let lastTrail, printed = 0
  function update(s, time, riders, trail) {
    const row = round(s * SS)
    const reset =
      time < prevTime - 0.1 ||
      time > prevTime + 1 ||
      abs(row - center) >= H / 2 ||
      (!riders.length && history.size)
    focus.value = s
    if (reset) {
      if (used.includes(1)) {
        bytes.fill(0)
        used.fill(0)
        map.needsUpdate = true
      }
      history.clear()
    } else {
      for (let i = min(center, row); i < max(center, row); i++) {
        const j = (i + H / 2) & (H - 1)
        if (!used[j]) continue
        used[j] = 0
        bytes.fill(0, j * W * 2, (j + 1) * W * 2)
        mark(j)
      }
    }
    const previous = Math.floor(center / SS)
    center = row
    prevTime = time
    if (reset || trail !== lastTrail) {
      printed = 0
      lastTrail = trail
    }
    if (trail) {
      // As a trailing camera approaches, restore just the rows entering
      // its circular strip. A second player can arrive after the spill.
      const current = Math.floor(row / SS)
      const dir = Math.sign(current - previous)
      for (let i = previous; printed && i !== current; i += dir) {
        const ids = trail.byRow.get(i + dir * 60)
        if (ids) for (const id of ids) if (id < printed) stamp(...trail.marks[id])
      }
      for (; printed < trail.marks.length; printed++) {
        const [a, b] = trail.marks[printed]
        if (abs(Math.floor(b.s) - current) < 60) stamp(a, b)
      }
    }
    for (const r of riders) {
      if (abs(r.s - s) > 59) {
        history.delete(r.id)
        continue
      }
      const samples = contacts(r, course)
      const old = history.get(r.id)
      for (const b of samples) {
        const a = old?.find((p) => p.id === b.id)
        if (a && a.x === b.x && a.s === b.s && a.depth === b.depth) continue
        stamp(a && hypot(a.x - b.x, a.s - b.s) < 4 ? a : b, b)
      }
      history.set(r.id, samples)
    }
    if (dirty) flush()
  }
  return { map, focus, update, sx: SX, ss: SS, origin: new T.Vector2(10000, 10000) }
}

export const relief = `
  uniform sampler2D tracks;
  uniform float trackFocus;
  const vec2 spacing=vec2(1./${W}.,1./${H}.);
  vec2 snowUV(vec2 p){return vec2(.5,0.)+spacing*(vec2(${SX}.,-${SS}.)*p+.5);}
  float heightOffset(vec2 uv){
    vec2 groove=texture2D(tracks,uv).rg*.255;
    // Filtering mixes a cut and its raised lip at the wall. Fade the lip
    // over the first 12 mm of the cut so a trace of red cannot erase it.
    return groove.g*(1.-smoothstep(0.,.012,groove.r))-groove.r;
  }`

// A travelling subdivision of the original terrain, with the same triangle
// diagonals and edge heights. Only the close-up region needs actual relief;
// farther away the same height field still supplies normals and occlusion.
export function closeSnow(root, material, geo, cols, firstRow, mobile, origin) {
  const n = mobile ? 8 : 12
  const w = 10 * n,
    h = 14 * n
  const grid = new T.PlaneGeometry(1, 1, w, h)
  const { position, normal } = grid.attributes
  // PlaneGeometry's first row is the furthest downhill.
  const color = new T.BufferAttribute(new Float32Array(position.count * 3), 3)
  grid.setAttribute('color', color)
  const patch = new T.Mesh(grid, material)
  patch.receiveShadow = true
  patch.frustumCulled = false
  root.add(patch)
  const names = ['position', 'normal', 'color']
  // Version these streams only when the patch crosses a grid boundary.
  // DynamicDrawUsage would resubmit all three arrays on every frame.
  const courseEnd = firstRow + geo.attributes.position.count / cols - 1
  function update(x, s) {
    const start = Math.min(courseEnd - 14, Math.round(s / 3) * 3 - 9)
    const left = max(-67, min(57, Math.round(x / 3) * 3 - 5))
    patch.visible = s <= courseEnd + 9
    if (!patch.visible) {
      origin.set(10000, 10000)
      return
    }
    if (origin.x === left && origin.y === start) return
    origin.set(left, start)
    for (let j = 0; j <= h; j++)
      for (let i = 0; i <= w; i++) {
        const xx = left + i / n,
          ss = start + (h - j) / n
        const a = Math.floor(xx),
          b = Math.min(courseEnd - 1, Math.floor(ss))
        const u = xx - a,
          v = ss - b
        const k = (b - firstRow) * cols + a + (cols >> 1)
        const m = k + (u > v ? 1 : cols),
          z = k + cols + 1
        const wa = 1 - max(u, v),
          wb = abs(u - v),
          wc = min(u, v)
        const index = j * (w + 1) + i
        for (const key of names) {
          const from = geo.attributes[key].array
          const to = grid.attributes[key].array
          for (let c = 0; c < 3; c++)
            to[3 * index + c] = wa * from[3 * k + c] + wb * from[3 * m + c] + wc * from[3 * z + c]
        }
        // Reserve a negative rock channel for the near subdivision.
        color.array[3 * index + 2] = -1
      }
    position.needsUpdate = normal.needsUpdate = color.needsUpdate = true
  }
  return { origin, update, mesh: patch }
}
