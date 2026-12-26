import { VILLAGE_WIND } from '../cloth.js'
import { snowfall } from '../gi/snowfall.js'
import { coldAir } from '../gi/cold-air.js'
import { groundHeight } from './physics.js'
import { HOUSES, routeX, height, SEA_LEVEL } from './layout.js'

export function mist(scene, { light, evening, tier, mobile, reduced, sky }) {
  const banks = []
  const bank = (...row) => banks.push(row)
  const low = mobile || !tier
  for (const h of HOUSES) {
    for (const front of [h.s - 1.4, h.s + h.d + 1.5]) {
      bank(h.x, front, h.w + 5, 2.8, 0.56)
      if (!low) bank(h.x, front + (front < h.s ? -2.3 : 2.3), h.w + 9, 1.5, 0.42)
    }
  }
  for (let s = 72; s < 136; s += low ? 12 : 6) bank(routeX(s, -1), s, 19, 1.6, 0.55)
  for (const s of [154, 166, 181, 196, 223, 233, 242, 269, 298, 327, 340, 352, 362]) {
    bank(s < 300 ? routeX(s, -1) : 0, s, s < 300 ? 22 : 46, 1.65, 0.55)
  }
  const lamps = []
  for (const h of HOUSES) {
    const y = height(h.s, h.x)
    for (const side of [-1, 1]) {
      const x = h.x + side * (h.w / 2 - 0.42)
      lamps.push(x, y + 5, h.s * -1 + 0.59, x, y + 5, -h.s - h.d - 0.59)
      for (const k of [0.28, 0.7]) lamps.push(h.x + side * 3.25, y + 4.34, -h.s - h.d * k)
    }
  }
  const x = routeX(116, -1)
  for (let i = -9; i <= 9; i++) if (Math.abs(i) >= 4) lamps.push(x + i, height(116, x) + 6.23, -114.03)
  lamps.push(23, SEA_LEVEL + 8.83, -351.92)
  const air = coldAir(scene, {
    wind: VILLAGE_WIND,
    light,
    evening,
    reduced,
    banks,
    softGround: true,
    lamps,
    height: (x, s) => groundHeight(s, x),
    slopeHeight: (x, s) => height(s, x),
  })
  const flakes = snowfall(scene, {
    snow: sky.weather.value.z,
    wind: VILLAGE_WIND,
    mobile,
    tier,
    reduced,
    roofs: [
      ...HOUSES.map((h) => ({
        x: h.x,
        s: h.s + h.d / 2,
        width: h.w + 0.9,
        depth: h.d + 1,
        y: height(h.s, h.x) + h.h + 2.5,
      })),
      { x, s: 116, width: 22.9, depth: 3.37, y: height(116, x) + 7.1 },
    ],
  })
  return (r, t) => {
    air.update(t, evening)
    flakes?.update(t)
  }
}
