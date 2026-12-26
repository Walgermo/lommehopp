import { HZ, height, slope, length, lips } from './physics.js'

const { min, max, sin, exp } = Math

// Drive both the body and the displaced snow from the normal velocity,
// not downhill speed. The compression peaks ~85 ms after contact.
export function landingLoad(landing) {
  return min(1.4, landing.impact / 15 + (landing.crash ? 0.22 : 0))
}

// The park has a single line. Keep just the pressed bed, landing load and
// skid along it for this visit, independent of the number of attempts.
export function pisteHistory() {
  const samples = 4096
  const data = new Uint8Array(samples * 4)
  const scale = samples / length
  return {
    data,
    dirty: true,
    clear() {
      data.fill(0)
      this.dirty = true
    },
    record(run) {
      for (let section = 0; section <= run.landings.length; section++) {
        const hit = run.landings[section - 1]
        const from = hit?.s ?? 0
        const end = min(run.s, lips[section] ?? length)
        const load = hit ? landingLoad(hit) / 1.4 : 0
        for (let i = Math.ceil(from * scale - 0.5); i + 0.5 <= end * scale; i++) {
          const k = i * 4
          data[k] += Math.round((255 - data[k]) * 0.68)
          if (!hit) continue
          const z = (i + 0.5) / scale - from
          const t = min(1, max(0, (2.4 - Math.abs(z - 0.52)) / 2.15))
          data[k + 1] = max(data[k + 1], Math.round(255 * load * t * t * (3 - 2 * t)))
          if (z < hit.skid)
            data[k + 2] = max(data[k + 2], Math.round(255 * min(1, hit.skid - z)))
        }
      }
      this.dirty = true
    },
  }
}

export function compression(r) {
  const landing = r.landings.at(-1)
  if (!landing || r.air) return 0
  const x = (r.tick / HZ - landing.time) / 0.085
  return min(1, landingLoad(landing) * x * exp(1 - x))
}

// Recover each emission site from the simulation clock. No history tied to
// render FPS. The same particles appear in a photo and as play resumes.
export function grain(p, r, burst, u, v, w, b) {
  const time = r.tick / HZ
  const landing = r.landings.at(-1)
  const age = burst ? time - (landing?.time ?? -1) - u * 0.095 : (time + u) % 0.37
  const life = burst ? 0.83 : 0.37
  if (age < 0 || age >= life || age > time || age < r.flight) return false
  const side = w < 0.5 ? -1 : 1
  const speed = burst ? landing.v : r.v
  const tail = Math.cos(r.baseYaw) < 0 ? 1.21 : 0.75
  const origin = burst ? landing.s + u * 0.095 * speed + (w - 0.5) * 1.7 : r.s - speed * age - tail
  // The board must travel far enough for the trailing edge to reach the
  // pressed snow. A separate burst covers initial contact at the bindings.
  if (!burst && origin < (landing?.s ?? 0)) return false
  const skid = landing?.crash && (burst || origin <= landing.s + landing.skid)
  const pressure = burst ? landingLoad(landing) : skid ? 0.74 : 0.24 + speed * 0.008
  // Launch vertically relative to the local tangent. Gravity then brings
  // chips back to the slope rather than letting them pass through a kicker.
  const along = speed * (burst ? 0.14 + 0.67 * b : 0.08 + 0.3 * b)
  const s = origin + along * age
  const lift = pressure * (0.66 + 3.8 * v * v)
  const y = height(origin) + 0.022 + (slope(origin) * along + lift - 4.905 * age) * age
  if (y < height(s)) return false
  const lateral = 0.14 + (skid ? 0.33 : 0.03) * sin(origin * 2.4) + (0.36 + 3.2 * u) * age * pressure
  p.x = side * lateral
  p.y = y
  p.z = -s
  // A few large chips stay close to the bed. Most of the high arc
  // consists of grains small enough to catch light without hiding the ski.
  const chip = b ** 3 * (1 - 0.56 * v * v)
  p.radius = (0.007 + 0.035 * chip) * min(1, pressure + 0.22) * (1 - age / life)
  p.age = age
  p.mist = pressure * (1 - age / life)
  return true
}
