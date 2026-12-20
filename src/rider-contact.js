const { abs, min, max, exp } = Math

// Contact follows the recorded clock, never the number of frames drawn.
// Lower film, visor spray and the height of the exit ramp. The fourth
// channel carries snow for the lightweight instanced race suits.
export function pondFilm(out, r, hz) {
  if (!r.entryAt || r.tick < r.entryAt) return out.set(0, 0, 0, 0)
  const age = (r.tick - r.entryAt) / hz
  const drain = r.exitAt ? max(0, (r.tick - r.exitAt) / hz) : 0
  const splash = r.crashAt ? min(1, max(0, (r.tick - r.crashAt) / hz) * 6) : 0
  const spray = 0.24 + 0.5 * abs(r.roll) + 0.48 * r.danger + 0.4 * exp(-3 * age)
  return out.set(exp(-1.45 * drain), min(1, spray + splash) * exp(-2.6 * drain), drain ? r.y : 0, 0)
}

export function raceFilm(out, r, time) {
  if (r.finish != null && time >= r.finish / 1000) {
    const age = time - r.finish / 1000
    return out.set(1, min(1, 0.38 + age * 5), 0, 0)
  }
  if (r.skim && r.s >= r.skim) return out.set(1, min(1, 0.28 + 0.42 * abs(r.lean)), 0, 0)
  return out.set(0, 0, 0, 0)
}

export function bootSnow(r) {
  return min(0.8, 0.34 + 3 * (r.sink || 0) + 0.23 * abs(r.lean || 0))
}

// Fixed-step collision contacts belong to a single tumble. Rebuilding a
// tumble after a seek also rebuilds the grains knocked off in flight.
export function packFall(snow, by) {
  snow.multiplyScalar(0.993)
  if (by.ankleL.contact || by.ankleR.contact) snow.x = 0.83
  if (by.neck.contact || by.hipL.contact || by.hipR.contact || by.belly.contact) snow.y = 0.76
  if (by.wristL.contact || by.wristR.contact) snow.z = 0.88
  if (by.head.contact) snow.w = 0.92
}

// Reconstruct from simulation samples, also for direct replay seeks.
// No dependency on which mould is wearing the suit or the prior draw.
export function contactSnow(snow, r, time, snowy, retainedBoots, tumble) {
  if (tumble) return snow.copy(tumble)
  snow.set(retainedBoots, 0, 0, 0)
  if (time <= 0 || r.finish != null || r.skim) return snow.set(0, 0, 0, 0)
  const landing = r.landings?.at(-1)
  if (landing && time >= landing.time) {
    const amount = min(1, landing.impact / 6) * exp(-1.15 * (time - landing.time))
    snow.x = max(snow.x, 0.83 * amount)
    if (landing.crash) {
      snow.y = 0.67 * amount
      snow.z = 0.81 * amount
    }
  }
  const trail = r.snowTrail
  if (trail) {
    for (let i = trail.length - 1; i >= 0; i -= 6) {
      const f = trail[i]
      if (!f.snow || !f.s) continue
      const decay = exp((f.tick - r.tick) / 88)
      snow.x = max(snow.x, bootSnow(f) * decay)
      if (f.tumbling) {
        snow.y = 0.68 * decay
        snow.z = 0.79 * decay
        break
      }
    }
  }
  if (snowy && r.s > 0 && !r.air && !r.fall && !r.crash && r.status !== 'crash') snow.x = max(snow.x, bootSnow(r))
  return snow
}
