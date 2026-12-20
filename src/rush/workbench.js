// Each side lane shares one sampled deck between the ski solver and the mesh.
// Keep the bend's centre open and put the landing before the next moving arm.
export function makeWorkshop(line, height, pattern = 0) {
  const decks = []
  // Leave a shorter final rail so there is room to turn before the last spinner.
  for (const [s, span, bit] of [[313, 37, 1], [526, 37, 2], [808, 33, 4]]) {
    const side = pattern & bit ? -1 : 1
    for (const rail of [false, true]) {
      const length = rail ? span : 4
      const x = line(s) + side * (rail ? 3.3 : -3.3)
      const width = rail ? 1.3 : 2.65
      const levels = []
      if (!rail) {
        for (let i = 0; i <= length; i++) levels.push(height(x, s + i) + 0.015 * i * i)
        decks.push({ s, x, width, levels, rail, length })
        continue
      }

      // A folded wooden launch board, two ski units of open air, then a
      // straight ruler. Fit the grade to this hill so the nose catches the
      // free flight and the far end stays above the snow on every bend.
      const start = s - 6
      const base = height(x, start)
      let grade = -Infinity
      for (let i = 1; i <= length + 6; i++) grade = Math.max(grade, (height(x, start + i) - base) / i)
      grade += 0.052
      const ramp = {
        s: start,
        x,
        width: 2.1,
        length: 4,
        levels: [],
        rail: false,
      }
      for (let i = 0; i <= ramp.length; i++) ramp.levels.push(base + grade * i)
      for (let i = 0; i <= length; i++) levels.push(base + grade * (6 + i) - 0.09 + 0.016 * i)
      decks.push({ s, x, width, levels, rail, length, ramp })
    }
  }
  return decks
}

export function deckSupport(decks, x, s, y, rider, dt) {
  if (!decks) return
  for (const lane of decks) {
    const d = lane.ramp && s < lane.s ? lane.ramp : lane
    const t = s - d.s
    if (t < 0 || t > d.length || Math.abs(x - d.x) > d.width / 2) continue
    const i = Math.min(d.length - 1, Math.floor(t))
    const hs = d.levels[i + 1] - d.levels[i]
    const base = d.levels[i] + hs * (t - i)
    // A side entry below the top must pass under the ruler. Only accept
    // penetration that could have come from above in this solver step.
    const tolerance = d.rail && rider ? 0.002 + Math.max(0, hs * rider.v - rider.vy) * dt : 0.2
    if (base > y + tolerance) return
    return { base, hx: 0, hs, deck: d }
  }
}

// Frictional power tracks normal load and sliding speed. Compress the
// touchdown spike so the contact transient has headroom in both mixes.
export function grindEnergy(r) {
  if (!r.grind || r.air > 0.002 || r.fall || !(r.load > 0) || r.v < 3) return 0
  const speed = Math.hypot(r.v, r.vy, r.vx)
  const scrape = Math.min(1, Math.abs(r.vx) / 3 + Math.abs(r.lean))
  return Math.min(1, Math.sqrt(r.load) * (speed / 45) * (0.76 + 0.24 * scrape))
}

// Snapshots can contain a future event. Trigger score feedback
// and split-screen highlights against the clock being shown.
export function grindBonus(r, time) {
  const event = r.event
  return !r.fall && event?.kind === 'grind' && time >= event.time && time - event.time < 0.78
    ? event.points
    : 0
}
