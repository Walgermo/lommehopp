import { createRun, step } from './physics.js'
import { crossing, readTrace, rock, trace } from './fjell-lines.js'

// [start, [input tick, direction or jump, duration], ...]. These are playable
// lines on the original hill. Tests replay both rivals against
// every course's gold time.
// prettier-ignore
export const rivals = {
  drop: [[1], [2.38]],
  rock: [[0, [1710, 16, 1]], [2, [1686, 16, 1]]],
  original: [
    [1, [460, 1, 24], [900, -1, 24], [1460, 1, 24], [1950, -1, 24]],
    [1.5, [460, 1, 29], [900, -1, 29], [1460, 1, 29], [1950, -1, 29]],
  ],
  west: [
    [1, [399, -1, 8], [804, 1, 24], [1041, 1, 11], [1320, 1, 31], [1708, 1, 33], [1963, -1, 8], [2159, 1, 23]],
    [1.6, [483, -1, 18], [769, 1, 30], [1007, -1, 17], [1392, 1, 36], [1622, -1, 27], [1929, -1, 23], [2159, -1, 18]],
  ],
  east: [
    [1.6, [375, 1, 31], [766, 1, 27], [1011, -1, 15], [1381, -1, 36], [1693, 1, 15], [1992, -1, 14], [2162, 1, 16]],
    [2.3, [384, 1, 30], [739, 1, 33], [1050, -1, 19], [1390, -1, 23], [1652, 1, 25], [1966, -1, 11], [2234, 1, 9]],
  ],
}

export function* playRival([start, ...tape]) {
  const r = createRun(start)
  let i = 0
  while (r.status === 'running') {
    if (i < tape.length && r.tick >= tape[i][0] + tape[i][2]) i++
    step(r, i < tape.length && r.tick >= tape[i][0] ? tape[i][1] : 0)
    const { x, s, y, air, hopLaunch, ms, status, tick } = r
    yield { x, s, y, air, hopLaunch, ms, status, tick }
  }
}

// Keep only the last challenge in this tab. The production chunk URL changes
// with the bundled simulation. Dev serves stable URLs, so always replay there.
const slot = 'fjell-last-rival'
function recall(key, tape) {
  try {
    const raw = sessionStorage.getItem(slot)
    if (!raw || raw.length > 65536) return
    const entry = JSON.parse(raw)
    if (entry.key !== key) return
    const rival = readTrace(entry.trace, entry.ms)
    if (!rival || rival.start !== tape[0]) return
    if (tape[1]?.[1] === 16) {
      const { cross, launch } = entry
      if (![launch, cross?.x, cross?.air, cross?.ms].every(Number.isFinite) || cross.hop !== 1) return
      rival.cross = cross
      rival.launch = launch
    }
    return rival
  } catch {
    // Storage may be blocked or corrupt.
  }
}

// Budget simulation away from input. Start only for an unranked challenge.
// A slow device can finish preparing the ghost during the countdown.
export function buildRival(tape, done) {
  const key = import.meta.env?.DEV ? null : JSON.stringify([import.meta.url, tape])
  const cached = key && recall(key, tape)
  if (cached) {
    requestAnimationFrame(() => done(cached))
    return
  }
  const iter = playRival(tape)
  const frames = []
  function advance() {
    const deadline = performance.now() + 0.75
    do {
      const next = iter.next()
      if (next.done) {
        const rival = trace(tape[0], frames)
        if (tape[1]?.[1] === 16) {
          rival.cross = crossing(frames, rock.s)
          rival.launch = frames[tape[1][0] - 1].s
        }
        if (key) {
          try {
            const { cross, launch, ...line } = rival
            const entry = {
              key,
              cross,
              launch,
              ms: line.splits[2],
              trace: JSON.stringify(line),
            }
            sessionStorage.setItem(slot, JSON.stringify(entry))
          } catch {
            // A full quota must never block the live ghost.
          }
        }
        done(rival)
        return
      }
      frames.push(next.value)
    } while (performance.now() < deadline)
    requestAnimationFrame(advance)
  }
  requestAnimationFrame(advance)
}
