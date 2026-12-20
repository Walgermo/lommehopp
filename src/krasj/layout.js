// Fjellvik. Keep the collision course and the miniature built from the
// same measurements. Longitudinal position s increases towards world -Z.
export const LENGTH = 360
export const WIDTH = 18
const terraces = [77, 175, 265]
export const HOUSES = []
export const RAMPS = []
export const OBJECTS = []

// Ease over five units into each level shop floor, then back onto snow.
// The integral below and its derivative agree at the edges of the landings.
function fillet(t) {
  if (t <= 0) return 0
  return t < 5 ? (t * t) / 10 : t - 2.5
}
export function height(s) {
  let drop = s
  for (const door of terraces) drop -= fillet(s - door + 5) - fillet(s - door - 19)
  return -0.37 * (drop - fillet(s - 342))
}
const fraction = (t) => Math.min(1, Math.max(0, t / 5))
export function slope(s) {
  let k = 1
  for (const door of terraces) k -= fraction(s - door + 5) - fraction(s - door - 19)
  return -0.37 * (k - fraction(s - 342))
}

// width, height, depth, base points
const sizes = {
  glass: [3.26, 4, 0.12, 120],
  crate: [1.55, 1.38, 1.5, 80],
  table: [2.5, 1.48, 1.7, 160],
  barrel: [1.26, 1.7, 1.26, 115],
  chair: [1, 1.6, 1, 90],
  snowman: [2.4, 3.25, 1.78, 170],
  sign: [2.3, 2.6, 0.42, 95],
  sled: [1.42, 0.83, 2.7, 100],
  cake: [1.92, 2.38, 1.9, 245],
  rack: [2.66, 2.7, 1.1, 190],
  tower: [2.9, 4.1, 2, 260],
  bell: [4, 5.9, 2.4, 500],
}
function prop(kind, x, s, group = 0) {
  const [w, h, d, points] = sizes[kind]
  OBJECTS.push({ id: OBJECTS.length, x, s, base: height(s), w, h, d, points, group, kind })
}
let nextGroup = 0
function row(x, s, ...items) {
  const group = ++nextGroup
  for (let i = 0; i < items.length; i++) {
    if (items[i]) prop(items[i], x + 3.25 * (i - 1), s + (i === 1 ? 0 : 0.55), group)
  }
}
function ramp(x, s) {
  RAMPS.push({ x, s, d: 6, w: 6, h: 1.4 })
}
function house(x, s, kind, name) {
  HOUSES.push({ x, s, w: 10, d: 19, h: 6, kind, name })
  for (const depth of [0, 19]) {
    for (const dx of [-3.28, 0, 3.28]) prop('glass', x + dx, s + depth)
  }
  if (kind === 'shop') {
    row(x, s + 4, 'sled', 'rack', 'sled')
    row(x, s + 9, 'barrel', 'tower', 'barrel')
    row(x, s + 14, 'rack', 'sled', 'rack')
  } else if (kind === 'lodge' || kind === 'hotel') {
    row(x, s + 5, 'chair', 'table', 'chair')
    row(x, s + 10, 'table', 'barrel', 'table')
    row(x, s + 15, 'chair', 'rack', 'chair')
  } else {
    row(x, s + 4, 'chair', 'cake', 'chair')
    row(x, s + 9, 'table', 'chair', 'table')
    row(x, s + 14, 'barrel', 'cake', 'crate')
  }
}

// First turn. The flat centre lane introduces punch-through at the inn.
// A jump to the right clears the veranda and sets up a cake cascade.
prop('snowman', 0, 22)
row(-7, 27, 'barrel', 'crate', 'barrel')
prop('sled', 7, 30)
row(0, 41, 'chair', 'table', 'chair')
row(11, 49, 'crate', 'tower', 'barrel')
prop('sign', -11, 53)
// Bridge the gap to the market so the outdoor line can sustain a
// combo like the glass and furniture in the other two lanes.
row(-11, 66, 'crate', 'tower', 'crate')
ramp(11, 69)
house(0, 77, 'lodge', 'FJELLSTUA')
house(11, 77, 'cafe', 'KAFÉ SOL')
row(-11, 78, 'snowman', 'rack', 'sled')
row(-11, 86, 'crate', 'tower', 'crate')
row(-11, 95, 'barrel', 'barrel', 'barrel')

// Market switchback. Steer between the terraces for different cascades.
row(6, 112, 'crate', 'barrel', 'crate')
row(-9, 121, 'sled', 'snowman', 'rack')
prop('sign', 11, 134)
row(-2, 144, 'barrel', 'tower', 'barrel')
row(11, 155, 'table', 'cake', 'table')
ramp(-11, 167)
house(-11, 175, 'shop', 'SKISPORT')
house(0, 175, 'bakery', 'BAKERI')
row(11, 178, 'barrel', 'tower', 'barrel')
row(11, 185, 'snowman', 'sled', 'snowman')
row(11, 192, 'crate', 'rack', 'crate')

// Lower square. Alternate the tall and low targets before the last leap.
row(-6, 209, 'chair', 'table', 'chair')
row(9, 216, 'sled', 'rack', 'sled')
row(0, 231, 'barrel', 'snowman', 'barrel')
row(-11, 245, 'table', 'cake', 'table')
prop('sign', 12, 250)
ramp(0, 257)
house(-11, 265, 'cafe', 'VAFLER')
house(11, 265, 'hotel', 'GRAND')
row(0, 265, 'crate', 'tower', 'crate')
row(0, 274, 'snowman', 'sled', 'snowman')
row(0, 283, 'barrel', 'rack', 'barrel')

// Open plaza funnels to the bell. Wide entries still have a chance to
// bank a chain but must cross back to the middle for the big payout.
row(9, 296, 'table', 'chair', 'cake')
row(-9, 302, 'crate', 'tower', 'barrel')
row(0, 317, 'sled', 'snowman', 'sled')
row(-6, 330, 'barrel', 'crate', 'barrel')
row(6, 330, 'crate', 'barrel', 'crate')
row(0, 349, 'tower', 'bell', 'tower')
OBJECTS.sort((a, b) => a.s - b.s)
OBJECTS.forEach((item, id) => {
  item.id = id
})
