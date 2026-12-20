import { makeWorkshop } from './workbench.js'
import { raceSections } from './sections.js'

// All distances in shared ski units (8 cm). The server and the renderer sample this same mountain.
// No terrain state depends on the viewer, order of traversal or current player.
const { abs, sin, cos, max, min, imul } = Math
const length = 1050
const width = 65
function smooth(t) {
  t = max(0, min(1, t))
  return t * t * (3 - 2 * t)
}

// Positive part with a 100-unit transition between grades. A convex release leads into a 35° face,
// the forest has a gentler slope and the last 50 m taper into the waterfront.
const shoulder = (d) => (d < -50 ? 0 : d > 50 ? d : (50 + d) ** 2 / 200)
const profile = (s) =>
  4 + 0.26 * (length - s) + 0.25 * shoulder(800 - s) + 0.19 * shoulder(600 - s) + 11 * (1 - Math.tanh(s / 54))

// Old captured reels and pre-upgrade room servers use the original fixed layout.
// Derive section choices separately so the mountain and the obstacle RNG stay stable.
export function createCourse(seed, layout = 2) {
  const pattern = layout === 1 ? 0 : Math.imul(seed, 0x9e3779b1) >>> 24
  let state = imul(seed, 0x9e3779b1) >>> 0
  const random = () => (state = (imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
  const a = random() * 2 * Math.PI,
    b = random() * 2 * Math.PI
  const sign = random() < 0.5 ? -1 : 1
  // A clear but meandering line, excluded from prop placement and large drops.
  // Every speed gate is optional. Cutting across bends trades speed for distance.
  const line = (s) => smooth((s - 45) / 145) * (10 * sin(s / 78 + a) + 3 * sin(s / 123 + b))
  const sections = raceSections(line, a, sign, pattern)
  // Cut a straight chute past each pair of spools. Start on the inside of
  // the upper bend and favour a shorter approach past the lower rolling pin.
  const glades = sections.filter(o => o.kind === 'buoys').map(({ s }, i) => {
    const turn = Math.sign(line(s + (i ? -90 : 80)) - line(s)) || sign
    // Don't make the first turn reach out across a cliff face.
    const side = !i && turn * line(s) > 4 ? -turn : turn
    const entry = s - 12, exit = s + 12
    let edge = -Infinity
    for (let at = entry; at <= exit; at++) edge = max(edge, side * line(at))
    const start = s - (i ? 95 : 114)
    return { covered: i === 1, side, x: side * (edge + 15.8), s, entry, exit, start, startX: line(start), halfWidth: 5.6 }
  })
  function fork(x, s, centre) {
    const g = glades[s < 400 ? 0 : 1]
    if (s < g.s - 120 || s > g.s + 110) return 0
    const d = (x - centre) * g.side
    if (d <= 4) return 0
    return smooth((s - g.s + 120) / 35) * smooth((g.s + 110 - s) / 32) *
      smooth((d - 4) / 2) * smooth((10 - (x - g.x) * g.side) / 5)
  }
  function crossing(side, s) {
    return glades.some(g => g.side === side && s > g.start && s < g.s + 86 &&
      (s < g.entry + 1 || s > g.exit - 1))
  }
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
  // This half-unit polyline is both the edge of the ice mesh and the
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
  const rest = 422 + Math.floor(11 * (1 + sin(a)))
  let picnic
  // Match the sculpted wall to the deep-snow drag. The cut at the picnic
  // keeps the rolling fruit on its existing slope.
  function bankDepth(x, s, centre = line(s), branch = fork(x, s, centre)) {
    const edge = abs(x - centre)
    if (edge <= 6.9 || edge >= 17 || s <= 23 || s >= 1010 || branch >= 1) return 0
    const side = Math.sign(x - centre)
    const ridge = edge - 0.42 * sin(0.14 * s + a * side) - 0.23 * cos(0.43 * s + side)
    const cut = smooth((s - 23) / 26) * smooth((1010 - s) / 38)
    const drift = 0.24 + 0.76 * smooth((0.88 + cos(0.049 * s - 3.35 + side * 0.75)) / 0.94)
    return (
      smooth((abs(s - rest - 11) - 23) / 9) *
      cut *
      (1 - branch) *
      drift *
      smooth((ridge - 7.6) / 3.4) *
      smooth((17 - edge) / 5)
    )
  }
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
    // Groom the racing corridor. At race pace the short rolls otherwise
    // launch the plate just as a player needs to set up the next turn.
    const centre = line(s), edge = abs(x - centre)
    const branch = fork(x, s, centre)
    const grooming = smooth((s - 40) / 66) * smooth((1030 - s) / 70) * smooth((21 - edge) / 14)
    const relief = swell + rolls * (1 - 0.86 * max(grooming, branch))
    let y = profile(s) + shore * flank * outcrop + snow * relief * (1 - 0.79 * smooth((s - 585) / 230))
    if (s > 120 && s < 1000) {
      const bank = smooth((15 - edge) / 10)
      y -= channel(s) * max(branch, bank) * 1.5
    }
    // Shovel ridges are part of the support surface, including the outside
    // return slope. Leave breaks between them for overtakes and the side drops.
    if (edge > 6 && edge < 21 && s > 23 && s < 1010) {
      const side = Math.sign(x - centre)
      y += bankDepth(x, s, centre, branch) * (0.84 + 0.16 * sin(0.51 * s + side))
      const ridge = edge - 6.9 - 0.85 * sin(0.075 * s + a * side)
      const cut = smooth((s - 23) / 26) * smooth((1010 - s) / 38)
      const drift = smooth((0.88 + cos(0.049 * s - 3.35 + side * 0.75)) / 0.94)
      y += (1 - branch) * cut * drift * smooth(ridge / 5) * smooth((21 - edge) / 8) *
        (2.5 + 0.45 * sin(0.18 * s + side) + 0.14 * sin(0.47 * s + x))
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
    // Cut the rest stop into the shoulder. Keep the central run intact.
    if (picnic && s > picnic.s - 8 && s < picnic.s + 34) {
      const dx = (x - picnic.x) * picnic.side
      const ds = s - picnic.s
      // A shallow dug-out, with a wind lip around the back of the wool blanket.
      // Round the downhill corner away from the course so fruit can roll off the board.
      const shoulder = smooth((dx + 2.6) / 3.9)
      const end = 2 + 13 * shoulder
      const rim = smooth((ds - 13.7) / 3) * (1.3 + 0.28 * sin(dx * 0.88))
      const packed = picnic.y - 0.28 + shoulder * (0.16 + rim)
      y += (packed - y) * smooth((dx + 5) / 3.2) * smooth((32 - dx) / 13)
        * smooth((ds + 8) / 6) * smooth((end + 10 + 9 * shoulder - ds) / (10 + 9 * shoulder))
    }
    return y
  }
  // Above the next gate, on the inside of the bend. No change to the
  // obstacle random stream when the family changes sides.
  const side = line(rest + 20) < line(rest) ? -1 : 1
  const x = line(rest) + 11 * side
  picnic = { x, s: rest, side, y: height(x, rest) + 0.28, at: 0 }
  function surface(x, s) {
    if (s < 50 || s > length) return 'snow'
    if (s >= 1030 && docks.some((d) => abs(x - d.x) <= d.w / 2)) return 'dock'
    const centre = line(s)
    const g = glades[s < 400 ? 0 : 1]
    const branch = fork(x, s, centre)
    if (branch > 0.35) {
      return s >= g.entry && s <= g.exit && abs(x - g.x) <= 4 ? 'ice' : 'snow'
    }
    if (bankDepth(x, s, centre, branch) > 0.08) return 'powder'
    const wind = sin(0.085 * x - 0.031 * s + a) + 0.56 * cos(0.15 * x + 0.085 * s + b)
    if (s > 135 && s < 990) {
      const distance = abs(x - centre)
      // Snow tongues interrupt the fast line. Either shoulder can be taken
      // at speed, or a skier can risk a jump over the narrowest section.
      if (distance < 3 && (abs(s - drift1) < 12 - distance || abs(s - drift2) < 9 - distance))
        return 'powder'
      const arc = 6.4 - 14 * abs(sin(s / 78 + a)) ** 8 + 0.45 * wind
      // Keep a grippy shoulder between the racing line and the trees.
      if (s >= g.entry - 32 && s < g.entry && distance > 2.5 && distance < 7 && (x - centre) * g.side > 0)
        return 'snow'
      if (distance < arc * channel(s)) return 'ice'
      if (distance < 8 + 0.55 * wind) return 'snow'
      if (distance < 24 && wind > -0.65) return 'powder'
    }
    if (s > 350 && s < 600 && wind > -0.2) return 'powder'
    // Pack the first gate through the start of the fork so the initial
    // turn doesn't trigger a slide before the painted line appears.
    if (wind > 1.09 && s < 800) {
      if (s > sections[0].s - 10 && s < 135) {
        const t = smooth((s - g.start) / (g.entry - 8 - g.start))
        if (abs(x - (g.startX + (g.x - g.startX) * t)) < 3.85) return 'snow'
      }
      return 'powder'
    }
    if (wind < -1.03 || (s > 60 && s < 550 && abs(x - 33 * sign * sin(s * 0.012 + b)) < 4)) return 'ice'
    return 'snow'
  }

  const obstacles = []
  function place(type, x, s, r, h, gap = 2) {
    if (s > rest - 10 - r && s < rest + 26 + r &&
        (x - picnic.x) * side > -6 - r && (x - picnic.x) * side < 20 + r) return
    if (abs(x) + r > width || abs(x - line(s)) < r + 9) return
    if (obstacles.some((o) => Math.hypot(x - o.x, s - o.s) < o.r + r + gap)) return
    obstacles.push({ type, x, s, r, h })
  }
  // Paired trunks double as tie points for the strings of lights. Keep
  // procedural clutter off the forks without advancing the mountain RNG.
  for (const g of glades) {
    for (let s = g.entry; s <= g.exit; s += 8) {
      for (const side of [-1, 1]) {
        const h = 18 + 5 * sin(s * 0.49 + side)
        const x = g.x + side * g.halfWidth
        // Squared pine uprights use the same solid trunk contacts.
        if (g.covered) obstacles.push({ type: 'pine', bridge: true, x, s, r: .34, h: 6 })
        else place('pine', x, s, h * 0.05, h)
      }
      place('pine', g.x + g.side * (11 + sin(s)), s + 4, 1.2, 24 + 4 * cos(s))
    }
  }
  // A 40 cm vacuum flask and 12 cm enamel mug on the first snowbank.
  // The renderer and ski contacts use the same dimensions and snow anchors.
  place('flask', line(68) + 10.7, 68, 0.81, 5, 0.2)
  place('mug', line(65) + 9.95, 65, 0.92, 1.5, 0.2)
  function scatter(type, x, s, r, h, gap) {
    if (!fork(x, s, line(s))) place(type, x, s, r, h, gap)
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
      scatter('rock', x, s, r, r * (0.64 + 0.62 * random()), 0.65)
    }
  }
  for (let i = 0; i < 38; i++) {
    const x0 = random() * 124 - 62,
      s0 = 605 + random() * 180
    for (let j = 0; j < 5; j++) {
      const h = 4 + random() * 6
      scatter('pine', x0 + random() * 22 - 11, s0 + random() * 15, h * 0.05, h, 3)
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
  // Approach the village in staggered pockets. Keep the central racing
  // line and the exits from the forest clear, even on a mirrored hill.
  for (const [s, side] of [[804, sign], [911, -sign]]) {
    const x = line(s) + side * 15
    place('cabin', x, s, 3.6, 5.2)
    place('fence', x + 1.5 * side, s - 8, 3.2, 1.1)
    place('pine', x - 3 * side, s + 8, .47, 10)
    place('pine', x + 5 * side, s - 4, .35, 7)
  }
  // A low timber rail on the uphill lip keeps racers off the blanket.
  obstacles.push({ type: 'fence', x: picnic.x + 10 * picnic.side, s: picnic.s - 1.96, r: 8, h: 1.32 })
  const roof = (o, s) => height(o.x, o.s) + o.h - 0.5 * abs(s - o.s)
  obstacles.sort((left, right) => left.s - right.s)
  return {
    seed,
    layout,
    picnic,
    decks: makeWorkshop(line, height, pattern),
    sections,
    glades,
    crossing,
    bankDepth,
    release: 20,
    tailwind: 8,
    length,
    width,
    height,
    surface,
    roof,
    obstacles,
    drops,
    ramps,
    docks,
    iceEdge,
    iceY: 0.19,
    line,
    shelter,
  }
}
