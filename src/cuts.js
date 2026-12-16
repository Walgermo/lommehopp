import { obstacles } from './physics.js'
// Times refer to original fixed-step samples, never to display frame count.
export function highlights(frames, mountain) {
  const last = frames.length - 1,
    end = frames[last]
  if (!end) return []
  let macro, flight, near, loose
  let contact = 0
  for (let i = 0; i < last; i++) {
    const f = frames[i]
    if (f.air > 0) {
      contact = 0
      if (f.flight > 1 && (!flight || flight.score < f.air)) flight = { i, score: f.air }
    } else {
      contact++
      if (contact > 54 && f.v > 4 && !f.took) {
        const score = f.v * 0.04 + f.deep + Math.abs(f.lean) * 0.42 + Math.min(1.4, f.load) * 0.22
        if (!macro || score > macro.score) macro = { i: i - 26, score }
      }
    }
    if (f.slide?.tick === f.tick && (!loose || loose.score < f.slide.power))
      loose = { i, score: f.slide.power }
    if (i % 5 || f.jump || f.v < 6 || i > last - 92) continue
    mountain?.focus?.(f.x, f.s)
    for (const [x, s, , rad, h] of mountain?.obstacles ?? obstacles) {
      if (f.air > h || Math.abs(s - f.s) > 0.55) continue
      const gap = Math.abs(x - f.x) - rad - 0.22
      if (gap > 0 && gap < 1.35 && (!near || gap < near.gap)) near = { i, gap }
    }
  }
  mountain?.focus?.(end.x, end.s)
  const cuts = []
  const add = (shot, title, mid, length, seconds, post = 0) => {
    const to = Math.min(last, Math.round(mid + length / 2))
    const from = Math.max(0, to - length)
    cuts.push({ shot, title, from, to, seconds, post })
  }
  if (last > 180) add('drone', 'Fra start', 70, 140, 1.12)
  const edge = end.jump ? frames.findIndex((f) => f.took) : -1
  if (edge > 105) add('action', 'På kanten', edge - 24, 110, 1.24)
  else if (!end.jump && last > 320) add('action', 'På skien', Math.min(350, Math.floor(last / 2)), 148, 1.25)
  if (macro) add('macro', 'Stålkant', macro.i, 48, 1.65)
  if (flight) add('flight', end.jump ? 'Svevet' : 'Luft under skiene', flight.i, Math.min(152, last), 1.85)
  if (near && Math.abs(near.i - (flight?.i ?? -300)) > 95) add('close', 'Hårfin margin', near.i, 120, 1.15)
  if (loose) add('sluff', 'Løssnø', loose.i + 44, 98, 1.72)
  cuts.sort((a, b) => a.from - b.from)
  const crash = end.status === 'crash'
  const post = crash ? 3.2 : mountain?.endless ? 0 : end.jump ? 1.2 : 2.3
  add(
    'end',
    crash ? 'Fallet' : mountain?.endless ? 'Siste sving' : end.jump ? 'Landing' : 'Målgang',
    last,
    Math.min(last, 105),
    post ? 1.23 : 1.75,
    post,
  )
  return cuts
}
