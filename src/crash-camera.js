// The crash camera. What the toy hits decides how the shot is directed and
// how the camera body answers the blow: a trunk knocks and drops its snow on
// the lens, stone stops the film dead, steel rings, water rocks.
//
// Everything is a pure function of the time since the hit, so a pause, a seek
// and a replay show the same picture. Nothing here reaches physics or scores.
const { abs, exp, max, min, sin } = Math
const clamp = (x) => min(1, max(0, x))
const ease = (x) => {
  const u = clamp(x)
  return u * u * (3 - 2 * u)
}
const mix = (a, b, u) => a + (b - a) * u

// How each material shakes a camera. Rates in radians and per second. The
// fastest stays under a third of a 60 Hz display so it never aliases, and
// steel gets its ring from two close notes beating against each other.
//   sway, bob: sideways and vertical travel; roll, nod: radians
//   punch: degrees added to the field at the hit, negative pushes in
const VOICES = {
  wood: { rate: 58, decay: 6.5, sway: 0.05, bob: 0.03, roll: 0.03, nod: 0.008, punch: -2 },
  stone: { rate: 104, decay: 10, sway: 0.03, bob: 0.085, roll: 0.012, nod: 0.024, punch: -5 },
  metal: { rate: 98, beat: 119, decay: 3, sway: 0.014, bob: 0.012, roll: 0.017, nod: 0.004, punch: -3 },
  glass: { rate: 118, decay: 13, sway: 0.03, bob: 0.022, roll: 0.013, nod: 0.012, punch: -4 },
  snow: { rate: 15, decay: 4.2, sway: 0, bob: 0.1, roll: 0.009, nod: 0.02, punch: 1.5 },
  water: { rate: 8.5, decay: 1.7, sway: 0.05, bob: 0.13, roll: 0.05, nod: 0.012, punch: 2 },
  soft: { rate: 24, decay: 5, sway: 0.035, bob: 0.045, roll: 0.024, nod: 0.01, punch: 4 },
  cloth: { rate: 16, decay: 5.5, sway: 0.03, bob: 0.03, roll: 0.012, nod: 0.006, punch: 1.5 },
}
/** @typedef {keyof typeof VOICES} Material */

/** Material of the things in the village and on the pistes, by name.
 * @type {Record<string, Material>} */
const MATERIALS = {
  pine: 'wood', cabin: 'wood', fence: 'wood', wood: 'wood', support: 'wood',
  sled: 'wood', crate: 'wood', barrel: 'wood', sign: 'wood', rack: 'wood', chair: 'wood',
  table: 'wood', log: 'wood', cart: 'wood', tower: 'wood',
  rock: 'stone', rider: 'metal', flask: 'metal', bell: 'metal',
  mug: 'glass', glass: 'glass', ceramic: 'glass',
  fruit: 'soft', cake: 'soft', fish: 'soft', food: 'soft',
  snowman: 'snow', drift: 'snow', slide: 'snow', landing: 'snow',
  fabric: 'cloth', metal: 'metal', water: 'water',
}
/** @param {string} name @returns {Material} */
export const materialOf = (name) => MATERIALS[name] ?? 'wood'

export const still = () => ({ sway: 0, bob: 0, roll: 0, nod: 0, punch: 0 })

/**
 * The camera body's answer to a blow, written to `out`.
 * @param {ReturnType<typeof still>} out
 * @param {Material} material
 * @param {number} age seconds since the hit
 * @param {number} force 0 to 1
 * @param {number} [side] -1 or 1, the way the blow pushes
 */
export function knock(out, material, age, force, side = 1) {
  const v = VOICES[material]
  const level = age >= 0 ? clamp(force) * exp(-v.decay * age) : 0
  if (level < 0.002) return Object.assign(out, { sway: 0, bob: 0, roll: 0, nod: 0, punch: 0 })
  const first = sin(v.rate * age)
  const wave = v.beat ? 0.5 * (first + sin(v.beat * age)) : first
  // A second, slower axis keeps the path from being a straight line.
  const cross = sin(v.rate * 0.73 * age)
  out.sway = side * v.sway * level * wave
  out.bob = -v.bob * level * cross
  out.roll = side * v.roll * level * cross
  out.nod = -v.nod * level * wave
  // In over two or three frames, then released with the ringing.
  out.punch = v.punch * level * ease(age / 0.045)
  return out
}

/** Move a finished shot by a knock, in the camera's own axes. */
export function applyKnock(camera, hit, scale = 1) {
  if (!hit.sway && !hit.bob && !hit.roll && !hit.nod && !hit.punch) return
  camera.translateX(hit.sway * scale)
  camera.translateY(hit.bob * scale)
  camera.rotateX(hit.nod)
  camera.rotateZ(hit.roll)
  camera.fov += hit.punch
  camera.updateProjectionMatrix()
}

// Directed shots. Each key is
//   [seconds, azimuth, radius, height, look, hold, field, roll]
// azimuth: from straight uphill of the toy (0) round the side it bounced to
// look: raises the aim above the body; hold: how far the aim stays with the
// thing that was hit; field: degrees; roll: radians.
// `clear` is the lowest the lens may sit over the snow, `stop` the length of
// the frozen beat, `powder` [start, amount, seconds] of snow on the glass.
const SHOTS = {
  // At the foot of the trunk as the crown lets go of its snow. The toy stays
  // above the lower quarter of the frame, where the score of the fall stands.
  pine: {
    clear: 0.5, stop: 0.07, iris: 0.017, powder: [0.42, 1, 2.6],
    keys: [
      [0, 0.45, 3.7, 0.6, 0.1, 0.5, 6, 0.07],
      [1, 0.68, 3.7, 0.6, 0, 0.4, 4, 0.045],
      [2.5, 1.05, 4.4, 1.8, -0.1, 0, -4, 0],
      [9, 1.6, 4.2, 2.1, 0, 0, -7, 0],
    ],
  },
  // Dead stop and a crash zoom on the contact, then let the toy fly out of it.
  rock: {
    clear: 0.42, stop: 0.15, iris: 0.024,
    keys: [
      [0, 0.95, 2.5, 0.62, 0.05, 0.6, -9, -0.03],
      [0.34, 0.95, 2.6, 0.6, 0.05, 0.55, -8, -0.03],
      [1.5, 1.2, 4.8, 1.7, 0.1, 0.1, 0, 0.02],
      [9, 1.6, 4.1, 2.1, 0, 0, -7, 0],
    ],
  },
  // Ahead of the slide, looking back up at the snow that is coming.
  slide: {
    clear: 0.6, stop: 0, iris: 0.015, powder: [0.25, 1, 3.4],
    keys: [
      [0, 1.4, 3.6, 1, 0.25, 0, 3, 0.05],
      [1.3, 2.3, 3.3, 0.8, 0.35, 0, 6, 0.17],
      [3.4, 2.4, 3.8, 1.3, 0.1, 0, 0, 0.08],
      [9, 2, 4.3, 2, 0, 0, -6, 0],
    ],
  },
  // Trackside on the landing slope. The field opens as the lens closes in.
  landing: {
    clear: 0.5, stop: 0.1, iris: 0.02, powder: [0.2, 0.7, 1.8],
    keys: [
      [0, 1.35, 5.4, 1.2, 0.1, 0, -9, 0],
      [0.75, 1.42, 3.3, 0.75, 0.15, 0, 8, 0.05],
      [2.6, 1.3, 4.4, 1.7, 0, 0, -3, 0],
      [9, 1.75, 4.2, 2.1, 0, 0, -7, 0],
    ],
  },
  // Bogged down in loose snow: no blow, the camera sinks in with the toy.
  drift: {
    clear: 0.45, stop: 0, iris: 0.018, powder: [0.12, 0.8, 2.4],
    keys: [
      [0, 0.35, 4.4, 1.5, 0.3, 0, 0, 0],
      [0.9, 0.62, 3.3, 0.7, 0.35, 0, -4, 0.03],
      [9, 0.95, 3.1, 0.8, 0.3, 0, -6, 0.03],
    ],
  },
  // Square to the wall, so the toy reads flat against the timber.
  cabin: {
    clear: 0.7, stop: 0, iris: 0.016,
    keys: [
      [0, 0.8, 4, 1.3, 0.35, 0.25, -5, 0],
      [1.2, 1.05, 4.5, 1.2, 0.3, 0.15, -3, 0.03],
      [4, 0.6, 5.2, 2.1, 0.2, 0, 0, 0],
    ],
  },
  // Low along the rail, which whips the horizon back and forth.
  fence: {
    clear: 0.6, stop: 0, iris: 0.017,
    keys: [
      [0, 0.75, 3.6, 0.8, 0.25, 0.3, 2, 0.09],
      [0.7, 0.6, 3.8, 0.9, 0.2, 0.15, 1, -0.06],
      [1.5, 0.5, 4.2, 1.3, 0.2, 0, 0, 0.03],
      [4, 0.35, 5.2, 2.2, 0.2, 0, 0, 0],
    ],
  },
  // Wide and close: the everyday thing towers over the toy that hit it.
  flask: {
    clear: 0.45, stop: 0, iris: 0.013,
    keys: [
      [0, 0.35, 2.9, 0.55, 0.9, 0.5, 13, 0],
      [1.6, 0.95, 3.4, 0.65, 0.75, 0.35, 11, 0.05],
      [4, 0.5, 5.2, 2.1, 0.2, 0, 0, 0],
    ],
  },
  // The camera tumbles once with the clementine.
  fruit: {
    clear: 0.6, stop: 0, iris: 0.017,
    keys: [
      [0, 0.3, 3.6, 0.9, 0.3, 0.2, 6, 0],
      [0.9, 0.7, 3.5, 0.8, 0.3, 0.2, 7, 0.3],
      [2, 0.8, 4.1, 1.2, 0.2, 0.1, 3, -0.08],
      [4, 0.4, 5.2, 2.1, 0.2, 0, 0, 0],
    ],
  },
  // Two toys, one picture.
  rider: {
    clear: 0.8, stop: 0, iris: 0.013,
    keys: [
      [0, 0.7, 4.8, 1.3, 0.2, 0.5, -3, 0],
      [1.6, 1, 5.8, 1.6, 0.2, 0.5, 0, 0.03],
      [4, 0.4, 5.4, 2.2, 0.2, 0, 0, 0],
    ],
  },
}
SHOTS.mug = SHOTS.flask
SHOTS.wood = SHOTS.fence
/** @typedef {keyof typeof SHOTS} CrashKind */

const FIELDS = ['azimuth', 'radius', 'height', 'look', 'hold', 'field', 'roll']

export const crashShot = () => ({
  azimuth: 0, radius: 0, height: 0, look: 0, hold: 0, field: 0, roll: 0,
  clear: 1.15, iris: 0.022, powder: 0, powderAge: 0,
})

/** What a solo run ended against. Null when it was no crash (time, a missed gate).
 * @returns {string | null} */
export function crashKind(r, contact) {
  if (r.status !== 'crash') return null
  if (r.jump) return 'landing'
  if (r.swept) return 'slide'
  if (contact?.hit) return contact.hit[2]
  return r.reason === 'Du satte deg fast i løssnøen' || r.reason === 'Hopperen stoppet i snøen' ? 'drift' : null
}

/**
 * The directed shot at `t` seconds after the hit, written to `out`.
 * @param {ReturnType<typeof crashShot>} out
 * @param {string} kind
 * @param {number} t
 * @param {boolean} [reduced] hold one composed shot without moves or roll
 */
export function directCrash(out, kind, t, reduced = false) {
  const shot = SHOTS[kind] ?? SHOTS.drift
  const { keys, powder } = shot
  const at = reduced ? keys.at(-2)[0] : max(0, t)
  let i = 1
  while (i < keys.length - 1 && at > keys[i][0]) i++
  const a = keys[i - 1],
    b = keys[i]
  const u = ease((at - a[0]) / (b[0] - a[0]))
  for (let k = 0; k < FIELDS.length; k++) out[FIELDS[k]] = mix(a[k + 1], b[k + 1], u)
  if (reduced) out.roll = 0
  out.clear = shot.clear
  out.iris = shot.iris
  const age = powder && !reduced ? t - powder[0] : -1
  out.powder = age > 0 ? powder[1] * ease(age / 0.14) * (1 - clamp(age / powder[2])) ** 2 : 0
  out.powderAge = max(0, age)
  return out
}

/**
 * The film clock of a solo fall. The fall runs at a third of real time; a
 * hard hit first holds the frame, then catches up. After a second it is back
 * on the plain clock, so the fall ends, and is scored, exactly as before.
 */
export function fallClock(post, kind, reduced = false) {
  const stop = reduced ? 0 : (SHOTS[kind]?.stop ?? 0)
  if (!stop) return post / 3
  if (post < stop) return 0
  return (post - stop * (1 - ease((post - stop) / 0.8))) / 3
}

/**
 * Slide the lens sideways until the thing that was hit no longer stands
 * between it and the toy. `hit` is a collider [x, s, kind, radius, height].
 */
export function clearHit(eye, focus, hit, side) {
  const dx = eye.x - focus.x,
    dz = eye.z - focus.z
  const l2 = dx * dx + dz * dz
  if (l2 < 0.01) return
  const ox = hit[0] - focus.x,
    oz = -hit[1] - focus.z
  const u = (ox * dx + oz * dz) / l2
  // Fade in from the toy's end so passing the obstacle never snaps the lens.
  const between = ease((u - 0.08) / 0.3) * (1 - ease((u - 1.1) / 0.5))
  if (!between) return
  const length = Math.sqrt(l2)
  // Signed distance of the obstacle from the sightline.
  const offset = (ox * dz - oz * dx) / length
  const way = abs(offset) < 0.05 ? side : -Math.sign(offset)
  const need = hit[3] + 0.55 - abs(offset)
  if (need <= 0) return
  const push = (way * between * min(3.5, need / max(0.35, u))) / length
  eye.x += push * dz
  eye.z -= push * dx
}

const one = still()
const LIMITS = { sway: 0.09, bob: 0.13, roll: 0.045, nod: 0.03, punch: 6 }

/**
 * The summed answer to the hits of the last moments, for the modes where the
 * skier ploughs on through a whole room. Every hit starts from rest and the
 * sum is limited softly, so a new one never makes the picture jump. Events
 * after the current tick are skipped: a seek back shows the same shake.
 * @param {ReturnType<typeof still>} out
 * @param {{ tick: number, events: any[] }} r
 * @param {number} hz
 * @param {(event: any) => { material: Material, force: number, side: number } | null} describe
 *   null for a hit the skier did not make in person
 * @returns {boolean} whether any hit can still be felt
 */
export function knocks(out, r, hz, describe) {
  Object.assign(out, { sway: 0, bob: 0, roll: 0, nod: 0, punch: 0 })
  let felt = false
  for (let i = r.events.length - 1; i >= 0; i--) {
    const event = r.events[i]
    if (event.tick > r.tick) continue
    const age = (r.tick - event.tick) / hz
    if (age > 1.4) break
    const hit = describe(event)
    if (!hit) continue
    felt = true
    knock(one, hit.material, age, hit.force, hit.side)
    for (const key in LIMITS) out[key] += one[key]
  }
  if (felt) for (const key in LIMITS) out[key] = LIMITS[key] * Math.tanh(out[key] / LIMITS[key])
  return felt
}
