import { detailEnabled } from './gpu/detail-policy.js'
import { column, extraColumns } from './strip.js'
import { terrainStream } from './terrain-stream.js'
import * as meadow from './physics.js'
import * as T from 'three/webgpu'
import { markSkyDome } from './gpu/atmosphere-pass.js'
import { uniform } from 'three/tsl'
import { impactBed } from './impact.js'
import { trackRows } from './track-rows.js'
import {
  makeSkyDomeMaterial,
  makeSummitMaterial,
  makeCoastMaterial,
  makeFjordMaterial,
  makePisteMaterial,
} from './alpine-materials.js'
import { height, ice, powder, center, width, clamp, gate, LENGTH } from './physics.js'

/** Course flags for `makePisteMaterial`. Keep jump / free / endless in one place. */
export function pisteCourseFlags(terrain, gateX) {
  const jump = Boolean(terrain?.jump)
  return {
    isWild: !jump,
    jump,
    free: Boolean(terrain?.free),
    endless: Boolean(terrain?.endless),
    gateX,
  }
}

export function rng(seed = 77) {
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
}
const { sin, cos, floor, abs, max, min } = Math
function grid(nx, ny, fn, floorY = -Infinity) {
  const pos = [],
    idx = [],
    rgb = []
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const k = pos.length / 3
      const [x, y, z, ...data] = fn(i / nx, j / ny)
      pos.push(x, y, z)
      if (data.length) rgb.push(...data)
      if (i && j) {
        const above = k - nx - 1
        // Skip only cells entirely below the sea. Keep their positions for the reflection bake.
        if (floorY === -Infinity || Math.max(y, pos[3 * k - 2], pos[3 * above + 1], pos[3 * above - 2]) >= floorY)
          idx.push(above - 1, above, k, above - 1, k, k - 1)
      }
    }
  const geom = new T.BufferGeometry()
  geom.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  if (rgb.length) geom.setAttribute('color', new T.Float32BufferAttribute(rgb, 3))
  geom.setIndex(idx)
  geom.computeVertexNormals()
  return geom
}

// Soften the crest while preserving the long, steep sides of a ridge.
function rounded(x, width) {
  return Math.sqrt(x * x + width * width) - width
}

// A single continuous glacial trough, sampled along the same rays used by
// the water. x is across the inlet, z is the distance down the valley.
function fjordPoint(i, j, n, sea) {
  const a = (i - .5) * 3.6
  const radius = 200 + 4840 * j * (.39 + .61 * j)
  const x = sin(a) * radius, z = cos(a) * radius
  const warp = n(x / 410, z / 500) - .5
  const strike = z + .26 * x + 105 * warp
  const bend = clamp((z - 290) / 510)
  const axis = bend * bend * (3 - 2 * bend) * (64 - .06 * z - 292 * cos((z - 1450) * .0035))
  const breadth = 311 + 86 * cos((z - 890) * .0045)
  const bank = abs(x - axis) - breadth
  // Alternating headlands and recessed coves. The glacier terminates at
  // the headwall beyond the last bend.
  const coast = max(bank, (z - 3160) * .86) + 168 * warp + 59 * (n(x / 99, z / 108) - .5)
  const toe = min(coast, .8 * (radius - 435) + 112 * warp) + 17 * (n(x / 45, z / 39) - .5)
  if (toe < -65) return [x, sea + .4 * toe, -z]

  // Rock ribs follow the long slope into the inlet, with smaller ridges
  // branching across them (glsl-studies 01 and shader-skills ridge noise).
  let u = x / 415 + .4 * warp, v = strike / 230
  let rock = 0, weight = 1, amp = 113
  for (let k = 0; k < 4; k++) {
    const rib = (1 - rounded(2 * n(u, v) - 1, .128)) ** 2
    rock += amp * (rib - .56) * weight
    weight = .28 + .72 * min(1, 2 * rib)
    amp *= .394
    const next = u * 1.98 + v * .65
    v = v * 1.98 - u * .65
    u = next
  }

  // The snow basins on the two sides meet the main valley at different
  // elevations. Leave a lower shoulder in front of each high divide.
  const pass = strike - (x < 0 ? 1450 : 1220)
  // The near western spur has a broad shelf ending in a steep rock wall.
  const spur = clamp((axis - x) / 140) * clamp((1460 - z) / 460)
  const apron = (.38 + .42 * spur) * toe
  const shoulder = min((.85 + 1.34 * spur) * toe, 108 + .15 * toe + .00086 * pass ** 2)
  const divide = 49 + 241 * n(x / 885, strike / 975) + .014 * z
  const massifs = max(
    457 - .49 * rounded(x + 920, 122) - .31 * rounded(z - 1160, 197),
    496 - .48 * rounded(x - 944, 133) - .24 * rounded(z - 1890, 171),
    498 - .63 * rounded(x + 1340, 141) - .15 * rounded(z - 2630, 270),
    478 - .59 * rounded(x + 242, 218) - .32 * rounded(z - 3890, 225),
  )
  const peaks = min(max(massifs, divide, spur * (284 + .065 * toe)), shoulder, 145 + .26 * radius)
  const rise = clamp(toe / (155 - 57 * spur))
  const h = apron + rise * (peaks - apron + rock * (.49 + .00095 * peaks))
  return [x, sea + h, -z]
}

// Sheltered gullies gather snow and receive less skylight than the exposed
// spines. Measure curvature both along the slope and across the ridgeline.
function bakeRelief(geometry, samples) {
  const pos = geometry.attributes.position
  const relief = new Float32Array(pos.count * 2)
  const step = Math.round(samples / 112)
  const stride = samples + 1
  for (let k = stride; k < pos.count - stride; k++) {
    const col = k % stride
    if (col < step || col > samples - step) continue
    const rise = (pos.getY(k - step) + pos.getY(k + step) +
      pos.getY(k - stride) + pos.getY(k + stride)) * .25 - pos.getY(k)
    const span = Math.hypot(pos.getX(k + step) - pos.getX(k - step), pos.getZ(k + step) - pos.getZ(k - step))
    relief[2 * k] = clamp(.5 + 2.6 * rise / span)
    relief[2 * k + 1] = clamp(.084 + .4 * rise / span)
  }
  geometry.setAttribute('shelter', new T.BufferAttribute(relief, 2))
}

// The backdrop moves with the eye. Project the terrain from the mirrored
// eye once. Row zero stores the first shoreline radius in sixteenths. A ray
// can cross the fjord more than once, so cover each bank, nearest first.
function bakeReflection(geometry, map, sea) {
  const { position, normal, shelter } = geometry.attributes
  const { width, height, data } = map.image
  for (let i = 0; i < width; i++) {
    let top = 0, firstBank = true
    for (let k = i + width; k < position.count; k += width) {
      const y = position.getY(k)
      if (y <= sea) {
        top = 0
        continue
      }
      const radius = Math.sqrt(position.getX(k) ** 2 + position.getZ(k) ** 2)
      if (!top) {
        const prev = k - width
        const lastR = Math.hypot(position.getX(prev), position.getZ(prev))
        const shore = radius + (lastR - radius) * (y - sea) / (y - position.getY(prev))
        if (firstBank) {
          const coast = Math.round(16 * shore)
          data[4 * i] = coast >> 8
          data[4 * i + 1] = coast & 255
          firstBank = false
        }
        top = 1 + Math.round((height - 1) * Math.atan(-sea / shore))
      }
      const end = min(height, 1 + Math.round((height - 1) * Math.atan((y - 2 * sea) / radius)))
      if (end <= top) continue
      const slope = normal.getY(k)
      const basin = shelter.getX(k) - .5
      const line = clamp((y - sea + 118 * basin) / 290)
      const snow = clamp((.69 * slope + .38 * line + .36 * basin - .57) * 6) * clamp((y - sea - 19) / 110)
      for (let row = top; row < end; row++) {
        const index = 4 * (i + width * row)
        if (data[index + 3]) continue
        data[index] = 128 + 127 * normal.getX(k)
        data[index + 1] = 128 + 127 * normal.getZ(k)
        data[index + 2] = 255 * snow
        data[index + 3] = 255
      }
      top = end
    }
  }
}

// A tile of folded granite. Bake height, two slopes and exposed grain once.
// Mips keep small fractures stable when looking across the fjord in motion.
function granite(values) {
  const size = 256
  const pixels = new Uint8Array(size * size * 4)
  const rock = new Float32Array(size * size)
  function noise(x, y, period) {
    const i = floor(x), j = floor(y), mask = period - 1
    const a = x - i, b = y - j
    const k = (j & mask) * size, l = ((j + 1) & mask) * size
    const left = i & mask, right = (i + 1) & mask
    return (values[k + left]*(1-a) + values[k + right]*a)*(1-b)
         + (values[l + left]*(1-a) + values[l + right]*a)*b
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let u = x / size, v = y / size
      u += .08 * noise(u*8, v*8, 8)
      v += .04 * noise(u*16, v*16, 16)
      let h = 0, weight = .48
      for (let f = 8; f <= 128; f *= 2) {
        const fracture = abs(noise((u+v)*f, (v-u)*f, f) * 2 - 1)
        h += weight * (1 - fracture) ** 3
        weight *= .58
      }
      rock[y*size+x] = h
    }
  }
  for (let i = 0; i < rock.length; i++) {
    const x = i & 255, row = i - x
    const dx = rock[row + ((x+1)&255)] - rock[row + ((x-1)&255)]
    const dy = rock[(i+size)&65535] - rock[(i-size)&65535]
    pixels[4*i] = clamp(rock[i]) * 255
    pixels[4*i+1] = clamp(.5 + dx) * 255
    pixels[4*i+2] = clamp(.5 + dy) * 255
    pixels[4*i+3] = values[i] * 255
  }
  const tile = new T.DataTexture(pixels, size, size)
  tile.wrapS = tile.wrapT = T.RepeatWrapping
  tile.minFilter = T.LinearMipmapLinearFilter
  tile.magFilter = T.LinearFilter
  tile.generateMipmaps = true
  tile.needsUpdate = true
  return tile
}

// The coast wraps more than 180 degrees around the camera. Order its
// existing triangles by azimuth after the reflection and normals are baked.
// Keep a single draw and include every sector between the visible extremes.
export function coastWindow(geometry, columns, bands) {
  const index = geometry.index.array
  const position = geometry.attributes.position
  const sectors = Array.from({ length: 40 }, () => ({
    boxes: Array.from({ length: 8 }, () => new T.Box3()),
    count: 0,
    start: 0,
  }))
  const sectorFor = (vertex) => sectors[floor(((vertex % columns) * sectors.length) / (columns - 1))]
  const point = new T.Vector3()
  // grid() emits two triangles per cell with its top-left index first.
  for (let i = 0; i < index.length; i += 6) {
    const sector = sectorFor(index[i])
    const box = sector.boxes[floor((floor(index[i] / columns) * sector.boxes.length) / bands)]
    for (let j = 0; j < 6; j++) box.expandByPoint(point.fromBufferAttribute(position, index[i + j]))
    sector.count += 6
  }
  let offset = 0
  for (const sector of sectors) {
    sector.start = offset
    offset += sector.count
    sector.count = 0
    sector.boxes = sector.boxes.filter((box) => !box.isEmpty())
    for (const box of sector.boxes) box.expandByScalar(0.01)
  }
  const sorted = index.slice()
  for (let i = 0; i < index.length; i += 6) {
    const sector = sectorFor(index[i])
    for (let j = 0; j < 6; j++) sorted[sector.start + sector.count++] = index[i + j]
  }
  index.set(sorted)
  const frustum = new T.Frustum()
  const clip = new T.Matrix4()
  const intersects = (box) => frustum.intersectsBox(box)
  return (camera, world) => {
    clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(world)
    frustum.setFromProjectionMatrix(clip, camera.coordinateSystem, camera.reversedDepth)
    let start = index.length, end = 0
    for (const sector of sectors) {
      if (!sector.boxes.some(intersects)) continue
      start = min(start, sector.start)
      end = sector.start + sector.count
    }
    geometry.setDrawRange(start, max(0, end - start))
  }
}

export function horizon(scene, mobile, skyUniforms, alpine = false, panorama = false) {
  const dome = new T.Group()
  scene.add(dome)
  const seconds = uniform(0)
  dome.userData.seconds = seconds
  const sky = new T.Mesh(
    new T.SphereGeometry(5350, 48, 24),
    makeSkyDomeMaterial(skyUniforms, seconds),
  )
  sky.name = 'skyDomeAtmosphereMesh'
  sky.renderOrder = -3
  sky.castShadow = false
  sky.receiveShadow = false
  sky.frustumCulled = false
  // Own layer: depth passes never see it. The direct path enables the layer
  // before solids; film and pond capture it separately.
  markSkyDome(sky)
  dome.userData.skyDome = sky
  dome.add(sky)
  // Successive ridgelines with independent glacial folds, talus and snow cover.
  const rnd = rng(141),
    values = Float32Array.from({ length: 65536 }, rnd)
  function n(x, y) {
    const i = floor(x),
      j = floor(y),
      k = (j << 8) + i
    let a = x - i,
      b = y - j
    a *= a * (3 - 2 * a)
    b *= b * (3 - 2 * b)
    return (
      (values[k & 65535] * (1 - a) + values[(k + 1) & 65535] * a) * (1 - b) +
      (values[(k + 256) & 65535] * (1 - a) + values[(k + 257) & 65535] * a) * b
    )
  }
  if (alpine) {
    const [samples, bands, rows] = mobile ? [520, 64, 112] : [1000, 126, 224]
    const sea = -394
    const geo = grid(samples, bands, (i, j) => fjordPoint(i, j, n, sea), sea)
    bakeRelief(geo, samples)
    const strata = granite(values)
    const ridge = new T.Mesh(geo, makeCoastMaterial(skyUniforms, seconds, strata))
    // Draw the opaque mountains before shading the visible water.
    ridge.name = 'coastAtmosphereMesh'
    ridge.renderOrder = 3
    ridge.castShadow = false
    ridge.receiveShadow = false
    dome.userData.coast = ridge
    dome.add(ridge)
    const mirrored = new T.DataTexture(new Uint8Array((samples + 1) * rows * 4), samples + 1, rows)
    bakeReflection(geo, mirrored, sea)
    dome.userData.coastGrid = { columns: samples + 1, bands }
    mirrored.magFilter = T.LinearFilter
    mirrored.minFilter = T.LinearMipmapLinearFilter
    mirrored.generateMipmaps = true
    mirrored.needsUpdate = true
    const water = grid(1, 1, (i, j) => [(i - 0.5) * 8300, sea, -60 - j * 3900])
    const inlet = new T.Mesh(water, makeFjordMaterial(skyUniforms, seconds, mirrored))
    inlet.name = 'fjordAtmosphereMesh'
    inlet.renderOrder = 5
    inlet.castShadow = false
    inlet.receiveShadow = false
    dome.userData.fjord = inlet
    dome.add(inlet)
    return dome
  }
  const peaks = [
    [-1.06, 0.12],
    [-0.82, 0.075],
    [-0.57, 0.093],
    [-0.42, 0.09],
    [-0.23, -0.03],
    [0.075, 0.124],
    [0.24, 0.105],
    [0.54, 0.164],
    [0.93, 0.09],
  ]
  const [samples, bands] = mobile ? [410, 27] : [770, 51]
  // All three summit layers follow the same sightlines. Compute the wrap
  // once per column, and write each grid directly into its final buffers.
  const columns = Array.from({ length: samples + 1 }, (_, i) => {
    // The park's wide chase lens can see behind the normal side view.
    // Keep the original peaks and sample density there, then wrap the
    // outer slopes around the eye, meeting at the same ridge at ±π.
    const angle = (i / samples - 0.5) * 3.6
    const wrap = panorama ? clamp((abs(angle) - 1) / 0.8) ** 2 : 0
    const a = angle + Math.sign(angle) * (Math.PI - 1.8) * wrap
    const ridge = abs(a) > 1.8 ? Math.sign(a) * (Math.PI - abs(a)) * 1.8 / (Math.PI - 1.8) : a
    return { a, ridge, x: sin(a), z: -cos(a) }
  })
  const weights = Array.from({ length: 6 }, (_, k) => 0.52 ** k)
  const count = columns.length * (bands + 1)
  const IndexArray = count > 65535 ? Uint32Array : Uint16Array
  const indices = new IndexArray(6 * samples * bands)
  let index = 0
  for (let row = 1; row <= bands; row++) {
    for (let i = 1; i <= samples; i++) {
      const vertex = row * columns.length + i
      const above = vertex - columns.length
      indices[index++] = above - 1
      indices[index++] = above
      indices[index++] = vertex
      indices[index++] = above - 1
      indices[index++] = vertex
      indices[index++] = vertex - 1
    }
  }
  // Preserve the high-resolution skyline, seams and original shading normals.
  // Below the first eleven bands the ridges recede into atmospheric haze.
  const interior = !mobile && detailEnabled('ridges')
  const triangles = interior ? new IndexArray(6 * samples * (11 + (bands - 11) / 2)) : null
  if (triangles) {
    const step = samples + 1
    let k = 0
    for (let row = 0; row < bands; row += row < 11 ? 1 : 2) {
      const offset = step * (row < 11 ? 1 : 2)
      for (let i = 0; i < samples; i++) {
        const a = row * step + i
        triangles[k++] = a
        triangles[k++] = a + 1
        triangles[k++] = a + offset + 1
        triangles[k++] = a
        triangles[k++] = a + offset + 1
        triangles[k++] = a + offset
      }
    }
  }
  for (let layer = 0; layer < 3; layer++) {
    const dist = [3440, 1940, 1020][layer]
    const positions = new Float32Array(3 * count)
    for (let i = 0; i <= samples; i++) {
      const { a, ridge, x, z } = columns[i]
      const bend = 0.08 * sin(ridge * 11 + 2 * layer)
      for (let row = 0; row <= bands; row++) {
        const j = row / bands
        const u = ridge + bend * j
        let profile = -0.05
        if (layer === 0) {
          for (const [ang, high] of peaks) profile = max(profile, high - abs(ang - u) * 0.82)
        }
        if (layer === 1) profile = 0.14 * min(1, abs(a + 0.18) * 1.55) - 0.135 + 0.035 * cos(13 * u)
        if (layer === 2) profile = 0.24 * min(1, abs(a + 0.15) * 1.1) - 0.225 + 0.034 * sin(u * 8)
        let rough = 0,
          xx = u * 11 + layer * 67,
          zz = j * 3.6
        for (let k = 0; k < 6; k++) {
          rough += (0.42 - abs(n(xx, zz) - 0.5) * 1.55) * 0.058 * weights[k]
          const q = xx
          xx = xx * 1.93 + zz * 0.63
          zz = zz * 1.93 - q * 0.63
        }
        const y = dist * (profile + rough - j * 0.4)
        const radius = dist * (1 - j * 0.55 + 0.035 * sin(13 * u + layer))
        const vertex = row * columns.length + i
        positions[3 * vertex] = x * radius
        positions[3 * vertex + 1] = y
        positions[3 * vertex + 2] = z * radius
      }
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.BufferAttribute(positions, 3))
    geo.setIndex(new T.BufferAttribute(layer === 0 ? indices : indices.slice(), 1))
    geo.computeVertexNormals()
    if (triangles) geo.setIndex(new T.BufferAttribute(triangles, 1))
    const layerU = uniform(layer)
    const summit = new T.Mesh(geo, makeSummitMaterial(skyUniforms, seconds, layerU))
    summit.name = `summitAtmosphereMesh${layer}`
    summit.castShadow = false
    summit.receiveShadow = false
    dome.add(summit)
  }
  return dome
}

export function piste(scene, mobile, terrain = meadow, skyUniforms) {
  const { height, ice, powder, center, width, jump } = terrain
  const nx = extraColumns + (mobile ? (jump ? 80 : 90) : 138),
    ny = jump ? 140 : mobile ? 75 : 105
  const bed = impactBed(terrain)
  const bedMap = new T.DataTexture(bed.pixels, bed.N, bed.N, T.RGFormat)
  bedMap.magFilter = bedMap.minFilter = T.LinearFilter
  bedMap.needsUpdate = true
  const bedOrigin = new T.Vector3()
  function syncBed() {
    bedOrigin.set(bed.x0, bed.z0, bed.active ? 1 / (bed.N * bed.cell) : 0)
    if (bed.flush()) bedMap.needsUpdate = true
  }
  const contactPoint = uniform(new T.Vector4())
  const rows = trackRows(ny)
  const bedOriginU = uniform(bedOrigin)
  const mat = makePisteMaterial({
    skyUniforms,
    contactPoint,
    bedOrigin: bedOriginU,
    bedMap,
    trackRows: rows,
    ...pisteCourseFlags(terrain, gate),
  })
  const parts = []
  function tile(line, strips = 1) {
    const geo = grid(nx, ny, (i, j) => {
      const s = (line + j * strips) * 42
      const sampleX = column(Math.round(i * nx), nx, jump)
      const y = height(sampleX, s)
      return [
        sampleX,
        y,
        -s,
        ice(sampleX, s),
        powder(sampleX, s),
        clamp((abs(sampleX - center(s)) - width(s) - 1) * 0.12) * 0.5,
      ]
    })
    const mesh = new T.Mesh(geo, mat)
    mesh.receiveShadow = true
    scene.add(mesh)
    if (strips === 1) parts[line + 1] = mesh
  }
  const stream = terrain.endless ? terrainStream(scene, parts, mat, terrain, nx, ny) : () => {}
  if (terrain.endless) stream(0, 0)
  else if (jump) {
    // The inrun, landing and runout use the regular track grid. Beyond
    // s=168 only the low-frequency banks remain. Keep that distant ridge
    // fixed through takeoff, outside the moving track and visibility rows.
    for (let line = -1; line < 4; line++) tile(line)
    tile(4, 3)
  } else {
    for (let line = -1; line <= (terrain.free ? terrain.LENGTH / 42 + 1 : 11); line++) tile(line)
  }
  return { parts, nx, ny, contactPoint, bed, syncBed, stream, trackRows: rows }
}
