// Metres in model space, then material and base points. The same bounds
// size the visible model and its collider, including the hanging chains.
export const SILL = 0.82
export const LINTEL = 5.9
export const BAY_LENGTH = 3.2
const sizes = {
  banquet: [2.28, 0.91, BAY_LENGTH, 'wood', 95],
  ribbe: [1.12, 0.34, 0.84, 'food', 320],
  julplate: [0.5, 0.14, 0.42, 'ceramic', 55],
  julglass: [0.16, 0.31, 0.16, 'glass', 40],
  jullys: [0.62, 0.54, 0.49, 'metal', 120],
  saus: [0.4, 0.23, 0.26, 'ceramic', 75],
  juletre: [2.46, 4.24, 2.46, 'wood', 720],
  chair: [0.51, 1.06, 0.54, 'wood', 50],
  bench: [0.45, 0.46, 2.38, 'wood', 80],
  waffles: [0.36, 0.23, 0.36, 'food', 45],
  cheese: [0.38, 0.18, 0.29, 'food', 55],
  cake: [0.39, 0.41, 0.39, 'food', 110],
  kettle: [0.48, 0.35, 0.23, 'metal', 70],
  cupstack: [0.29, 0.35, 0.24, 'ceramic', 50],
  thermos: [0.2, 0.45, 0.15, 'metal', 55],
  plates: [0.34, 0.17, 0.34, 'ceramic', 55],
  rosemal: [0.54, 0.55, 0.21, 'ceramic', 85],
  vase: [0.31, 0.47, 0.31, 'ceramic', 90],
  accordion: [0.71, 0.43, 0.29, 'metal', 460],
  fiddle: [0.225, 0.62, 0.13, 'wood', 385],
  radio: [0.52, 0.33, 0.26, 'wood', 320],
  dartboard: [0.64, 0.64, 0.18, 'wood', 690],
  tablegame: [1.95, 1.01, 1.03, 'wood', 390],
  trophy: [0.42, 0.52, 0.3, 'metal', 540],
  cabinet: [1.65, 2.04, 0.62, 'wood', 440],
  barrel: [0.72, 0.91, 0.72, 'wood', 185],
  cookstove: [1.12, 0.92, 0.77, 'metal', 650],
  skis: [0.91, 1.93, 0.32, 'wood', 260],
  sled: [1.38, 0.62, 0.54, 'wood', 185],
  snowman: [1.92, 2.14, 1.08, 'fabric', 360],
  logpile: [1.47, 1.09, 0.61, 'wood', 245],
  lantern: [0.29, 0.53, 0.23, 'glass', 150],
  bell: [1.26, 6.7, 0.96, 'metal', 800],
  clock: [0.75, 2.2, 0.44, 'wood', 490],
  chandelier: [2.08, 5.9, 2.08, 'metal', 650],
  rocker: [0.72, 1.14, 0.92, 'wood', 220],
  sofa: [2.85, 1.02, 1.08, 'fabric', 255],
  ottoman: [0.92, 0.46, 0.72, 'fabric', 95],
  coffeetable: [1.5, 0.44, 0.82, 'wood', 140],
  sideboard: [2.4, 0.92, 0.72, 'wood', 175],
  island: [2.2, 1.23, 1.16, 'wood', 255],
  sink: [1.8, 1.36, 0.78, 'wood', 375],
  basket: [0.9, 0.8, 0.66, 'wood', 95],
  bookcase: [1.7, 2.36, 0.48, 'wood', 355],
  plant: [0.95, 1.18, 0.92, 'ceramic', 165],
  window: [3.2, LINTEL - SILL, 0.09, 'glass', 120],
}

export const OBJECTS = []
function place(zone, kind, x, s, angle = 0, y = 0, support = -1) {
  const [w, h, d, material, points] = sizes[kind]
  const object = { id: OBJECTS.length, kind, x, y, s, w, h, d, angle, material, points, zone, support }
  OBJECTS.push(object)
  return object
}

// Tabletop offsets are in world axes. The support link lets a single
// impact throw the dishes even when the skier misses them directly.
function on(base, kind, dx = 0, ds = 0, angle = 0) {
  // These models include a tap or countertop accessories above the worktop.
  const top = base.kind === 'island' || base.kind === 'sink' ? 0.92 : base.h
  place(base.zone, kind, base.x + dx, base.s + ds, angle, base.y + top, base.id)
}

const turn = Math.PI / 2
const feast = (kind, ...args) => place('feast', kind, ...args)
const kitchen = (kind, ...args) => place('kitchen', kind, ...args)
const games = (kind, ...args) => place('games', kind, ...args)
const finale = (kind, ...args) => place('finale', kind, ...args)

// One long table. The trestles mark fracture joints in the planks.
// Each place belongs to the section directly under it, so a side hit
// can spill a few settings without clearing the entire room.
export const TABLE = []
for (let i = 0; i < 6; i++) {
  const section = feast('banquet', 0, 21.875 + i * BAY_LENGTH)
  TABLE.push(section)
  const flip = i % 2 ? -1 : 1
  on(section, 'ribbe', 0, -0.99, flip * 0.046)
  on(section, 'saus', flip * 0.21, 0.03, flip * 0.2)
  on(section, i === 5 ? 'cake' : 'jullys', -flip * 0.05, 0.85, -0.12 * flip)
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      const shift = Math.sin(i * 9 + side + end * 2)
      const seat = end * 0.8 + 0.082 * shift
      on(section, 'julplate', side * 0.845, seat, -side * turn + 0.09 * shift)
      on(section, 'julglass', side * 0.67, seat + side * 0.47)
      feast('chair', side * (1.61 + 0.09 * shift), section.s + seat, -side * turn + 0.14 * shift)
    }
  }
}
feast('chandelier', 0, 32, 0, 3.5)

// The preparation counter runs along the left wall with the sink under
// the first window. The island faces it across an open working aisle.
on(kitchen('barrel', -4.18, 21.28), 'lantern')
const sink = kitchen('sink', -9.17, 23, turn)
on(sink, 'cupstack', 0.04, -0.69, turn)
const worktop = kitchen('sideboard', -9.2, 25.12, turn)
on(worktop, 'plates', -0.04, -0.75)
on(worktop, 'cheese', 0.08, 0.72, 1.44)
on(kitchen('cookstove', -9.17, 26.9, turn), 'kettle', 0.09, -0.19, 1.48)
const cabinet = kitchen('cabinet', -9.25, 28.31, turn)
on(cabinet, 'rosemal', 0, -0.39, turn)
on(cabinet, 'vase', 0, 0.34)
const island = kitchen('island', -6.16, 24.92, -turn)
on(island, 'waffles', -0.22, -0.65)
on(island, 'plates', 0.26, -0.46)
kitchen('chair', -5.12, 24.47, -1.47)
kitchen('chair', -5.16, 25.51, -1.61)
kitchen('plant', -7.98, 29.36)
const buffet = kitchen('sideboard', -4.82, 29.88)
on(buffet, 'cupstack', -0.81, -0.08)
on(buffet, 'thermos', -0.32, 0.04)
on(buffet, 'vase', 0.8, 0.01)

// Keep the snowman on the snowbank, and the old skis and sled on the
// entry side of the games nook. The dartboard hangs from a timber post.
games('snowman', 4.92, 15.8, -0.3, 0.28)
games('sled', 4.6, 20.44, -0.24)
games('skis', 5.5, 21.36, -0.16)
games('tablegame', 4.63, 24.32, -0.18)
games('bench', 6.93, 24.5)
games('dartboard', 9.6, 26 + 2 / 3, -turn, 1.41)
const prizes = games('sideboard', 4.88, 28.86, -0.12)
on(prizes, 'trophy', -0.57, 0.03, -0.3)
on(prizes, 'radio', 0.69, -0.08, -0.33)
games('plant', 6.77, 28.64)

// The musicians have left their instruments on a bench off to the right.
const music = feast('bench', 4.12, 32.47, turn)
on(music, 'accordion', -0.56, -0.02, 0.13)
on(music, 'fiddle', 0.03, 0.06, -0.14)
on(music, 'lantern', 0.83, 0)
kitchen('sofa', -6.84, 37.84, 1.42)
const tea = kitchen('coffeetable', -5.31, 37.78, 1.42)
on(tea, 'cupstack', -0.07, -0.39)
on(tea, 'plates', 0.06, 0.27)
kitchen('ottoman', -5.2, 36.21, -0.21)
kitchen('basket', -8.28, 36.59, 0.07)
kitchen('plant', -4.68, 34.26, 0.22)
kitchen('clock', -9.22, 34, turn)
games('bookcase', 9.3, 33.08, -turn)
games('bookcase', 9.3, 34.82, -turn)
games('rocker', 4.84, 36.58, -0.55)
games('basket', 5.77, 35.59, -0.5)
games('ottoman', 4.17, 35.57, -0.61)
games('plant', 8.81, 36.47)

// Opposing upholstered sofas flank a low oak table. Leave the sightline
// open to the fire and a clear approach to the bell above the hearth.
finale('sofa', -1.77, 43.64, turn)
finale('sofa', 1.77, 43.64, -turn)
const coffee = finale('coffeetable', 0, 43.64, turn)
on(coffee, 'lantern', 0.07, 0.41)
on(coffee, 'cupstack', -0.07, -0.38)
finale('ottoman', -1.06, 41.47, 0.16)
finale('basket', 2.94, 42.07, -0.27)
finale('plant', 3.58, 45.83, -0.49)
finale('logpile', -3.21, 47.65, 0.13)
finale('juletre', 4.92, 42.69)
finale('bell', 0, 47, 0, 2.7)

// The middle casement swings open. Only the two fixed sidelights break.
kitchen('window', -3.2, 18, 0, SILL)
games('window', 3.2, 18, 0, SILL)
