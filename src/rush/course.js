// All distances in metres. The server and the renderer sample this same mountain.
// No terrain state depends on the viewer, order of traversal or current player.
const { abs, sin, cos, max, min, imul } = Math
const length = 1050
const width = 65
function smooth(t) {
  t = max(0, min(1, t))
  return t * t * (3 - 2 * t)
}

// Positive part with a 100 m transition between grades. A convex release leads into a 35° face,
// the forest has a gentler slope and the last 50 m taper into the waterfront.
const shoulder = (d) => (d < -50 ? 0 : d > 50 ? d : (50 + d) ** 2 / 200)
const profile = (s) =>
  4 + 0.26 * (length - s) + 0.25 * shoulder(800 - s) + 0.19 * shoulder(600 - s) + 11 * (1 - Math.tanh(s / 54))

export function createCourse(seed) {
  let state = imul(seed, 0x9e3779b1) >>> 0
  const random = () => (state = (imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
  const a = random() * 2 * Math.PI,
    b = random() * 2 * Math.PI
  const sign = random() < 0.5 ? -1 : 1
  // A clear but meandering line, excluded from prop placement and large drops.
  // There are no gates. Riding the shorter line across each bend is a gamble.
  const line = (s) => smooth((s - 45) / 145) * (10 * sin(s / 78 + a) + 3 * sin(s / 123 + b))
  // Along the swale, wind has scoured the snow to blue ice between bends.
  // Leave the apex grippy so a skier can set an edge for the next crossing.
  const channel = (s) => smooth((s - 120) / 90) * smooth((1000 - s) / 70)
  const drift1 = 420 + 18 * sin(a)
  const drift2 = 755 + 14 * cos(b)
  function shelter(x, s) {
    if (s <= 120 || s >= 1000) return 0
    return channel(s) * smooth((7 - abs(x - line(s))) / 4)
  }
  const drops = Array.from({ length: 5 }, (_, i) => {
    const s = 107 + 107 * i + 20 * random()
    const side = sign * (i % 2 ? -1 : 1)
    return {
      x: side * (38 + random() * 7),
      s,
      w: 14 + random() * 4,
      h: 3.5 + random() * 3,
      strike: side * (0.1 + random() * 0.19),
    }
  })
  const docks = [-27, 0, 27].map((x) => ({ x, s: 1030, w: 6, end: length }))
  // This half-metre polyline is both the edge of the ice mesh and the
  // collision boundary. Narrow leads offer shorter routes to open water.
  const rim = Array.from({ length: 401 }, (_, i) => {
    const x = i * 0.5 - 100
    const inlet = abs(x) - 14 - 2.8 * sin(0.19 * x + a)
    const ledge =
      26 + 4 * cos(0.21 * x + b) + 3 * sin(0.56 * x + a) + 1.3 * cos(x * 1.65 + b) + 0.55 * sin(4.62 * x + a)
    const span = ledge - (ledge - 5) * smooth(1 - abs(inlet) / 7)
    return length + span * smooth((100 - abs(x)) / 35)
  })
  function iceEdge(x) {
    const i = max(0, min(400, x * 2 + 200)),
      j = Math.floor(i)
    return rim[j] + (i - j) * (rim[min(400, j + 1)] - rim[j])
  }
  const ramps = []
  function height(x, s) {
    if (s > length) return 4 - 7 * smooth(s - length)
    const shore = smooth((length - s) / 60)
    const snow = smooth((s - 6) / 40) * smooth((1030 - s) / 60)
    const swell =
      2.7 * sin(0.028 * x + 0.024 * s + a) +
      1.8 * cos(0.07 * x - 0.037 * s + b)
    const rolls =
      1.1 * sin(0.116 * s + 0.043 * x + a) +
      0.34 * cos(0.17 * x - 0.14 * s + b) +
      1.42 * sin(0.047 * s + 0.83 * cos(0.088 * x + a)) +
      0.068 * cos(0.28 * s - 0.17 * x + a) * sin(0.34 * x - 0.09 * s)
    const flank = smooth((abs(x) - 55) / 55)
    const outcrop =
      21 +
      11 * cos(0.08 * x + 0.013 * s + b) +
      7 * sin(0.175 * x - 0.026 * s + a) +
      3.6 * sin(0.42 * x + 0.06 * s)
    let y = profile(s) + shore * flank * outcrop + snow * (swell + rolls) * (1 - 0.79 * smooth((s - 585) / 230))
    if (s > 120 && s < 1000) {
      const bank = smooth((15 - abs(x - line(s))) / 10)
      y -= channel(s) * bank * (1.5 + 0.56 * rolls * smooth((755 - s) / 170))
    }
    if (s < 600) {
      // Long windward shoulder, abrupt lee face. Taper at either end for a bypass.
      for (const d of drops) {
        const dx = x - d.x
        if (abs(dx) >= d.w || abs(s - d.s) > 46) continue
        const t = s - d.s + dx * d.strike + 0.6 * sin(0.36 * dx + a)
        y += d.h * smooth(1 - abs(dx) / d.w) * smooth((t + 38) / 35) * smooth((2 - t) / 4)
      }
    } else if (s >= 780 && s < 980) {
      for (const r of ramps) {
        const t = s - r.s
        if (t < -13 || t > 2) continue
        y += 3.4 * smooth((r.r + 1 - abs(x - r.x)) / 2) * smooth((t + 13) / 13) * smooth((2 - t) / 2)
      }
    } else if (s >= 1030) {
      const t = (s - 1030) / 20
      for (const d of docks) y -= 9 * t * t * (1 - t) * smooth((d.w / 2 + 2 - abs(x - d.x)) / 2)
    }
    return y
  }
  function surface(x, s) {
    if (s < 50 || s > length) return 'snow'
    if (s >= 1030 && docks.some((d) => abs(x - d.x) <= d.w / 2)) return 'dock'
    const wind = sin(0.085 * x - 0.031 * s + a) + 0.56 * cos(0.15 * x + 0.085 * s + b)
    if (s > 135 && s < 990) {
      const distance = abs(x - line(s))
      // Snow tongues interrupt the fast line. Either shoulder can be taken
      // at speed, or a skier can risk a jump over the narrowest section.
      if (distance < 3 && (abs(s - drift1) < 12 - distance || abs(s - drift2) < 9 - distance))
        return 'powder'
      const arc = 6.4 - 14 * abs(sin(s / 78 + a)) ** 8 + 0.45 * wind
      if (distance < arc * channel(s)) return 'ice'
      if (distance < 8 + 0.55 * wind) return 'snow'
      if (distance < 24 && wind > -0.65) return 'powder'
    }
    if (s > 350 && s < 600 && wind > -0.2) return 'powder'
    if (wind > 1.09 && s < 800) return 'powder'
    if (wind < -1.03 || (s > 60 && s < 550 && abs(x - 33 * sign * sin(s * 0.012 + b)) < 4)) return 'ice'
    return 'snow'
  }

  const obstacles = []
  function place(type, x, s, r, h, gap = 2) {
    if (abs(x) + r > width || abs(x - line(s)) < r + 9) return
    if (obstacles.some((o) => Math.hypot(x - o.x, s - o.s) < o.r + r + gap)) return
    obstacles.push({ type, x, s, r, h })
  }
  // Keep the landing zone beyond each lip clear. Cluster rocks toward the
  // exposed ends of each rib, where wind has scoured away most of the snow.
  for (let i = 0; i < 32; i++) {
    const at = 85 + i * 15 + random() * 12
    const centre = (random() - 0.5) * 121
    for (let k = 0; k < 3; k++) {
      const x = centre + random() * 13 - 6,
        s = at + random() * 7,
        r = 0.55 + random() * (k ? 0.9 : 2)
      if (drops.some((d) => abs(x - d.x) < d.w + 4 && s > d.s - 31 && s < d.s + 45)) continue
      place('rock', x, s, r, r * (0.64 + 0.62 * random()), 0.65)
    }
  }
  for (let i = 0; i < 38; i++) {
    const x0 = random() * 124 - 62,
      s0 = 605 + random() * 180
    for (let j = 0; j < 5; j++) {
      const h = 4 + random() * 6
      place('pine', x0 + random() * 22 - 11, s0 + random() * 15, h * 0.05, h, 3)
    }
  }
  for (let i = 0; i < 5; i++) {
    const s = 817 + 36 * i
    for (const side of [-1, 1]) {
      const x = side * (31 + random() * 18),
        at = s + random() * 8
      const r = 4.5 + random(),
        h = 5.5 + random() * 0.5
      place('cabin', x, at, r, h)
      if ((i % 2 ? 1 : -1) * sign === side) ramps.push({ x, s: at - r - 3, r })
      else place('wood', x, at - r - 5, 2, 1.25)
      place('fence', x + side * 12, at + 5, 3.6, 1.1)
      place('pine', x - side * 10, at + 10, 0.35, 7)
    }
  }
  const roof = (o, s) => height(o.x, o.s) + o.h - 0.5 * abs(s - o.s)
  obstacles.sort((left, right) => left.s - right.s)
  return {
    seed,
    length,
    width,
    height,
    surface,
    roof,
    obstacles,
    drops,
    docks,
    iceEdge,
    iceY: 0.19,
    line,
    shelter,
  }
}
