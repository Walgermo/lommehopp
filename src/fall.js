import { exchange, simulateSlide } from './sluff.js'
import { surface } from './contact.js'
import { Vector3, Quaternion, Matrix4 } from 'three/webgpu'
import * as meadow from './physics.js'
import { clamp } from './physics.js'
const V = (...x) => new Vector3(...x)
const delta = (a, b) => a.clone().sub(b)
const mid = (a, b) => a.clone().lerp(b, 0.5)
const h = 1 / 120
const ends = {
  head: ['neck', 'head'],
  armL: ['shoulderL', 'elbowL'],
  armR: ['shoulderR', 'elbowR'],
  forearmL: ['elbowL', 'wristL'],
  forearmR: ['elbowR', 'wristR'],
  thighL: ['hipL', 'kneeL'],
  thighR: ['hipR', 'kneeR'],
  shinL: ['kneeL', 'ankleL'],
  shinR: ['kneeR', 'ankleR'],
}
const body = ['hipL', 'hipR', 'shoulderL', 'shoulderR', 'neck', 'belly']
const board = ['tipL', 'tipR', 'heelL', 'heelR', 'mountL', 'mountR']
export function collision(r, terrain = meadow) {
  if (r.status !== 'crash') return null
  if (r.jump)
    return {
      speed: Math.hypot(r.v, r.vy),
      impact: r.impact,
      normal: V(0, 1, 0),
      separate: true,
      dynamic: true,
    }
  if (r.swept)
    return {
      dynamic: true,
      swept: true,
      separate: false,
      speed: Math.hypot(r.v, r.vx, r.vy),
      impact: Math.abs(r.snowSpin) + 2 * r.snowLoad,
      normal: V(-Math.sign(r.snowRoll), 1, 0).normalize(),
    }
  const c = r.contact
  const hit =
    c?.hit ??
    terrain.obstacles.find(([x, s, k, rad, h]) => Math.hypot(x - r.x, s - r.s) <= rad + 0.22 && r.air < h)
  if (!hit) return null
  const normal = c ? V(c.nx, c.ny, c.nz) : V(r.x - hit[0], 0, hit[1] - r.s).normalize()
  const speed = Math.hypot(r.v, r.vy, r.vx)
  const impact = Math.max(0, -normal.dot(V(r.vx, r.vy, -r.v)))
  // A glancing blow at high speed can also trip an edge.
  return {
    hit,
    speed,
    normal,
    impact,
    dynamic: true,
    point: c ? V(c.x, c.y, c.z) : null,
    separate: impact + 0.24 * speed > 4.55,
  }
}

// Position-based dynamics. Distances preserve segment lengths. Unilateral
// constraints limit joint folds, while snow contact supplies normal impulse
// and Coulomb friction. Ski and rider exchange impulses on contact.
export function simulateFall(rest, contact, r, terrain = meadow, bed) {
  const { height, slope, powder, ice, obstacles } = terrain
  const particles = [],
    by = {},
    links = [],
    separators = []
  const { normal, speed, impact } = contact
  const direction = normal.x >= 0 ? 1 : -1
  const velocity = V(r.vx, r.vy, -r.v)
  const tangent = velocity.clone().addScaledVector(normal, impact)
  const origin = mid(rest.hipL, rest.hipR)
  const energy = Math.min(speed, 16)
  const axis = V(-1, direction * 0.45, 0.52 * direction).normalize()
  // Angular impulse about the centre of mass. The struck ski slows
  // first, the released body carries on over the point of contact.
  const lever = contact.point && delta(contact.point, origin)
  const torque = lever?.clone().cross(normal)
  const impulse = contact.spinImpulse ?? impact
  const rotation = torque?.multiplyScalar((impulse * 0.88) / (0.55 + torque.lengthSq())).clampLength(0, 8)
  function add(key, radius, mass, metal = false) {
    const pos = rest[key].clone()
    const offset = delta(pos, origin)
    let v
    if (contact.swept) {
      // Losing an edge is a roll, not a rebound off a solid obstacle.
      const rate = r.snowSpin + Math.sign(r.snowRoll) * 1.85
      v = velocity.clone().add(V(Math.sin(r.yaw), 0, -Math.cos(r.yaw)).multiplyScalar(-rate).cross(offset))
    } else if (rotation) {
      const slip = Math.max(0.58, 1 - (0.32 * impact) / Math.max(0.1, speed))
      const follow = metal ? 0.74 : contact.separate ? 0.54 : 0.78
      v = tangent.clone().multiplyScalar(slip * (metal ? 0.84 : 0.98))
      v.addScaledVector(normal, impact * (metal ? 0.21 : 0.085))
      v.addScaledVector(rotation.clone().cross(offset), follow)
    } else {
      v = metal
        ? tangent
            .clone()
            .multiplyScalar(0.41)
            .addScaledVector(normal, Math.min(4, 0.43 * impact))
        : tangent
            .clone()
            .multiplyScalar(r.jump ? 0.37 : 0.5)
            .addScaledVector(normal, 0.21 * impact)
      // Torsion imparted by the asymmetric edge release.
      const spin = metal
        ? V(1.8, -direction * 0.43 * energy, 3.4)
        : axis.clone().multiplyScalar(2 + energy * 0.29)
      v.add(spin.cross(offset))
      v.x += direction * (metal ? -1.9 : 1.45) * clamp(energy / 6)
      v.y += metal ? 1.15 : Math.min(3.6, energy * 0.29)
    }
    const p = {
      pos,
      prev: pos.clone(),
      v,
      radius,
      inv: 1 / mass,
      metal,
      contact: false,
      n: V(),
      ground: 0,
      mu: 0,
      near: [],
    }
    by[key] = p
    particles.push(p)
  }
  add('head', 0.19, 1.6)
  add('neck', 0.102, 1)
  add('belly', 0.145, 2.1)
  for (const side of ['L', 'R']) {
    for (const [part, rad, m] of [
      ['shoulder', 0.11, 1.25],
      ['elbow', 0.075, 0.63],
      ['wrist', 0.069, 0.47],
      ['hip', 0.113, 1.5],
      ['knee', 0.094, 0.93],
      ['ankle', 0.113, 0.79],
    ])
      add(part + side, rad, m)
    for (const k of ['tip', 'mount', 'heel']) add(k + side, 0.039, 0.32, true)
  }
  function joint(a, b, lo = 1, hi = 1, k = 1) {
    const d = rest[a].distanceTo(rest[b])
    links.push([by[a], by[b], lo * d, hi * d, k])
  }
  function weld(ids) {
    ids.forEach((a, i) => ids.slice(i + 1).forEach((b) => joint(a, b)))
  }
  weld(body)
  weld(board)
  if (!contact.separate)
    for (const side of ['L', 'R']) {
      joint('ankle' + side, 'mount' + side)
      joint('ankle' + side, 'heel' + side)
      joint('ankle' + side, 'tip' + side)
    }
  for (const [a, b] of Object.values(ends)) joint(a, b)
  for (const side of ['L', 'R']) {
    joint('head', 'shoulder' + side, 0.8, 1.13, 0.62)
    joint('hip' + side, 'ankle' + side, 0.48, 1, 0.78)
    joint('shoulder' + side, 'wrist' + side, 0.36, 1, 0.78)
    joint('belly', 'knee' + side, 0.6, 1.08, 0.69)
    joint('belly', 'elbow' + side, 0.52, 1.88, 0.4)
    joint('shoulder' + side, 'knee' + side, 0.6, 1.05, 0.6)
    joint('neck', 'elbow' + side, 0.61, 1.5, 0.62)
  }
  joint('belly', 'head', 0.91, 1.08)
  joint('kneeL', 'kneeR', 0.65, 4.4)
  const constraintList = new Set(links.map(([a, b]) => particles.indexOf(a) * 100 + particles.indexOf(b)))
  for (const [i, a] of particles.entries())
    for (let j = 0; j < i; j++) {
      const b = particles[j]
      if (constraintList.has(i * 100 + j) || constraintList.has(j * 100 + i)) continue
      separators.push([a, b, 0.84 * (a.radius + b.radius), 1e6, 0.67])
    }
  const shift = V()
  function solve([a, b, lo, hi, stiff]) {
    shift.subVectors(b.pos, a.pos)
    const l2 = shift.lengthSq()
    if ((l2 >= lo * lo && l2 <= hi * hi) || l2 < 1e-10) return
    const d = Math.sqrt(l2)
    const f = (stiff * (1 - clamp(d, lo, hi) / d)) / (a.inv + b.inv)
    a.pos.addScaledVector(shift, f * a.inv)
    b.pos.addScaledVector(shift, -f * b.inv)
  }
  function collide(p) {
    const q = p.pos
    const dh = q.y - p.ground + ((q.x - p.probeX) * p.n.x) / p.n.y + ((q.z - p.probeZ) * p.n.z) / p.n.y
    const push = p.radius - dh * p.n.y
    if (push > 0) {
      q.addScaledVector(p.n, push)
      p.contact = true
    }
    for (const [o, base] of p.near) {
      const c = surface(o, base, q.x, q.y, q.z, p.radius)
      if (!c) continue
      const push = Math.min(c.depth, 0.19)
      q.x += c.nx * push
      q.y += c.ny * push
      q.z += c.nz * push
      c.hit = o
      p.wall = c
    }
  }
  const solids = obstacles
    .filter((o) => Math.abs(o[0] - r.x) < 60 && Math.abs(o[1] - r.s) < 110)
    .map((o) => [o, height(o[0], o[1])])
  let timer = 0,
    quiet = 0,
    settled = false,
    speedNow = 0,
    boardSpeed = 0,
    knock = 0
  // After a slide tips the skier, keep resolving moving snow against
  // the fallen toy until it leaves the flow. The renderer uses this field.
  const flow = contact.swept ? simulateSlide(r.slide, terrain) : null
  const age = flow ? r.tick - r.slide.tick : 0
  if (flow) flow.seek(Math.floor(age / 2), r.snowTrail)
  let carried = 0
  function carry() {
    if (!flow || age + timer >= 372) {
      carried = 0
      return
    }
    if ((age + timer) % 2) return
    flow.seek((age + timer) / 2)
    const feet = mid(by.mountL.pos, by.mountR.pos)
    const footV = mid(by.mountL.v, by.mountR.v)
    const touch = feet.y - height(feet.x, -feet.z) < 0.28
    const centre = touch ? feet : by.belly.pos
    const velocity = touch ? footV : by.belly.v
    const { x, y, z } = centre
    if (y - height(x, -z) > 0.38) {
      carried = 0
      return
    }
    const hit = exchange(flow, { x, s: -z, vx: velocity.x, v: -velocity.z, yaw: r.yaw, fallen: true })
    carried = hit ? clamp(hit.mass / 4) : 0
    if (!hit) return
    const [hx, hs] = slope(x, -z)
    const drag = V(hit.ux, hx * hit.ux + hs * hit.us, -hit.us)
    for (const p of particles) p.v.add(drag)
  }
  const meter = fallMeter(by, contact, terrain)
  function step(onRock) {
    if (settled) return
    timer++
    carry()
    let contactCount = 0
    for (const p of particles) {
      p.prev.copy(p.pos)
      p.contact = false
      p.v.y -= 9.81 * h
      p.v.multiplyScalar(1 - h * (0.06 + 0.015 * p.v.length()))
      p.pos.addScaledVector(p.v, h)
      const { x, z } = p.pos
      p.probeX = x
      p.probeZ = z
      // Read the last step's compacted surface. Positive ridges collapse
      // under load instead of injecting energy through the solver.
      const sink = Math.min(0, bed?.level(x, z) ?? 0)
      p.ground = height(x, -z) + sink
      const [dx, ds] = slope(x, -z)
      p.n.set(-dx, 1, ds).normalize()
      p.mu =
        (1 - 0.82 * carried) *
        ((p.metal ? 0.23 : 0.88) + 0.32 * powder(x, -z) - 0.15 * ice(x, -z) - 1.2 * sink)
      p.wall = null
      // Reuse one list per particle: same members, same order, no garbage.
      p.near.length = 0
      for (const solid of solids) {
        const o = solid[0]
        if (Math.abs(o[1] + z) < o[3] + 0.66 && Math.abs(o[0] - x) < o[3] + 0.66) p.near.push(solid)
      }
    }
    for (let i = 0; i < 7; i++) {
      for (const edge of links) solve(edge)
      if (i % 2 === 0) for (const pair of separators) solve(pair)
      for (const p of particles) collide(p)
    }
    speedNow = 0
    boardSpeed = 0
    knock = 0
    for (const p of particles) {
      const pre = p.v.length()
      const incoming = -p.v.dot(p.n)
      p.impact = p.contact ? Math.max(0, incoming) : 0
      // Report pre-solve velocity. The snow effect must never feed back
      // into the server-reproducible fall or its points.
      if (onRock && p.wall?.hit[2] === 'rock') {
        const { hit, nx, ny, nz } = p.wall
        onRock(hit, p.pos, V(nx, ny, nz), p.v, p.radius, p.metal)
      }
      p.v.subVectors(p.pos, p.prev).divideScalar(h)
      // Projection may remove initial penetration, but cannot supply kinetic energy.
      p.v.clampLength(0, Math.min(27, pre + 0.36))
      if (p.contact) {
        const vn = p.v.dot(p.n)
        const normalImpulse = Math.max(0, incoming + vn)
        if (!p.metal) contactCount++
        p.v.addScaledVector(p.n, -vn)
        const friction = p.mu * (normalImpulse + 0.025)
        const scale = Math.max(0, 1 - friction / Math.max(0.00001, p.v.length()))
        p.v.multiplyScalar(scale * (1 - h * (p.metal ? 0.27 : 1.56)))
        if (incoming > 1) {
          p.v.addScaledVector(p.n, incoming * (p.metal ? 0.26 : 0.135))
          knock = Math.max(knock, incoming)
        }
      }
      if (p.wall) {
        const { nx, ny, nz } = p.wall
        const normal = shift.set(nx, ny, nz)
        const vn = p.v.dot(normal)
        if (vn < 0) p.v.addScaledVector(normal, -1.12 * vn)
        p.v.multiplyScalar(p.metal ? 0.975 : 0.926)
        if (!p.contact && !p.metal) contactCount++
      }
      if (!p.metal) speedNow += p.v.lengthSq() / 15
      else boardSpeed += p.v.lengthSq() / 6
    }
    speedNow = Math.sqrt(speedNow)
    boardSpeed = Math.sqrt(boardSpeed)
    quiet = contactCount >= 3 && speedNow < 0.14 ? quiet + 1 : 0
    meter.sample()
    settled = quiet >= 30
  }
  return {
    by,
    score: meter.score,
    flow,
    get carried() {
      return carried
    },
    step,
    get time() {
      return timer * h
    },
    get speed() {
      return speedNow
    },
    get skiSpeed() {
      return boardSpeed
    },
    get settled() {
      return settled
    },
    get knock() {
      return knock
    },
  }
}

function basis(a, b, c) {
  const lateral = delta(b, a).normalize(),
    up = delta(c, mid(a, b))
  const forward = V().crossVectors(lateral, up).normalize()
  up.crossVectors(forward, lateral)
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(lateral, up, forward))
}
function frame(id, p) {
  if (id === 'torso') return basis(mid(p.hipL, p.shoulderL), mid(p.hipR, p.shoulderR), p.neck)
  if (id === 'ski') return basis(p.heelL, p.heelR, mid(p.tipL, p.tipR))
  return null
}

// Preserve the signed crash trajectory when visual deck clearance changes.
// The live ragdoll and the score replay must start at the same height.
export function fallHeight({ y, sink }) {
  return y + 0.016 - sink * 0.64
}

export function fallPose({ root, joints }) {
  root.updateMatrixWorld(true)
  const rest = Object.fromEntries(Object.entries(joints).map(([id, j]) => [id, j.getWorldPosition(V())]))
  rest.belly = mid(mid(rest.shoulderL, rest.shoulderR), mid(rest.hipL, rest.hipR))
  for (const side of ['L', 'R']) {
    const x = side === 'L' ? -0.16 : 0.16
    for (const [name, z, y] of [
      ['tip', -1.37, 0.07],
      ['heel', 1, 0.035],
      ['mount', 0, 0.04],
    ]) {
      rest[name + side] = root.localToWorld(V(x, y, z))
    }
  }
  return rest
}
export function beginFall(jumper, contact, r, terrain, bed) {
  const rest = fallPose(jumper)
  const physics = simulateFall(rest, contact, r, terrain, bed)
  const current = Object.fromEntries(Object.entries(physics.by).map(([k, p]) => [k, p.pos]))
  return { physics, ...bindFall(jumper, rest, current) }
}

// The local simulation and network snapshots supply the same joint positions.
export function bindFall({ root, parts }, rest, current) {
  const inverse = root.matrixWorld.clone().invert()
  const shapes = Object.entries(parts).map(([id, obj]) => {
    const [a, b] = ends[id] || [id === 'ski' ? 'mountL' : 'belly']
    const restQ = frame(id, rest)?.invert()
    const local = obj.matrix.clone()
    const matrix = obj.matrixWorld.clone()
    const dir = b ? delta(rest[b], rest[a]).normalize() : null
    return { id, obj, a, b, restQ, local, matrix, dir }
  })
  function draw() {
    for (const { id, obj, a, b, restQ, matrix, dir } of shapes) {
      const rotation = restQ
        ? frame(id, current).multiply(restQ)
        : new Quaternion().setFromUnitVectors(dir, delta(current[b], current[a]).normalize())
      const offset = delta(current[a], rest[a].clone().applyQuaternion(rotation))
      const world = new Matrix4().makeRotationFromQuaternion(rotation).setPosition(offset).multiply(matrix)
      world.premultiply(inverse).decompose(obj.position, obj.quaternion, obj.scale)
    }
    return mid(current.belly, mid(current.hipL, current.hipR))
  }
  return {
    draw,
    restore: () => {
      for (const { local, obj } of shapes) local.decompose(obj.position, obj.quaternion, obj.scale)
    },
  }
}

// Score the torso, not a detached ski. Integrate angular travel in 3D
// so that complete revolutions count even when the end pose matches.
export function fallMeter(by, contact, terrain) {
  const points = Object.fromEntries(Object.entries(by).map(([key, p]) => [key, p.pos]))
  const centre = points.belly.clone()
  let last = frame('torso', points)
  let distance = 0,
    radians = 0,
    first = false,
    headFirst = false,
    steps = 0
  let height = 0,
    airDistance = 0,
    flightSteps = 0,
    flightPeak = 0,
    flightLength = 0
  const particles = Object.values(by)
  let peak = contact.swept ? 0 : Math.max(0, contact.impact)
  function sample() {
    if (++steps > 1200) return
    const current = frame('torso', points)
    if (by.belly.v.length() > 0.14) distance += centre.distanceTo(points.belly)
    if (by.belly.v.length() > 0.14 || by.neck.v.length() > 0.2) radians += last.angleTo(current)
    last = current
    let hit = false
    let clearance = Infinity
    for (const p of particles) {
      // Use the same snow plane as collide(), including compression. A
      // released ski neither earns flight points nor grounds the rider.
      if (!p.metal || !contact.separate) {
        if (p.contact || p.wall) clearance = 0
        else if (clearance > 0) {
          const { pos, n } = p
          const dy = pos.y - p.ground + ((pos.x - p.probeX) * n.x + (pos.z - p.probeZ) * n.z - p.radius) / n.y
          clearance = Math.min(clearance, dy)
        }
      }
      if (p.metal) continue
      peak = Math.max(peak, p.impact)
      if (p.contact && p.impact > 0.65) hit = true
    }
    // Only count free flight after impact. Reject solver chatter under
    // 5 mm or three physics steps. Include the start of each qualifying arc.
    if (clearance > 0) {
      flightSteps++
      flightPeak = Math.max(flightPeak, clearance)
      flightLength += Math.hypot(points.belly.x - centre.x, points.belly.z - centre.z)
      if (flightSteps >= 3 && flightPeak * meadow.METRE >= 0.005) {
        height = Math.max(height, flightPeak)
        airDistance += flightLength
        flightLength = 0
      }
    } else {
      flightSteps = flightPeak = flightLength = 0
    }
    centre.copy(points.belly)
    // Ignore the ski and light brushes. Only a head leading the first
    // body impact into snow earns the bonus, once per fall.
    if (!first && hit) {
      const { head, belly } = by
      const [dx, ds] = terrain.slope(head.pos.x, -head.pos.z)
      const up = V(-dx, 1, ds).normalize()
      headFirst = head.contact && head.impact > 0.65 && delta(belly.pos, head.pos).dot(up) > 0.1
      first = true
    }
  }
  function score() {
    const cm = Math.round(distance * meadow.METRE * 100)
    const degrees = Math.round((radians * 180) / Math.PI)
    const speed = Math.round(peak * meadow.KPH * 10)
    const heightCm = Math.round(height * meadow.METRE * 100)
    const airCm = Math.round(airDistance * meadow.METRE * 100)
    const airBonus = heightCm + Math.round(airCm / 2)
    const base = Math.round(cm * 0.5 + degrees / 6 + 0.3 * (speed / 10) ** 2) + airBonus
    return {
      cm,
      degrees,
      speed,
      heightCm,
      airCm,
      airBonus,
      headFirst,
      base,
      total: Math.round(base * (headFirst ? 1.5 : 1)),
    }
  }
  return { sample, score }
}
