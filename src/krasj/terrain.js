// Distances in metres. s runs downhill, x is skier's right, y is elevation.
// The mesh, skier, props and camera all use this same surface. The café lip
// is a separate obstacle, rather than displacement baked into the snow.
export const LENGTH = 360
export const WIDTH = 28
export const SEA_LEVEL = -101.4

export const HOUSES = [
  { kind: 'cafe', name: 'KAFÉ SOL', x: 18, s: 92, w: 10, d: 16, h: 6, lift: 1.7 },
  { kind: 'lodge', name: 'FJELLSTUA', x: -10, s: 169, w: 10, d: 14, h: 6, lift: 0.5 },
  { kind: 'hotel', name: 'GRAND', x: 15, s: 232, w: 12, d: 21, h: 6, lift: 1.2 },
]

const { min, max, abs, sin, cos } = Math
const clamp01 = (t) => max(0, min(1, t))
function smooth(t) {
  const k = clamp01(t)
  return k * k * (3 - 2 * k)
}

// Round each corner of the survey lines with a short quadratic fillet.
// This keeps the creek channel and the moving tree line tangent-continuous.
function survey(stations, radius = 7) {
  const first = stations[0][1]
  const bends = []
  let prior = 0
  for (let i = 0; i < stations.length; i++) {
    const [s, x] = stations[i]
    const next = stations[i + 1]
    const rate = next ? (next[1] - x) / (next[0] - s) : 0
    bends.push({ s, x, prior, rate })
    prior = rate
  }
  return (s) => {
    if (s <= bends[0].s - radius) return first
    for (const bend of bends) {
      const ds = s - bend.s
      if (ds > radius) continue
      const t = max(0, ds + radius)
      return bend.x + ds * bend.prior + ((bend.rate - bend.prior) * t * t) / (4 * radius)
    }
    return bends[bends.length - 1].x
  }
}

const left = survey([
  [0, -7],
  [34, -10],
  [80, -23],
  [118, -27],
  [151, -21],
  [190, -18],
  [241, -26],
  [268, -23],
  [308, -14],
  [345, -21],
])
const right = survey([
  [0, 7],
  [36, 16],
  [87, 28],
  [119, 27],
  [162, 16],
  [189, 14],
  [226, 25],
  [253, 26],
  [306, 15],
  [337, 18],
])
export function bounds(s) {
  return { left: left(s), right: right(s) }
}

const west = survey([
  [0, 0],
  [34, 3],
  [80, -10],
  [118, -18],
  [143, -12],
  [184, 0],
  [212, -8],
  [241, -15],
  [258, -14],
  [308, 0],
  [344, -10],
])
const east = survey([
  [0, 0],
  [34, 3],
  [72, 14],
  [95, 18],
  [122, 17],
  [150, 10],
  [184, 0],
  [217, 10],
  [238, 15],
  [258, 14],
  [308, 0],
  [344, 11],
])
export function routeX(s, side) {
  return side < 0 ? west(s) : east(s)
}

export function creek(s, x) {
  if (s < 52 || s > 162) return 0
  const bank = abs(x - west(s)) - 3.6 - 0.62 * sin(0.21 * s)
  return smooth((s - 52) / 21) * smooth((162 - s) / 26) * smooth(1 - bank / 1.8)
}

// Integral of a linearly increasing grade. The whole valley eases toward
// each settlement, but only the foundations actually level out.
function blend(t, width) {
  if (t < 0) return 0
  return t < width ? (t * t) / (2 * width) : t - width * 0.5
}
const turn = 16
const ease = 0.65
const drop = 101
const beach = 312
const runout = 32
const terraced = HOUSES.reduce((total, house) => total + house.d + turn, 0)
const grade = drop / (beach + runout / 2 - ease * terraced)
function terrace(s, x, { s: door, d: depth, x: center, w, lift }) {
  const t = s - door
  const level = blend(t + turn, turn) - blend(t - depth, turn)
  const across = abs(x - center) - w * 0.5 - 0.55
  const shared = grade * ease * level
  if (across >= 11 || t < -33 || t > depth + 33) return shared
  const weight = smooth(1 - across / 11) * smooth((t + 33) / 23) * smooth((depth + 33 - t) / 23)
  return shared + weight * (lift + grade * (1 - ease) * (level - (turn + depth) / 2))
}

export function height(s, x = 0) {
  let y = -grade * (s - blend(s - beach, runout))
  for (const house of HOUSES) y += terrace(s, x, house)
  // Crown the opening ridge just off centre. Its edges lower and widen
  // before the first fork, offering a view into the creek.
  if (s > 0 && s < 56) {
    const crown = smooth(s / 21) * smooth((56 - s) / 28)
    y -= crown * 0.95 * smooth(abs(x - 2) / 14)
  }
  if (s > 37 && s < 162) {
    const bowl = smooth((s - 37) / 45) * smooth((162 - s) / 39)
    const dx = x - west(s)
    const channel = smooth(1 - abs(dx) / 11)
    const spine = smooth(1 - abs(x - 1.5) / 9)
    y += bowl * (1.36 * spine - 3.15 * channel)
  }
  if (s > 191 && s < 306) {
    const saddle = smooth((s - 191) / 39) * smooth((306 - s) / 49)
    y += saddle * (2.3 * smooth(1 - abs(x + 1) / 9) - 1.35 * smooth(1 - abs(x - west(s)) / 11))
  }
  // A shallow lip parts the last two lines below the merge. The ice
  // beyond it settles at a common elevation beneath the pier and bell.
  if (s > 294 && s < 340) {
    y += 0.74 * smooth((s - 294) / 21) * smooth((340 - s) / 21) * smooth(1 - abs(x + 1) / 11)
  }
  const edge = x < 0 ? left(s) - x : x - right(s)
  if (edge <= 0 && s <= 365) return y

  // Wooded valley shoulders, receding into the fjord past the finish.
  const bank = 0.18 + 0.11 * sin(0.04 * s + 0.06 * x)
  const rise = smooth(edge / 6) * (0.46 + edge * bank + 0.23 * cos(0.76 * x + 0.44 * s))
  const shore = smooth((s - 365) / (2 + max(0, edge)))
  const inlet = x > 0 ? smooth((s - 311) / 29) * smooth(edge / 2) : 0
  return y + rise - max(shore, inlet) * (rise + 1.8)
}

// Symmetric differences give the same gradient to the camera, contact
// solver and terrain-aligned objects, including at overlapping banks.
const epsilon = 0.035
export function slope(s, x = 0) {
  return (height(s + epsilon, x) - height(s - epsilon, x)) / (2 * epsilon)
}
export function crossSlope(s, x = 0) {
  return (height(s, x + epsilon) - height(s, x - epsilon)) / (2 * epsilon)
}
