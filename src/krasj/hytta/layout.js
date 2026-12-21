import { expanded } from './profile.js'

// Metres in model space, then material and base points. The same bounds
// size the visible model and its collider, including the hanging chains.
export const SILL = 0.82
export const LINTEL = 5.9
export const BAY_LENGTH = 3.2
const sizes = {
  kransekake: [0.308, 0.332, 0.308, 'food', 160],
  pepperkakehus: [0.222, 0.19, 0.215, 'food', 135],
  julebrus: [0.064, 0.211, 0.064, 'glass', 25],
  bruskasse: [0.338, 0.212, 0.28, 'wood', 65],
  kaffe: [0.144, 0.079, 0.144, 'ceramic', 25],
  nisse: [0.098, 0.234, 0.109, 'wood', 85],
  kule: [0.084, 0.089, 0.084, 'glass', 18],
  serinakake: [0.046, 0.015, 0.044, 'food', 5],
  banquet: [2.28, 0.8, BAY_LENGTH, 'wood', 95],
  ribbe: [0.72, 0.31, 0.52, 'food', 320],
  julplate: [0.28, 0.082, 0.28, 'ceramic', 55],
  julglass: [0.092, 0.195, 0.092, 'glass', 40],
  jullys: [0.42, 0.39, 0.34, 'metal', 120],
  saus: [0.25, 0.125, 0.145, 'ceramic', 75],
  fork: [0.026, 0.016, 0.195, 'metal', 15],
  knife: [0.021, 0.012, 0.218, 'metal', 15],
  napkin: [0.098, 0.035, 0.19, 'fabric', 10],
  satsuma: [0.071, 0.069, 0.073, 'food', 25],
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
  television: [2.96, 2.28, 0.66, 'glass', 660],
  floorlamp: [0.65, 2.13, 0.65, 'metal', 175],
  gaver: [1.36, 0.82, 0.84, 'fabric', 240],
  pakke: [0.67, 0.6, 0.65, 'fabric', 115],
  window: [3.2, LINTEL - SILL, 0.09, 'glass', 120],
  // A wooden crate of rockets and cakes left over from New Year.
  fyrverkeri: [0.58, 0.42, 0.44, 'wood', 480],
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
const seatShift = (i, side, end) => Math.sin(i * 9 + side + end * 2)
const seatOffset = (end, shift) => end * 0.8 + 0.082 * shift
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
      const shift = seatShift(i, side, end)
      const seat = seatOffset(end, shift)
      on(section, 'julplate', side * 0.845, seat, -side * turn + 0.09 * shift)
      on(section, 'julglass', side * 0.64, seat + side * 0.14)
      on(section, 'fork', side * 0.855, seat - side * 0.18, -side * turn + shift * 0.025)
      on(section, 'knife', side * 0.855, seat + side * 0.18, -side * turn)
      on(section, 'napkin', side * 0.849, seat - side * 0.29, -side * turn - shift * 0.1)
      on(section, 'satsuma', side * (0.55 + shift * 0.035), seat - side * 0.12, shift)
      feast('chair', side * (1.61 + 0.09 * shift), section.s + seat, -side * turn + 0.14 * shift)
    }
  }
}
feast('chandelier', 0, 32, 0, 3.5)

// The right-hand work triangle sits under the windows. Turn the return
// across the end of the counter, with two stools on its dining side.
on(kitchen('barrel', 4.18, 21.28), 'lantern')
const sink = kitchen('sink', 9.17, 23, -turn)
on(sink, 'cupstack', -0.04, -0.69, -turn)
const worktop = kitchen('sideboard', 9.2, 25.12, -turn)
on(worktop, 'plates', 0.04, -0.75)
on(worktop, 'cheese', -0.08, 0.72, -1.44)
on(kitchen('cookstove', 9.17, 26.9, -turn), 'kettle', -0.09, -0.19, -1.48)
const cabinet = kitchen('cabinet', 9.25, 28.31, -turn)
on(cabinet, 'rosemal', 0, -0.39, -turn)
on(cabinet, 'vase', 0, 0.34)
const island = kitchen('island', 6.46, 25.15, turn)
on(island, 'waffles', 0.22, -0.65)
on(island, 'plates', -0.26, -0.46)
kitchen('chair', 5.42, 24.68, 1.46)
kitchen('chair', 5.37, 25.62, 1.63)
const buffet = kitchen('sideboard', 8.28, 29.65)
on(buffet, 'cupstack', -0.81, -0.08)
on(buffet, 'thermos', -0.32, 0.04)
on(buffet, 'vase', 0.8, 0.01)

// Stow the skis along the entry wall. The games table and dartboard
// share the first bay, leaving a path around the back of the sofa.
kitchen('snowman', 4.15, 15.8, -0.3, 0.28)

games('skis', -5.6, 21.36, 0.16)
games('tablegame', -5.64, 23.64, 0.16)
games('bench', -7.46, 23.59)
games('dartboard', -9.6, 26 + 2 / 3, turn, 1.41)
const prizes = games('sideboard', -9.14, 23.55, turn)
on(prizes, 'trophy', 0.02, 0.57, 0.46)
on(prizes, 'radio', 0.02, -0.61, 1.28)
games('plant', -8.87, 21.59)

// A pair of sofas wrap the rug, with a low table and the television
// angled towards the seats. The right end is open to the dining aisle.
games('sofa', -5.63, 27.59, 3.04)
games('sofa', -8.22, 29.64, 1.97)
const tea = games('coffeetable', -5.81, 29.67, -0.1)
on(tea, 'cupstack', -0.42, -0.04)
on(tea, 'plates', 0.32, 0.04)
games('ottoman', -4.22, 29.37, 0.28)
games('television', -6.02, 32.02, 0.16)
games('floorlamp', -8.59, 31.85)
games('basket', -8.69, 27.12, 0.07)
games('plant', -3.94, 32.53, 0.22)
games('clock', -9.22, 34, turn)
games('bookcase', -9.3, 35.38, turn)
games('bookcase', -9.3, 37.12, turn)
const music = games('bench', -6.94, 36.47, turn)
on(music, 'accordion', -0.56, -0.02, 0.13)
on(music, 'fiddle', 0.03, 0.06, -0.14)
on(music, 'lantern', 0.83, 0)

// Leave the tree visible from the sill. Both the big stacks and the
// parcels spilling onto the rug can independently start a chain.
kitchen('juletre', 5.52, 34.44, 0.13)
kitchen('gaver', 5.63, 32.48, -0.16)
kitchen('gaver', 7.54, 34.11, 1.32)
kitchen('pakke', 4.27, 32.36, 0.33)
kitchen('pakke', 3.56, 33.6, -0.29)
kitchen('pakke', 6.71, 36.32, 0.61)
kitchen('rocker', 8.16, 37.57, -0.78)
kitchen('basket', 8.94, 36.4, -0.5)
kitchen('plant', 8.78, 31.48)

// The hearth is a separate reading nook. Keep the approach to the
// suspended bell open and the ski out of the mantel at the finish.
finale('sofa', -2.29, 43.78, 1.96)
finale('rocker', 1.94, 43.67, -1.96)
const coffee = finale('coffeetable', 0, 43.64, turn)
on(coffee, 'lantern', 0.07, 0.41)
on(coffee, 'cupstack', -0.07, -0.38)
finale('ottoman', -1.06, 41.47, 0.16)
finale('basket', 2.94, 42.07, -0.27)
finale('plant', 3.58, 45.83, -0.49)
finale('logpile', -3.21, 47.65, 0.13)
// Long jumps clear the dining room. The drinks sideboard and boot
// bench under the two rear windows can send a second wave back in.
const drinks = finale('sideboard', -5.42, 47.98, 0.04)
on(drinks, 'cupstack', -0.82, 0)
on(drinks, 'thermos', -0.42, 0)
on(drinks, 'plates', 0.04, 0)
on(drinks, 'cake', 0.74, 0)
finale('bookcase', -7.45, 48.72, 0.12)
finale('skis', -8.98, 48.27, 0.32)
finale('basket', -8.82, 47.33)
finale('basket', -3.96, 46.69)
finale('floorlamp', -7.08, 47.54)
finale('bench', 5.73, 47.96, -turn)
finale('sled', 4.96, 45.93, -0.28)
finale('skis', 4.26, 48.56, -0.15)
finale('logpile', 7.85, 47.97, -0.15)
finale('pakke', 5.35, 47, -0.12)
finale('gaver', 6.66, 46.15, -0.25)
finale('bell', 0, 47, 0, 2.7)

games('window', -3.2, 18, 0, SILL)
kitchen('window', 3.2, 18, 0, SILL)

// The shelves and trays break like the tables. Dropping a loaded crate
// sends each of the twelve bottles into the room on its own trajectory.
if (expanded) {
  for (const [i, bay] of TABLE.entries()) {
    const flip = i % 2 ? -1 : 1
    on(
      bay,
      i % 3 === 0 ? 'kransekake' : i % 3 === 1 ? 'pepperkakehus' : 'nisse',
      -0.254 * flip,
      -0.165,
      0.04 * flip,
    )
    for (const side of [-1, 1]) {
      on(bay, 'nisse', 0.378 * side, 1.33, -side * 0.55)
      on(bay, 'pepperkakehus', 0.68 * side, 0.02, -side * turn)
      for (const end of [-1, 1]) {
        const seat = seatOffset(end, seatShift(i, side, end))
        on(bay, 'kaffe', side * 0.91, seat + side * 0.32, -side * turn)
        on(bay, 'julebrus', side * 0.54, seat + side * 0.23)
        on(bay, 'kule', side * 0.45, seat + side * 0.09)
        for (let k = 0; k < 4; k++)
          on(bay, 'serinakake', side * (0.7 + 0.065 * k), seat - side * 0.425, 0.14 * k)
      }
    }
  }

  function drinksCrate(zone, x, s) {
    const base = place(zone, 'bruskasse', x, s)
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 3; j++) on(base, 'julebrus', (i - 1.5) * 0.078, (j - 1) * 0.084)
  }
  drinksCrate('kitchen', 4.58, 24.9)
  drinksCrate('kitchen', 4.94, 25.01)
  drinksCrate('games', -3.52, 28.06)
  drinksCrate('games', -3.8, 27.73)
  drinksCrate('finale', 2.9, 40.55)
  drinksCrate('finale', -1.4, 47.28)

  // Two Christmas buffets between the fireplace and the two
  // side aisles give long, angled shots another bank of targets.
  for (const side of [-1, 1]) {
    const stall = finale('sideboard', side * 5.75, 40.48, 0)
    on(stall, 'kransekake', -0.85)
    on(stall, 'pepperkakehus', 0.18)
    on(stall, 'nisse', 0.51, 0.08)
    for (let i = 0; i < 3; i++) {
      on(stall, 'kaffe', 0.89, (i - 1) * 0.18)
      for (let j = 0; j < 4; j++) on(stall, 'julebrus', -0.58 + 0.105 * j, (i - 1) * 0.115)
    }
  }
  on(island, 'kransekake', 0.035, 0.39)
  on(buffet, 'pepperkakehus', 0.19, 0.02)
  on(tea, 'nisse', -0.03, -0.14)
  on(coffee, 'kaffe', 0.19, 0.05)
  on(prizes, 'nisse', 0.16, 0.01)
  on(drinks, 'julebrus', -0.21, -0.29)
}

// Append the fireworks after every other target. The existing ids, and
// with them the stored films and medals, keep pointing at the same props.
export const FIREWORKS = finale('fyrverkeri', 1.6, 46.3, -0.42)
