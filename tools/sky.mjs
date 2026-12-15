// Build-time topocentric ephemeris. Heading 184 degrees true, -Z is downhill.
import { createRequire } from 'node:module'
import { writeFileSync } from 'node:fs'
const A = createRequire(import.meta.url)('astronomy-engine')
const o = new A.Observer(60.8, 6.55, 1120)
function snapshot(utc) {
  const date = new Date(utc)
  function disc(body, km) {
    const eq = A.Equator(body, date, o, true, true)
    const h = A.Horizon(date, o, eq.ra, eq.dec, 'normal')
    const a = ((h.azimuth - 184) * Math.PI) / 180,
      b = (h.altitude * Math.PI) / 180
    return {
      az: h.azimuth,
      alt: h.altitude,
      radius: Math.asin(km / (eq.dist * A.KM_PER_AU)),
      dir: [Math.sin(a) * Math.cos(b), Math.sin(b), -Math.cos(a) * Math.cos(b)],
    }
  }
  return {
    utc,
    sun: disc('Sun', 695700),
    moon: disc('Moon', 1737.4),
    phase: A.Illumination('Moon', date).phase_fraction,
  }
}
writeFileSync(
  'src/sky.json',
  JSON.stringify(
    [
      snapshot('2026-02-08T09:31:00Z'),
      snapshot('2026-02-08T04:25:00Z'),
      snapshot('2026-02-08T08:18:00Z'),
      snapshot('2026-02-08T16:40:00Z'),
    ],
    null,
    2,
  ) + '\n',
)
