// The room sends that a skier fell, not what stopped them. The course is the
// same on every screen, so the obstacle at the point of the fall answers it.

/** Seconds a fall lasts (race.js counts `fall` down from here). */
export const FALL = 2

/**
 * @param {object} r the fallen rider
 * @param {{ riders: object[], slides?: object[] }} state
 * @param {{ obstacles: object[] }} course
 * @param {number} onset race time of the hit
 * @returns {{ kind: string, x: number, s: number, side: number, rival?: string, collider?: any[] }}
 */
export function struck(r, { riders, slides = [] }, course, onset) {
  const { x, s } = r
  const from = (kind, px, ps, more) => ({ kind, x: px, s: ps, side: x >= px ? 1 : -1, ...more })
  if (r.event?.kind === 'fruit' && r.event.fruit === 'crash' && Math.abs(r.event.time - onset) < 0.2)
    return from('fruit', x, s)
  let best = null,
    near = 2.1
  for (const o of course.obstacles) {
    if (o.type === 'dock' || Math.abs(o.s - s) > o.r + 2 || Math.abs(o.x - x) > o.r + 2) continue
    // Rails are wide and thin; the rest is round or square about its centre.
    const gap =
      o.type === 'fence' || o.type === 'wood'
        ? Math.hypot(Math.max(0, Math.abs(x - o.x) - o.r), s - o.s)
        : Math.hypot(x - o.x, s - o.s) - o.r
    if (gap < near) {
      near = gap
      best = o
    }
  }
  // Both skiers go down on the same tick when they run into each other.
  for (const p of riders) {
    if (p === r || p.id === r.id || !p.fall || Math.abs(p.fall - r.fall) > 0.1) continue
    if (Math.hypot(p.x - x, p.s - s) < 2.6) return from('rider', p.x, p.s, { rival: p.id })
  }
  if (best) {
    const rail = best.type === 'fence' || best.type === 'wood'
    const at = rail || best.type === 'cabin' ? x : best.x
    // Leave a rail or a wall towards the open middle of the run.
    const side = at === x ? (x >= best.x ? 1 : -1) : x >= at ? 1 : -1
    // The posts of a covered bridge collide like trunks but carry no snow.
    const kind = best.bridge ? 'wood' : best.type
    return {
      ...from(kind, at, best.s, { collider: rail ? undefined : [best.x, best.s, best.type, best.r, best.h] }),
      side,
    }
  }
  const slide = slides.some((f) => Math.hypot(f.x - x, f.s - s) < f.r + 2)
  return from(slide ? 'slide' : 'drift', x, s)
}
