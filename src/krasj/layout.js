// Fjellvik. Longitudinal distance s increases towards world -Z.
// Every collision, including airborne launches, uses the same terrain as the view.
import { height, HOUSES } from './terrain.js'
export * from './terrain.js'

export const RAMPS = [{ x: 17, s: 82, w: 7, d: 8, h: 1.15 }]

// Width, height, depth, base points. Placement is independent of the visuals
// in the Blender kit. The renderer fits each intact model to these bounds.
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
  log: [3.8, 1.4, 1.45, 320],
  cart: [1.7, 2.25, 1.45, 175],
  fish: [2, 1.35, 1.6, 225],
  support: [0.7, 3.75, 0.7, 315],
}

export const OBJECTS = []
function place(zone, kind, x, s) {
  const [w, h, d, points] = sizes[kind]
  const house = HOUSES.find((b) => Math.abs(x - b.x) < b.w / 2 && s >= b.s && s <= b.s + b.d)?.kind
  OBJECTS.push({ kind, zone, house, x, s, base: height(s, x), w, h, d, points })
}

// The lodge opens on the left into the market. Grand has space to slip
// between the outer panes and the pillars on either side.
for (const { x, s, d, kind } of HOUSES) {
  const zone = kind === 'lodge' ? 'market' : kind
  for (const dx of [-3.28, 0, 3.28]) {
    place(zone, 'glass', x + dx, s)
    if (kind !== 'lodge' || dx >= 0) place(zone, 'glass', x + dx, s + d)
  }
}

// A small snow family and a loose sled teach contact on the ridge. Leave
// room to see the forks down either side of the rocks after the first hit.
place('ridge', 'snowman', 0.7, 16)
place('ridge', 'snowman', -2.4, 18)
place('ridge', 'sled', 2.4, 26)
place('ridge', 'crate', 3.1, 31)
place('ridge', 'barrel', 5.6, 33)

// Follow the ice through the fishing camp. Scrub speed on the inside of
// the bank to chain from the sled into the catch underneath the bridge.
place('creek', 'sign', -2, 51)
place('creek', 'sled', -6, 65)
place('creek', 'barrel', -7.7, 70)
place('creek', 'crate', -5.7, 73)
place('creek', 'fish', -10.2, 79)
place('creek', 'snowman', -15.3, 84)
place('creek', 'rack', -12.3, 91)
place('creek', 'sled', -15.5, 104)
place('creek', 'fish', -17, 110)
place('creek', 'barrel', -20.5, 111)
place('creek', 'tower', -18, 116)
place('creek', 'fish', -15.3, 118)
place('creek', 'fish', -17, 121)
place('creek', 'crate', -20, 122)
place('creek', 'sled', -16, 127)
place('creek', 'log', -12.6, 139)
place('creek', 'barrel', -15.5, 141)
place('creek', 'snowman', -9.8, 151)

// The right fork climbs a shelf. The wind lip points through the front
// glass and the wedding cake. Missing left leads to a terrace below.
place('cafe', 'rack', 8.3, 53)
place('cafe', 'barrel', 11.6, 63)
place('cafe', 'crate', 13.1, 68)
place('cafe', 'sign', 18, 74)
place('cafe', 'support', 15, 90.9)
place('cafe', 'cake', 18, 96)
place('cafe', 'chair', 21, 96.7)
place('cafe', 'table', 21, 98.5)
place('cafe', 'table', 16.4, 100)
place('cafe', 'chair', 14.8, 101.6)
place('cafe', 'chair', 17.5, 102.2)
place('cafe', 'cake', 19, 105)
place('cafe', 'crate', 15.1, 105.8)
place('cafe', 'table', 10, 97)
place('cafe', 'chair', 8, 98)
place('cafe', 'sled', 9.1, 107)
place('cafe', 'barrel', 18, 112)
place('cafe', 'snowman', 16.3, 124)
place('cafe', 'sled', 12.2, 129)
place('cafe', 'tower', 13, 138)
place('cafe', 'crate', 15.8, 140)
place('cafe', 'barrel', 10, 143)

// A warm detour on the west side of Torget. The serving cart has a
// straight shot through the back window towards the outdoor casks.
place('market', 'rack', -9, 161)
place('market', 'chair', -13.4, 172)
place('market', 'table', -11.5, 173.5)
place('market', 'chair', -9.5, 175)
place('market', 'table', -6.8, 176.9)
place('market', 'barrel', -12.8, 179)
place('market', 'cart', -9, 180)
place('market', 'barrel', -8, 187)

// A diagonal procession across the stalls, with an opening for either
// approach to sweep the market. No sideways hit is awarded by proximity.
place('market', 'sign', 9, 154)
place('market', 'sled', 6, 164)
place('market', 'barrel', 6, 170)
place('market', 'crate', 8.3, 171.6)
place('market', 'fish', 4.4, 174)
place('market', 'cart', -2.7, 173)
place('market', 'crate', -1.1, 177)
place('market', 'tower', 1, 181)
place('market', 'barrel', 4, 183)
place('market', 'fish', -1, 184.8)
place('market', 'crate', 2, 186.3)
place('market', 'cake', -5, 192)
place('market', 'table', -2.1, 193)
place('market', 'chair', -4, 195)
place('market', 'rack', 4, 198)

// At the timber yard the red stop post releases the rollway. Following
// the stack into the lower chute is faster than circling the mill.
place('mill', 'sign', -6.7, 206)
place('mill', 'sled', -9.5, 217)
place('mill', 'log', -11, 222)
place('mill', 'barrel', -8, 225)
place('mill', 'crate', -15.2, 228)
place('mill', 'support', -15, 240)
place('mill', 'log', -15, 244)
place('mill', 'log', -14.6, 249)
place('mill', 'barrel', -18.1, 251)
place('mill', 'tower', -14.4, 256)
place('mill', 'crate', -11.9, 258)
place('mill', 'crate', -17, 259)
place('mill', 'sled', -12, 266)
place('mill', 'log', -10.5, 272)
place('mill', 'snowman', -6, 285)

// The cable stop feeds into Grand's long foyer. Punch the baggage cart
// into the racks, then trace the curved line of luggage out of the hotel.
place('hotel', 'sled', 7, 207)
place('hotel', 'rack', 10.4, 218)
place('hotel', 'crate', 12.3, 223)
place('hotel', 'cart', 15, 236)
place('hotel', 'crate', 18, 237)
place('hotel', 'rack', 14.9, 241)
place('hotel', 'chair', 11.6, 241.4)
place('hotel', 'table', 18.9, 243)
place('hotel', 'cart', 11, 247.1)
place('hotel', 'crate', 12.5, 249.2)
place('hotel', 'crate', 14.4, 250)
place('hotel', 'sled', 15.4, 258)
place('hotel', 'barrel', 13.2, 264)
place('hotel', 'rack', 9.4, 276)
place('hotel', 'sled', 7.7, 280)

// The two routes meet at the shoreline. Pick a precise final bell strike
// or a wider line via the sled that slides into the pier's fish boxes.
place('ridge', 'snowman', 3.8, 294)
place('ridge', 'barrel', -3, 297)
place('ridge', 'sled', 0, 305)
place('bell', 'crate', -3.8, 321)
place('bell', 'tower', -6.3, 329)
place('bell', 'barrel', -9.3, 332)
place('bell', 'bell', -10, 344)
place('bell', 'crate', -13, 347.5)
place('bell', 'barrel', -9, 350)
place('pier', 'sign', 4.8, 323)
place('pier', 'fish', 5.3, 333)
place('pier', 'sled', 11, 344)
place('pier', 'fish', 11, 349)
place('pier', 'fish', 13.4, 350.5)
place('pier', 'fish', 10.9, 353)
place('pier', 'barrel', 8.4, 355)

OBJECTS.sort((a, b) => a.s - b.s)
OBJECTS.forEach((o, id) => {
  o.id = id
})
