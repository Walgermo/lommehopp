// Two-piece toy. Coordinates in metres. The ski stays in the contact frame,
// the flexible casting pivots inside the tops of the two fixed boots.
import * as T from 'three'
let style = 'modern'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'

function paint(w, h, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d'))
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

const white = '#fffefa',
  red = '#ed2030',
  navy = '#081e49'

function bib(c) {
  function rect(x, y, w, h, color) {
    c.fillStyle = color
    c.fillRect(x, y, w, h)
  }
  // Print the flag at its 22:16 proportion.
  rect(123, 16, 266, 196, white)
  rect(128, 21, 256, 186, red)
  for (const [r, color] of [
    [23.3, white],
    [11.6, navy],
  ]) {
    rect(209.5 - r, 21, 2 * r, 186, color)
    rect(128, 114 - r, 256, 2 * r, color)
  }
  c.fillStyle = white
  c.beginPath()
  c.arc(256, 438, 203, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = navy
  c.beginPath()
  for (const p of [
    [161, 310],
    [380, 310],
    [370, 370],
    [245, 575],
    [156, 575],
    [285, 371],
    [150, 371],
  ])
    c.lineTo(...p)
  c.fill()
}

// Enamel rubbed through on the outside rails, faint scratches in the length.
function wornDeck(c) {
  c.scale(0.375, 0.375)
  let seed = 1551
  function rng() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const blue = style === 'classic'
  const fill = c.createLinearGradient(0, 0, 320, 0)
  for (const [p, tint] of blue
    ? [
        [0, '#072077'],
        [0.15, '#134bdb'],
        [0.55, '#1533af'],
        [1, '#032888'],
      ]
    : [
        [0, '#c28c00'],
        [0.05, '#ffc424'],
        [0.45, '#ffd330'],
        [0.9, '#ffbf08'],
        [1, '#d99704'],
      ])
    fill.addColorStop(p, tint)
  c.fillStyle = fill
  c.fillRect(0, 0, 320, 2048)
  for (let i = 0; i < 720; i++) {
    const x = rng() * 320,
      y = rng() * 2048
    c.fillStyle = rng() < 0.5 ? '#4430131f' : '#fffee943'
    c.fillRect(x, y, rng() * 2, 5 + rng() * 77)
  }
  for (let i = 0; i < 85; i++) {
    const edge = rng() > 0.5 ? 1 : 0
    const x = edge ? 316 + rng() * 3 : rng() * 4,
      y = rng() * 2048
    c.fillStyle = '#71400b'
    const w = 2 + rng() * 12,
      h = 4 + rng() * 35
    c.beginPath()
    c.ellipse(x, y, w, h, 0.08, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = '#bfbeb2'
    c.beginPath()
    c.ellipse(x, y, w * 0.87, h * 0.85, 0.08, 0, Math.PI * 2)
    c.fill()
  }
}
function deck(c) {
  if (style !== 'modern') return wornDeck(c)
  const rect = (x, y, w, h, color) => {
    c.fillStyle = color
    c.fillRect(x, y, w, h)
  }
  rect(0, 0, 320, 2048, white)
  rect(66, 0, 188, 2048, navy)
  for (const x of [14, 281]) {
    rect(x, 0, 25, 2048, red)
    rect(x + 5, 0, 6, 2048, '#ff8061')
  }
  for (const x of [45, 263]) rect(x, 0, 12, 2048, navy)
  for (const y of [96, 158, 1720, 1782, 1844]) {
    c.fillStyle = y === 158 || y === 1782 ? white : red
    c.beginPath()
    for (const [dx, dy] of [
      [66, 48],
      [160, 0],
      [254, 48],
      [254, 92],
      [160, 44],
      [66, 92],
    ])
      c.lineTo(dx, y + dy)
    c.fill()
  }
  c.save()
  c.translate(160, 598)
  c.rotate(-Math.PI / 2)
  c.fillStyle = white
  c.font = 'italic 1000 104px Arial, sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText('LOMMEHOPP', 0, 5, 602)
  c.restore()
  for (const y of [965, 1465]) {
    rect(0, y, 320, 34, red)
    rect(0, y + 34, 320, 14, white)
  }
  c.fillStyle = white
  c.font = 'italic 900 166px Arial, sans-serif'
  c.fillText('7', 102, 1661)
  const ao = c.createRadialGradient(160, 1240, 28, 160, 1240, 264)
  ao.addColorStop(0, '#051022')
  ao.addColorStop(1, '#05102200')
  rect(0, 920, 320, 630, ao)

  // Small lengthwise catches in the clear coat. Concentrate boot scrapes
  // beside the binding and thin chips at the rail. Preserve the centre print.
  let seed = 1203
  function wear() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
  for (let i = 0; i < 128; i++) {
    const binding = i % 3 === 0
    const sign = i % 2 ? 1 : -1
    const x = 160 + sign * (158 - wear() ** 2 * (binding ? 72 : 44))
    const y = binding ? 964 + wear() * 516 : wear() * 2048
    const length = 8 + wear() * (binding ? 42 : 106)
    const drift = (wear() - 0.5) * (binding ? 21 : 5)
    const width = 0.8 + wear() * 2.8
    for (const [offset, tint] of [[0, '#33445b66'], [1, '#fffbe89c']]) {
      c.fillStyle = tint
      c.beginPath()
      c.moveTo(x + offset, y)
      c.lineTo(x + offset + width, y + length * 0.25)
      c.lineTo(x + offset + drift, y + length)
      c.fill()
    }
  }
}

// Parametric patches share one winding convention. Optional vertex tint is
// for baked contact darkening around seams, bindings and the neck.
function patch(cols, rows, sample) {
  const positions = [],
    uv = [],
    indices = [],
    colors = []
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const u = i / cols,
        v = j / rows
      const [x, y, z, l = 1] = sample(u, v, i, j)
      positions.push(x, y, z)
      uv.push(u, v)
      colors.push(l, l, l)
      if (j && i) {
        const k = j * (cols + 1) + i
        indices.push(k - cols - 2, k - cols - 1, k, k - cols - 2, k, k - 1)
      }
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

// Each section is [height, half width, half depth, forward offset, lateral offset, occlusion].
function cast(rings, seg = 32, exponent = 1) {
  if (style !== 'modern') seg = Math.max(14, Math.round(seg * 0.72))
  const power = (n) => Math.sign(n) * Math.abs(n) ** exponent
  const g = patch(seg, rings.length - 1, (u, v, i, j) => {
    const [y, rx, rz, z = 0, x = 0, l = 1] = rings[j]
    const a = (u - 0.5) * 2 * Math.PI
    return [x + rx * power(Math.sin(a)), y, z + rz * power(Math.cos(a)), l]
  })
  // Weld the normals across the longitudinal seam.
  const normal = g.getAttribute('normal')
  const a = new T.Vector3(),
    b = new T.Vector3()
  for (let i = 0; i < rings.length * (seg + 1); i += seg + 1) {
    a.fromBufferAttribute(normal, i)
      .add(b.fromBufferAttribute(normal, i + seg))
      .normalize()
    normal.setXYZ(i, a.x, a.y, a.z)
    normal.setXYZ(i + seg, a.x, a.y, a.z)
  }
  return g
}

// Joined runners with a cast bridge under the binding and two raised tips.
function twin(add, metal) {
  const rails = [
    [1.06, 0.029, 0.074],
    [1.05, 0.027, 0.092],
    [1, 0.026, 0.096],
    [0.51, 0.026, 0.094],
    [-0.44, 0.026, 0.095],
    [-1.03, 0.026, 0.097],
    [-1.22, 0.032, 0.098],
    [-1.32, 0.053, 0.098],
    [-1.4, 0.085, 0.097],
    [-1.46, 0.123, 0.096],
    [-1.515, 0.175, 0.086],
    [-1.56, 0.24, 0.062],
    [-1.59, 0.301, 0.028],
  ]
  const edge = [
    [-1, -0.022],
    [-1, -0.005],
    [-0.965, 0],
    [0.965, 0],
    [1, -0.005],
    [1, -0.022],
    [0.965, -0.026],
    [-0.965, -0.026],
    [-1, -0.022],
  ]
  for (const sign of [-1, 1]) {
    const x = sign * 0.103
    add(
      metal,
      patch(edge.length - 1, rails.length - 1, (u, v, i, j) => {
        const [z, y, w] = rails[j],
          [dx, dy] = edge[i]
        return [x + w * dx, y + dy, z, dy < -0.01 ? 0.63 : 1]
      }),
    )
    for (const j of [0, rails.length - 1]) {
      const [z, y, w] = rails[j]
      add(
        metal,
        patch(1, 1, (u, v) => [x + (2 * u - 1) * w * (j ? -1 : 1), y + (v - 1) * 0.024, z]),
      )
    }
  }
  for (const [z, w] of [
    [-0.066, 0.25],
    [0.56, 0.036],
    [-0.984, 0.036],
  ]) {
    add(
      metal,
      cast(
        [
          [0.003, 0, 0, z],
          [0.003, 0.078, w, z],
          [0.021, 0.078, w, z],
          [0.024, 0, 0, z],
        ],
        16,
        0.27,
      ),
    )
  }
}

// Follow the hand-set [z, height, half width] stations with a smooth curve,
// then round the nose and tail in plan. Stations are spaced by the length of
// the curve, so the upturned tip gets as many as the light needs.
function runner(points) {
  const curve = new T.CatmullRomCurve3(
    points.map(([z, y, w]) => new T.Vector3(z, y, w)),
    false,
    'centripetal',
  )
  const dense = curve.getPoints(1200)
  const along = [0]
  for (let i = 1; i < dense.length; i++)
    along.push(along[i - 1] + Math.hypot(dense[i].x - dense[i - 1].x, dense[i].y - dense[i - 1].y))
  const length = along.at(-1)
  const nose = 0.235,
    tail = 0.1
  // 1 along the runner, falling to 0 as a superellipse over the last `reach`.
  const round = (rest, reach) => {
    const t = Math.max(0, 1 - rest / reach)
    return (1 - t ** 2.3) ** (1 / 2.3)
  }
  const width = (at) => {
    const i = dense.findIndex((p, k) => along[k] >= at)
    return dense[Math.max(0, i)].z
  }
  const rows = []
  const add = (at) => {
    const i = Math.min(
      dense.length - 1,
      Math.max(
        1,
        along.findIndex((a) => a >= at),
      ),
    )
    const t = (at - along[i - 1]) / Math.max(1e-9, along[i] - along[i - 1])
    const { x: z, y, z: half } = dense[i - 1].clone().lerp(dense[i], t)
    const flat = at < tail ? width(tail) : at > length - nose ? width(length - nose) : half
    rows.push([z, y, Math.max(0.003, flat * round(at, tail) * round(length - at, nose))])
  }
  // Cosine spacing closes the round ends without facets.
  for (let i = 0; i <= 14; i++) add(tail * (1 - Math.cos((i / 14) * Math.PI * 0.5)))
  for (let i = 1; i < 34; i++) add(tail + ((length - nose - tail) * i) / 34)
  for (let i = 0; i <= 24; i++) add(length - nose * (1 - Math.sin((i / 24) * Math.PI * 0.5)))
  // Physics and the Hytta scale measure the widest edge: keep it exact.
  const widest = (list) => Math.max(...list.map((row) => row[2]))
  const fit = widest(points) / widest(rows)
  for (const row of rows) row[2] *= fit
  return rows
}

function ski(add, steel, rubber, boot, tread) {
  if (style === 'retro') twin(add, steel)
  if (style !== 'retro') {
    let points = [
      [1.06, 0.031, 0.148],
      [1.055, 0.03, 0.163],
      [1.04, 0.028, 0.181],
      [1.0, 0.027, 0.19],
      [0.76, 0.025, 0.189],
      [0.19, 0.027, 0.181],
      [-0.51, 0.026, 0.184],
      [-1.1, 0.026, 0.197],
      [-1.25, 0.029, 0.204],
      [-1.33, 0.038, 0.205],
      [-1.4, 0.056, 0.204],
      [-1.47, 0.089, 0.2],
      [-1.52, 0.133, 0.184],
      [-1.56, 0.189, 0.157],
      [-1.58, 0.228, 0.114],
      [-1.59, 0.244, 0.071],
    ]
    points = runner(points)
    if (style !== 'modern') {
      for (const pt of points) {
        pt[1] += 0.009
        pt[2] *= 1.055
      }
    }
    const surface = (u, v, i, j) => {
      const [z, y, w] = points[j]
      return [(2 * u - 1) * Math.max(0.0005, w - 0.012), y + 0.001, z]
    }
    const top = patch(1, points.length - 1, surface)
    for (let j = 0; j < points.length; j++) {
      const v = (1.06 - points[j][0]) / 2.65
      top.attributes.uv.setXY(j * 2, 0, v)
      top.attributes.uv.setXY(j * 2 + 1, 1, v)
    }
    add(
      new T.MeshStandardMaterial({
        map: style === 'modern' ? paint(320, 2048, deck) : paint(120, 768, deck),
        metalness: 0.16,
        roughness: 0.29,
      }),
      top,
    )
    const bevel = [
      [-1, -0.021],
      [-1, -0.006],
      [-0.985, -0.001],
      [-0.95, 0],
      [0.95, 0],
      [0.985, -0.001],
      [1, -0.006],
      [1, -0.021],
    ]
    add(
      steel,
      patch(bevel.length - 1, points.length - 1, (u, v, i, j) => {
        const [z, y, w] = points[j],
          [x, dy] = bevel[i]
        return [w * x, y + dy, z, dy < -0.01 ? 0.43 : 1]
      }),
    )
    add(
      boot,
      patch(1, points.length - 1, (u, v, i, j) => {
        const [z, y, w] = points[j]
        return [(1 - 2 * u) * w, y - 0.021, z]
      }),
    )
    for (const j of [0, points.length - 1]) {
      const [z, y, w] = points[j]
      add(
        steel,
        patch(1, 1, (u, v) => [(2 * u - 1) * w * (j ? -1 : 1), y + (v - 1) * 0.021, z]),
      )
    }
  }
  for (const sign of [-1, 1]) {
    const x = 0.086 * sign
    const suffix = sign < 0 ? 'L' : 'R'
    part = 'boot' + suffix
    const fit = (rows) =>
      cast(
        rows.map(([y, w, d, z, l]) => [y, w, d, z, x, l]),
        20,
        0.72,
      )
    add(
      boot,
      fit([
        [0.026, 0.079, 0.169, -0.063, 0.43],
        [0.048, 0.079, 0.169, -0.063, 0.82],
        [0.053, 0.074, 0.162, -0.063],
        [0.059, 0.081, 0.165, -0.062],
        [0.1, 0.078, 0.158, -0.06],
        [0.122, 0.075, 0.148, -0.052],
        [0.14, 0.073, 0.106, -0.015],
        [0.174, 0.078, 0.085, -0.004],
        [0.191, 0.08, 0.085, -0.006, 0.74],
        [0.199, 0.071, 0.08, -0.006, 0.53],
        [0.2, 0, 0, -0.006, 0.43],
      ]),
    )
    // Close the exact lower rim of the shell. The soles become visible
    // when the bindings release, so keep them on the boot, not the ski.
    add(
      tread,
      fit([
        [0.019, 0, 0, -0.063, 0.42],
        [0.019, 0.073, 0.163, -0.063, 0.42],
        [0.022, 0.077, 0.167, -0.063, 0.83],
        [0.026, 0.079, 0.169, -0.063, 0.7],
      ]),
    )
    // Opposing grip chevrons, with a flex gap under the arch.
    for (const [z, width] of [
      [-0.19, 0.041],
      [-0.15, 0.057],
      [-0.11, 0.062],
      [-0.07, 0.063],
      [0.007, 0.059],
      [0.047, 0.049],
    ]) {
      const lug = cast(
        [
          [0.013, 0, 0, z, x],
          [0.013, width - 0.004, 0.009, z, x],
          [0.016, width, 0.013, z, x, 0.88],
          [0.021, width, 0.013, z, x, 0.48],
        ],
        12,
        0.4,
      )
      const pos = lug.attributes.position
      for (let i = 0; i < pos.count; i++) {
        const bend = Math.abs(pos.getX(i) - x) * (z < 0 ? 0.32 : -0.32)
        pos.setZ(i, pos.getZ(i) + bend)
      }
      lug.computeVertexNormals()
      add(tread, lug)
    }
    part = 'ski'
    add(
      steel,
      fit([
        [0.027, 0.079, 0.036, -0.222],
        [0.064, 0.079, 0.035, -0.222],
        [0.083, 0.069, 0.028, -0.222],
        [0.083, 0, 0, -0.222],
      ]),
    )
    add(
      steel,
      fit([
        [0.027, 0.066, 0.027, 0.102],
        [0.068, 0.066, 0.024, 0.102],
        [0.078, 0.052, 0.024, 0.102],
        [0.078, 0, 0, 0.102],
      ]),
    )
    part = 'boot' + suffix
    add(
      rubber,
      fit([
        [0.151, 0.077, 0.091, -0.006],
        [0.159, 0.079, 0.09, -0.006],
        [0.171, 0.08, 0.089, -0.006],
      ]),
    )
  }
}

function casting(add, rubber, trim, dark) {
  const torso = [
    [0.59, 0, 0],
    [0.62, 0.122, 0.095, 0.008, 0, 0.74],
    [0.68, 0.161, 0.127, 0.009, 0, 0.81],
    [0.73, 0.174, 0.129, 0.01],
    [0.79, 0.171, 0.115, 0.009],
    [0.85, 0.165, 0.111, 0.006],
    [0.94, 0.166, 0.118, 0],
    [1.04, 0.185, 0.128, -0.005],
    [1.13, 0.211, 0.137, -0.006],
    [1.19, 0.217, 0.133, -0.005],
    [1.225, 0.2, 0.124, -0.003, 0, 0.88],
    [1.263, 0.137, 0.103, -0.005, 0, 0.68],
    [1.278, 0.107, 0.098, -0.009, 0, 0.48],
    [1.333, 0.105, 0.098, -0.01, 0, 0.45],
    [1.34, 0, 0],
  ]
  add(rubber, cast(torso, 56, 0.85))
  const sticker = patch(20, 48, (u, v) => {
    const x = (u - 0.5) * 0.33,
      y = 0.774 + v * 0.47
    const i = torso.findIndex((r) => r[0] > y)
    const a = torso[i - 1],
      b = torso[i],
      t = (y - a[0]) / (b[0] - a[0])
    const w = a[1] + t * (b[1] - a[1]),
      d = a[2] + t * (b[2] - a[2])
    const z = a[3] + t * (b[3] - a[3]) + d * Math.max(0, 1 - Math.abs(x / w) ** (2 / 0.85)) ** (0.85 / 2)
    return [x, y, z + 0.002]
  })
  add(new T.MeshStandardMaterial({ map: paint(512, 688, bib), alphaTest: 0.4, roughness: 0.44 }), sticker)

  for (const sign of [-1, 1]) {
    const side = (rows, seg = 28) =>
      cast(
        rows.map(([y, w, d, z, x, l]) => [y, w, d, z, x * sign, l]),
        seg,
      )
    const suffix = sign < 0 ? 'L' : 'R'
    part = 'shin' + suffix
    add(
      rubber,
      side([
        [-0.042, 0.063, 0.066, 0, 0.085, 0.43],
        [0.065, 0.066, 0.064, 0.002, 0.085, 0.74],
        [0.133, 0.069, 0.079, -0.001, 0.085],
        [0.208, 0.076, 0.088, -0.005, 0.085],
        [0.275, 0.073, 0.078, -0.02, 0.085],
        [0.321, 0.073, 0.084, -0.032, 0.085],
        [0.36, 0.074, 0.089, -0.035, 0.085],
        [0.389, 0.06, 0.066, -0.032, 0.085],
        [0.412, 0.0, 0.0, -0.032, 0.085],
      ]),
    )
    part = 'thigh' + suffix
    add(
      rubber,
      side([
        [0.307, 0.0, 0.0, -0.032, 0.085],
        [0.326, 0.055, 0.062, -0.032, 0.085],
        [0.364, 0.074, 0.089, -0.035, 0.085],
        [0.415, 0.077, 0.088, -0.033, 0.085],
        [0.525, 0.088, 0.108, -0.008, 0.085],
        [0.627, 0.09, 0.119, 0.007, 0.083],
        [0.692, 0.084, 0.119, 0.011, 0.082],
        [0.745, 0.069, 0.099, 0.011, 0.078],
        [0.76, 0, 0, 0, 0.075],
      ]),
    )
    part = 'forearm' + suffix
    add(
      dark,
      side([
        [0.546, 0, 0, 0.074, 0.176],
        [0.558, 0.031, 0.045, 0.071, 0.179, 0.9],
        [0.612, 0.039, 0.064, 0.064, 0.182],
        [0.666, 0.038, 0.051, 0.058, 0.185, 0.91],
        [0.68, 0.035, 0.048, 0.056, 0.186],
        [0.685, 0, 0, 0.058, 0.185],
      ]),
    )
    add(
      rubber,
      side([
        [0.675, 0.041, 0.05, 0.056, 0.185],
        [0.69, 0.044, 0.052, 0.054, 0.187],
        [0.756, 0.05, 0.058, 0.047, 0.196],
        [0.859, 0.058, 0.067, 0.035, 0.208],
        [0.905, 0.059, 0.066, 0.031, 0.211],
        [0.934, 0.044, 0.048, 0.029, 0.213],
        [0.949, 0, 0, 0.029, 0.213],
      ]),
    )
    part = 'arm' + suffix
    add(
      rubber,
      side([
        [0.86, 0, 0, 0.034, 0.21],
        [0.879, 0.048, 0.058, 0.032, 0.21],
        [0.902, 0.058, 0.067, 0.031, 0.211],
        [0.933, 0.058, 0.066, 0.029, 0.213],
        [1.044, 0.068, 0.077, 0.015, 0.216],
        [1.147, 0.071, 0.089, 0.002, 0.208],
        [1.186, 0.061, 0.078, -0.004, 0.2],
        [1.214, 0.04, 0.054, -0.002, 0.18],
        [1.225, 0, 0, 0, 0.166],
      ]),
    )
    for (const [y, h, material] of [
      [0.665, 0.021, dark],
      [0.686, 0.012, trim],
      [1.032, 0.029, trim],
      [1.061, 0.019, dark],
    ]) {
      const upper = y > 1
      part = (upper ? 'arm' : 'forearm') + suffix
      add(
        material,
        side(
          [0, h].map((dy) =>
            upper
              ? [y + dy, 0.071, 0.081, 0.017 - dy * 0.1, 0.216]
              : [y + dy, 0.045, 0.055, 0.058 - dy * 0.14, 0.188],
          ),
        ),
      )
    }
  }
}

function helmet(add, rubber, trim, dark) {
  const lens = new T.MeshStandardMaterial({
    color: '#ff8a24',
    roughness: 0.14,
    metalness: 0.4,
    emissive: '#752700',
  })
  lens.name = 'Aurora'
  add(
    dark,
    cast(
      [
        [-0.174, 0, 0, -0.032],
        [-0.156, 0.086, 0.094, -0.071],
        [-0.128, 0.119, 0.136, -0.054],
        [-0.064, 0.14, 0.159, -0.028],
        [0.024, 0.146, 0.15, -0.028],
        [0.055, 0, 0, 0],
      ],
      24,
      0.84,
    ),
  )
  const shell = [
    [-0.115, 0, 0],
    [-0.109, 0.113, 0.14],
    [-0.092, 0.151, 0.167],
    [-0.047, 0.171, 0.182],
    [0.021, 0.18, 0.195],
    [0.077, 0.168, 0.181],
    [0.115, 0.144, 0.156],
    [0.147, 0.102, 0.116],
    [0.165, 0.065, 0.073],
    [0.176, 0, 0],
  ]
  add(rubber, cast(shell, 64))
  add(
    dark,
    cast(
      [
        [-0.061, 0.169, 0.182],
        [-0.05, 0.175, 0.186],
        [-0.008, 0.181, 0.196],
        [0.002, 0.181, 0.196],
      ],
      32,
    ),
  )
  add(
    trim,
    cast(
      [
        [-0.049, 0.177, 0.19],
        [-0.016, 0.184, 0.198],
      ],
      32,
    ),
  )
  // Inlay follows the crown across the entire helmet.
  for (const [start, end, material] of [
    [-0.049, -0.027, trim],
    [-0.027, 0.027, dark],
    [0.027, 0.049, trim],
  ]) {
    add(
      material,
      patch(4, 14, (u, v, i, j) => {
        const x = start + u * (end - start)
        if (j === 7) return [x, 0.18 - 0.18 * Math.abs(x), 0]
        const [y, w, d] = shell[2 + Math.min(j, 14 - j)]
        const z = d * Math.sqrt(Math.max(0, 1 - (x / w) ** 2))
        return [x, y + 0.003, (z + 0.004) * Math.sign(7 - j)]
      }),
    )
  }
  for (const glass of [false, true]) {
    const w = glass ? 0.144 : 0.155
    add(
      glass ? lens : dark,
      patch(20, 6, (u, v) => {
        const a = (u - 0.5) * Math.PI * 0.87
        const s = (v - 0.5) * 2
        const x = w * Math.sin(a) * (1 - 0.05 * s * s)
        const y = (glass ? 0.053 : 0.065) * s - 0.024 + 0.018 * Math.exp(-x * x * 900) * (1 - v)
        const z = -0.063 - (glass ? 0.167 : 0.156) * Math.cos(a) + 0.012 * s * s
        return [-x, y, z]
      }),
    )
  }
}

let part
export async function generate(variant = 'modern') {
  style = variant
  const scene = new T.Scene()
  function surface(name, color, roughness, metalness = 0) {
    const m = new T.MeshStandardMaterial({ color, roughness, metalness, vertexColors: true })
    m.name = name
    return m
  }
  const rubber = surface(
      'Rubber',
      { retro: '#1040cf', classic: '#ba1641', vintage: '#292931', alpine: '#e31a23' }[style] ?? '#f32418',
      0.31,
    ),
    trim = surface('Ivory', white, 0.34),
    dark = surface('Navy', '#101c36', 0.38)
  const steel =
      style === 'retro' ? surface('Twin', '#ffbb09', 0.31, 0.31) : surface('Steel', '#d2e3f5', 0.22, 0.71),
    boot = surface('Boot', '#152039', 0.31),
    tread = surface('Tread', '#3e4755', 0.66)
  const add = (mat, g) => {
    if (style === 'retro' && mat.map) return
    if (style === 'retro' && part !== 'ski' && mat !== tread) {
      if (
        (part.startsWith('arm') || part.startsWith('forearm')) &&
        mat !== rubber &&
        g.attributes.position.count < 65
      )
        return
      mat = rubber
    }
    if (style !== 'modern' && part === 'torso' && mat.map) return
    if (!mat.name) mat.name = part === 'torso' ? 'Emblem' : 'Lacquer'
    if (!mat.vertexColors) g.deleteAttribute('color')
    const mesh = new T.Mesh(g, mat)
    mesh.name = part + '_' + mat.name + '_' + scene.children.length
    scene.add(mesh)
  }
  part = 'ski'
  ski(add, steel, rubber, boot, tread)
  part = 'torso'
  casting(add, rubber, trim, dark)
  part = 'head'
  if (style === 'retro') {
    add(
      rubber,
      cast(
        [
          [-0.167, 0, 0, -0.08],
          [-0.157, 0.069, 0.079, -0.072],
          [-0.124, 0.098, 0.104, -0.064],
          [-0.083, 0.119, 0.137, -0.035],
          [-0.025, 0.135, 0.156, -0.013],
          [0.04, 0.133, 0.153, -0.012],
          [0.089, 0.107, 0.126, -0.01],
          [0.122, 0.072, 0.091, -0.016],
          [0.135, 0, 0, -0.022],
        ],
        32,
        0.86,
      ),
    )
    add(
      rubber,
      cast(
        [
          [-0.067, 0.144, 0.166, 0.015],
          [-0.047, 0.151, 0.179, 0.004],
          [0.018, 0.155, 0.178],
          [0.082, 0.14, 0.157],
          [0.122, 0.106, 0.121],
          [0.145, 0.066, 0.086],
          [0.158, 0, 0],
        ],
        32,
      ),
    )
  } else if (style === 'modern') helmet(add, rubber, trim, dark)
  else {
    const black = surface('Obsidian', '#0e1119', 0.23, 0.08)
    const azure = surface('Earband', '#104087', 0.41)
    const face = surface('Porcelain', '#f19d73', 0.52)
    const cap = style === 'alpine' ? trim : surface('Enamel', '#ef221b', 0.33)
    add(
      face,
      cast(
        [
          [-0.194, 0, 0, -0.12],
          [-0.188, 0.063, 0.068, -0.115],
          [-0.154, 0.103, 0.103, -0.094],
          [-0.115, 0.121, 0.144, -0.066],
          [-0.075, 0.13, 0.156, -0.052],
          [-0.036, 0.139, 0.159, -0.041],
          [0.015, 0.14, 0.145, -0.035],
          [0.067, 0, 0],
        ],
        36,
        0.88,
      ),
    )
    if (style === 'classic')
      add(
        black,
        cast(
          [
            [-0.129, 0, 0],
            [-0.102, 0.105, 0.113],
            [-0.025, 0.13, 0.127],
            [0.047, 0.13, 0.135],
            [0.08, 0, 0],
          ],
          28,
        ),
      )
    if (style !== 'classic') {
      const shell = [
        [-0.056, 0.153, 0.159, 0.017],
        [-0.016, 0.175, 0.187, 0.006],
        [0.03, 0.179, 0.192],
        [0.075, 0.167, 0.186],
        [0.12, 0.144, 0.152],
        [0.148, 0.101, 0.109],
        [0.169, 0.066, 0.071],
        [0.176, 0, 0],
      ]
      add(cap, cast(shell, 48))
      add(
        style === 'alpine' ? black : azure,
        cast(
          [
            [-0.13, 0, 0, 0.034],
            [-0.125, 0.111, 0.116, 0.022],
            [-0.093, 0.151, 0.164, 0.021],
            [-0.061, 0.17, 0.175, 0.015],
            [-0.02, 0.18, 0.189, 0.005],
            [0.009, 0.185, 0.194, 0],
            [0.015, 0.179, 0.194],
          ],
          48,
        ),
      )
      if (style === 'alpine') {
        add(
          black,
          patch(4, 10, (u, v, i, j) => {
            const x = (u - 0.5) * 0.054
            if (j === 5) return [x, 0.179, 0]
            const [y, w, d] = shell[2 + Math.min(j, 10 - j)]
            return [x, y + 0.004, (d * Math.sqrt(1 - (x / w) ** 2) + 0.005) * Math.sign(5 - j)]
          }),
        )
      }
      for (const side of [-1, 1]) {
        const goggles = (r, d, z) =>
          cast(
            [
              [-1, 0],
              [-0.85, 0.6],
              [-0.54, 0.92],
              [0, 1],
              [0.54, 0.92],
              [0.85, 0.6],
              [1, 0],
            ].map(([y, k]) => [-0.032 + y * r, r * 1.32 * k, d * k, z, side * 0.074]),
            24,
            0.8,
          )
        add(black, goggles(0.056, 0.049, -0.183))
        add(surface('SmokedGlass', '#17222c', 0.125, 0.26), goggles(0.043, 0.038, -0.203))
      }
    }
  }
  const result = await new GLTFExporter().parseAsync(scene, { binary: true })
  return Array.from(new Uint8Array(result))
}
