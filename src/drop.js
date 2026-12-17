import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const { smoothstep, clamp } = T.MathUtils
// At the solo handoff the simulation still has 0.48 units to fall from rest.
// Ease the visual offset to zero during that last fraction of a second,
// matching the cabin release velocity without touching the recorded pose.
const remaining = Math.sqrt((2 * 0.48) / 9.81)
const presentationTail = remaining * 2 * Math.sqrt(0.08) // 8 cm toy scale, half-speed opening
const lead = (2.52 * presentationTail) / (0.54 + presentationTail)
export function dropTail(seconds) {
  return lead * Math.max(0, 1 - seconds / remaining) ** 2
}

// Render only. Rush uses the room clock. Solo hands the last 0.48 units
// of clearance to the existing 120 Hz simulation at the start signal.
export function dropFrame(elapsed, duration, reduced, solo = false) {
  const left = duration - elapsed
  const label = left > 2 ? '' : left > 1 ? '2' : left > 0 ? '1' : 'Kjør!'
  const t = (solo ? 0 : 0.38) - left
  const brake = solo ? 0.72 : 1.08
  const fall = clamp(1 + t / 0.54, 0, 1)
  return {
    // The countdown includes the last stretch uphill. Brake at the gate
    // before the supports open, even on the shorter retry countdown.
    approach: reduced ? 0 : 12 * clamp((left - brake) / (duration - brake), 0, 1) ** 1.65,
    label,
    reduced,
    solo,
    left,
    t,
    fall,
    tilt: smoothstep(fall, 0, 1),
    lift: solo ? 2.52 - (2.52 - lead) * fall * fall : 3 * (1 - fall * fall),
    shock: reduced || t < 0 ? 0 : Math.exp(-11 * t),
    burst: reduced || solo || t <= 0 || t >= 0.38 ? 0 : 1 - t / 0.38,
  }
}

let template, loadedCar
async function loadCar() {
  // Keep the carrier usable if the model is unavailable on a slow connection.
  const scene = await fetch('/gondol.glb', { signal: AbortSignal.timeout(5000) })
    .then((response) => {
      if (!response.ok) throw Error('Gondol utilgjengelig')
      return response.arrayBuffer()
    })
    .then((data) => new GLTFLoader().parseAsync(data, ''))
    .then((model) => model.scene)
    .catch(() => {
      const car = new T.Group()
      const shell = new T.Mesh(
        new T.BoxGeometry(2, 1.7, 2.7),
        new T.MeshStandardMaterial({ color: 0xc52c24 }),
      )
      shell.position.y = 0.85
      const hook = new T.Mesh(
        new T.BoxGeometry(0.1, 1.2, 0.1),
        new T.MeshStandardMaterial({ color: 0x263142 }),
      )
      hook.position.y = 2.3
      car.add(shell, hook)
      return car
    })
  // Two sliding ski supports open before the skier pitches into the slope.
  const frame = new T.Group()
  const hanger = new T.MeshStandardMaterial({ color: 0x1d2c3b })
  const runner = new T.MeshStandardMaterial({ color: 0xf5af27 })
  const arm = new T.Group()
  const shoe = new T.Mesh(new T.BoxGeometry(0.24, 0.06, 1.46), runner)
  shoe.position.set(-0.1, -1.92, 0)
  arm.add(shoe)
  for (const z of [-0.62, 0.62]) {
    const post = new T.Mesh(new T.BoxGeometry(0.052, 2.01, 0.055), hanger)
    post.position.set(0, -0.92, z)
    arm.add(post)
  }
  const other = arm.clone()
  other.scale.x = -1
  scene.rotation.y = Math.PI / 2
  frame.add(arm, other, scene)
  loadedCar = frame
  return frame
}

// In solo the existing ski simulation already emits snow on contact.
// In Rush the jumper settles before the race begins, so sample the same
// ballistic fan on both views without writing into the live snow bed.
function makePuff() {
  const positions = new T.BufferAttribute(new Float32Array(72 * 3), 3)
  const geo = new T.BufferGeometry().setAttribute('position', positions)
  const mat = new T.PointsMaterial({ size: 0.064, transparent: true, depthWrite: false })
  const puff = new T.Points(geo, mat)
  puff.frustumCulled = false
  return {
    puff,
    update(t, burst) {
      puff.visible = burst > 0
      if (!puff.visible) return
      mat.opacity = 0.88 * Math.sqrt(burst)
      for (let i = 0; i < positions.count; i++) {
        const z = ((i * 31) % 71) / 40 - 0.87
        const dx = (i % 2 ? -1 : 1) * (0.12 + (1.35 + ((i * 0.41) % 2.3)) * t)
        const dy = t * (1.35 + ((i * 0.67) % 2.1) - 8.7 * t)
        positions.setXYZ(i, dx, 0.07 + 0.9 * z + dy, z)
      }
      positions.needsUpdate = true
    },
  }
}

// A fixed, slightly sagging crossbeam between two pylons outside the start
// lanes. The footings follow the actual hillside, even on the banked start.
export function cableway(scene, height, span, length) {
  const base = height(0, 0)
  const rise = (x) => 0.38 * (x / span) ** 2
  const top = base + 7.82 + rise(span)
  const steel = new T.MeshStandardMaterial({ color: 0x394b60, roughness: 0.68 })
  const paint = new T.MeshStandardMaterial({ color: 0xc32f1e })
  const structure = new T.Group()
  scene.add(structure)
  function add(geometry, material, x, y) {
    const mesh = new T.Mesh(geometry, material)
    mesh.position.set(x, y, 0)
    mesh.castShadow = true
    structure.add(mesh)
  }
  for (const x of [-span, span]) {
    const foot = height(x, 0) - 0.55
    add(new T.CylinderGeometry(0.12, 0.23, top - foot, 10), steel, x, (top + foot) / 2)
    add(new T.CylinderGeometry(0.32, 0.4, 1.85, 10), paint, x, foot + 0.92)
    add(new T.BoxGeometry(0.88, 0.21, 0.46), steel, x, top - 0.08)
    add(new T.BoxGeometry(0.91, 0.07, 0.49), new T.MeshLambertMaterial({ color: 0xdbeaf5 }), x, top + 0.06)
  }
  // The hanger runs up the fall line, then rolls onto a level rail over
  // the start. Each occupied lane shares the same geometry and crossbeam.
  const grade = clamp((base - height(0, 16)) / 16, 0.3, 1.1)
  const profile = (s) => {
    if (s <= 0) return 0
    if (s < 4) return (-grade * s * s) / 8
    return -grade * (s - 2)
  }
  const points = []
  for (let s = -3; s <= 16; s += 0.5) points.push(new T.Vector3(0, profile(s), -s))
  // The remote spans clear the crests, with a shallow catenary between them.
  for (let start = 16; start < length; start += 56) {
    const end = Math.min(length, start + 56)
    const y = points.at(-1).y
    const far = height(0, end) - base + 6
    for (let i = 1; i <= 8; i++) {
      const t = i / 8
      points.push(new T.Vector3(0, y + (far - y) * t - 3 * t * (1 - t), -start - (end - start) * t))
    }
  }
  const rail = new T.TubeGeometry(new T.CatmullRomCurve3(points), Math.ceil(length / 2), 0.029, 5)
  const rails = []
  function track(index, x) {
    if (!rails[index]) {
      rails[index] = new T.Mesh(rail, steel)
      structure.add(rails[index])
    }
    rails[index].position.set(x, base + 7.82 + rise(x), 0)
    rails[index].visible = true
  }
  function lanes(count) {
    for (let i = count; i < rails.length; i++) rails[i].visible = false
  }
  const crossbar = new T.CatmullRomCurve3(
    Array.from({ length: 17 }, (_, i) => {
      const x = span * (i / 8 - 1)
      return new T.Vector3(x, base + 8.04 + rise(x), 0)
    }),
  )
  add(new T.TubeGeometry(crossbar, 20, 0.085, 6), steel, 0, 0)
  return { base, rise, structure, track, lanes, profile }
}

export function createDrop(scene) {
  const rig = new T.Group()
  rig.visible = false
  scene.add(rig)
  let frame, spray
  template ??= loadCar()
  function mount(asset) {
    frame = asset.clone()
    frame.traverse((m) => {
      if (m.isMesh) m.castShadow = true
    })
    rig.add(frame)
  }
  const ready = loadedCar ? mount(loadedCar) : template.then(mount)
  return {
    ready,
    update(f, x, y, line, lane = 0) {
      rig.visible = !!frame && !!f
      if (!rig.visible) return f?.lift ?? 0
      const move = f.reduced ? 0 : 1.25 * smoothstep(f.t, -0.34, 0.65)
      line.track(lane, x)
      const offset = line.base + line.rise(x) + line.profile(f.approach) - y
      rig.position.set(x, y + offset + 4.92, -f.approach)
      const open = smoothstep(f.t, -0.64, -0.45)
      const width = 0.35 + 0.4 * open
      frame.children[0].position.x = width
      frame.children[1].position.x = -width
      frame.scale.x = f.solo ? 1 : 0.84
      const retract = smoothstep(f.t, -0.53, -0.23)
      frame.children[0].scale.y = frame.children[1].scale.y = 1 - 0.98 * retract
      frame.position.z = move
      if (!f.solo) {
        if (!spray) {
          spray = makePuff()

          rig.add(spray.puff)
        }
        spray.puff.position.y = y - rig.position.y
        spray.update(f.t, f.burst)
      }
      return f.lift + offset * (1 - f.fall * f.fall)
    },
  }
}
