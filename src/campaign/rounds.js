import { say } from './text.js'

// The sled runs along packed tracks. Distances in metres, speed in m/s.
export const blocks = 24
export const deliveryRadius = 5
export const bridges = [1, 4]
const streets = [
  [
    [0, 5],
    [2, 4],
    [1, 1],
    [4, 1],
    [5, 4],
  ],
  [
    [2, 4],
    [0, 3],
    [1, 0],
    [5, 1],
    [3, 4],
  ],
  [
    [0, 1],
    [2, 0],
    [4, 2],
    [1, 3],
    [3, 5],
  ],
]
const keys = ['left', 'right', 'up', 'down']
const arrows = ['←', '→', '↑', '↓']
const dx = [-1, 1, 0, 0],
  dz = [0, 0, -1, 1]
export function road(section, x, z, d) {
  if (x + dx[d] < 0 || x + dx[d] > 5 || z + dz[d] < 0 || z + dz[d] > 5) return false
  return section !== 1 || !dz[d] || Math.min(z, z + dz[d]) !== 2 || bridges.includes(x)
}
// Shortest streets for the sign. Players can take any legal road.
function paths(section) {
  const exits = []
  for (let i = 0; i < 36; i++) {
    const q = [i],
      paths = (exits[i] = [])
    paths[i] = { dir: -1, length: 0 }
    for (const from of q)
      for (const d of [0, 1, 2, 3]) {
        if (!road(section, from % 6, Math.floor(from / 6), d)) continue
        const dest = from + dx[d] + 6 * dz[d]
        if (paths[dest]) continue
        paths[dest] = {
          dir: from === i ? d : paths[from].dir,
          length: paths[from].length + 1,
        }
        q.push(dest)
      }
  }
  return exits
}
const node = ([x, z]) => x + 6 * z
function initial(section) {
  const [home, ...destinations] = streets[section]
  const [x, z] = home
  return {
    section,
    destinations,
    x: x * blocks,
    z: z * blocks,
    v: 0,
    dir: 2,
    from: home,
    offset: 0,
    count: 0,
    tick: 0,
    wall: false,
    done: false,
    flash: 0,
  }
}
export function create(_id, part = 0) {
  let run, network, view, armed, sound, output
  function reset(i = 0) {
    run = initial(i)
    network = paths(i)
    armed = false
  }
  const collecting = () => run.section === 1 && run.count < 3
  function targets() {
    const list = run.destinations
    return collecting() ? list.slice(0, -1) : list.slice(0, 1)
  }
  function nearest() {
    const { dir, from, offset } = run
    const toward = [from[0] + dx[dir], from[1] + dz[dir]]
    let best = { distance: Infinity }
    for (const p of targets()) {
      const path = network[node(from)][node(p)]
      const distance = offset + path.length * blocks
      if (distance < best.distance)
        best = {
          p,
          distance,
          dir: offset >= 3 || !path.length ? dir ^ 1 : path.dir,
        }
      if (offset) {
        const ahead = network[node(toward)][node(p)]
        const remaining = blocks - offset + ahead.length * blocks
        if (remaining < best.distance)
          best = {
            p,
            distance: remaining,
            dir: offset < 3 ? path.dir : blocks - offset < 3 && ahead.length ? ahead.dir : dir,
          }
      }
    }
    return best
  }
  function tone(freq) {
    if (!sound || !output) return
    const osc = output.createOscillator(),
      g = output.createGain()
    const t = output.currentTime
    osc.frequency.value = freq
    g.gain.setValueAtTime(0.055, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24)
    osc.connect(g).connect(output.destination)
    osc.start(t)
    osc.stop(t + 0.25)
  }
  function step(input) {
    const r = run
    if (r.done) return
    const goal = nearest()
    let wanted = keys.findIndex((k) => input[k])
    const ice = r.section === 2,
      brake = ice ? 5.6 : 9
    if (input.guided && wanted === goal.dir && wanted >= 0) armed = true
    const assisted = input.demo || (input.guided && armed)
    if (assisted) wanted = goal.distance < 3 + r.v ** 2 / (2 * brake) ? -1 : goal.dir
    if (goal.distance <= deliveryRadius && r.v < 2.4 && (input.action || assisted)) {
      r.destinations = r.destinations.filter((p) => p !== goal.p)
      r.count++
      r.v = 0
      r.flash = 90
      armed = false
      tone(640 + r.count * 70)
      if (!r.destinations.length) {
        r.done = true
        const seconds = Math.round(r.tick / 120)
        return {
          won: true,
          detail: say('4 stopp · ', '4 stops · ') + seconds + ' s',
          stats: { points: Math.max(400, 1600 - seconds * 6) },
        }
      }
    }
    r.tick++
    if (r.flash > 0) r.flash--
    if (r.offset > 0 && wanted === (r.dir ^ 1)) {
      r.from = [r.from[0] + dx[r.dir], r.from[1] + dz[r.dir]]
      r.offset = blocks - r.offset
      r.dir = wanted
      r.v = 0
    }
    // Turn within the width of an intersection. Holding a direction before
    // the corner queues it, so a finger need not hit the exact centre.
    if (r.offset < 3 && wanted >= 0 && wanted !== r.dir && road(r.section, ...r.from, wanted)) {
      r.v *= 0.55
      r.offset = 0
      r.dir = wanted
    }
    const canMove = r.offset > 0 || road(r.section, ...r.from, r.dir)
    r.wall = !r.offset && wanted >= 0 && !road(r.section, ...r.from, wanted)
    const pushing = wanted >= 0 && !r.wall
    r.v =
      canMove && !r.wall ? Math.max(0, Math.min(6.7, r.v + (pushing ? (ice ? 4.2 : 6) : -brake) / 120)) : 0
    r.offset += r.v / 120
    if (r.offset >= blocks) {
      r.from = [r.from[0] + dx[r.dir], r.from[1] + dz[r.dir]]
      r.offset = 0
    }
    r.x = r.from[0] * blocks + r.offset * dx[r.dir]
    r.z = r.from[1] * blocks + r.offset * dz[r.dir]
  }
  function hud() {
    const goal = nearest()
    const count =
      run.section === 1
        ? collecting()
          ? run.count + '/3 · '
          : say('Torget · ', 'Square · ')
        : run.count + '/4 · '
    if (run.done) return say('Post levert', 'Post delivered')
    if (goal.distance <= deliveryRadius && run.v < 2.4)
      return count + (collecting() ? say('Hent nå!', 'Pick up!') : say('Lever nå!', 'Hand over!'))
    if (
      goal.distance <= (run.section === 2 ? Math.max(deliveryRadius, 3 + run.v ** 2 / 11.2) : deliveryRadius)
    )
      return count + say('Slipp · Brems', 'Release · Brake')
    return (
      count +
      arrows[goal.dir] +
      ' ' +
      Math.ceil(goal.distance) +
      ' m · ' +
      (collecting() ? say('Hent', 'Collect') : say('Lever', 'Deliver'))
    )
  }
  reset(part)
  return {
    reset,
    step,
    hud,
    progress: () => run.count / 4,
    actionLabel: () => (collecting() ? say('Hent', 'Pick up') : say('Lever', 'Hand over')),
    async load(canvas) {
      const { createView } = await import('./rounds-view.js')
      view = await createView(canvas, run.section)
    },
    draw(phase, time) {
      view.draw(run, targets(), nearest(), phase, time)
    },
    audio(enabled) {
      sound = enabled
      if (sound && globalThis.AudioContext) {
        output ??= new AudioContext()
        output.resume()
      }
    },
    silence() {
      sound = false
    },
  }
}
