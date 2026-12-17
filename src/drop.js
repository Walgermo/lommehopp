import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import './drop.css'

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
  const fall = clamp(1 + t / 0.54, 0, 1)
  return {
    label,
    reduced,
    solo,
    left,
    t,
    dx: reduced ? 0 : -1.25 * Math.max(0, 1 - elapsed / 0.83) ** 2,
    tilt: reduced ? 1 : smoothstep(fall, 0, 1),
    lift: reduced ? 0 : solo ? 2.52 - (2.52 - lead) * fall * fall : 3 * (1 - fall * fall),
    shock: reduced || t < 0 ? 0 : Math.exp(-11 * t),
    burst: reduced || solo || t <= 0 || t >= 0.38 ? 0 : 1 - t / 0.38,
  }
}

let template
async function loadCar() {
  const { scene } = await new GLTFLoader().loadAsync('/gondol.glb')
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
  frame.add(arm, other, scene)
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

export function createDrop(scene, secondary = false) {
  const rig = new T.Group()
  rig.visible = false
  scene.add(rig)
  let frame, cable, spray
  // A missing cabin must not block a start. All 12 rider slots share one
  // model download, geometry buffers and materials.
  template ??= loadCar().catch(() => null)
  template.then((asset) => {
    if (!asset) return
    frame = asset.clone()
    rig.add(frame)
    if (!secondary) {
      cable = new T.Mesh(
        new T.CylinderGeometry(0.019, 0.019, 165, 6),
        new T.MeshStandardMaterial({ color: 0x243242, transparent: true }),
      )
      cable.rotation.z = Math.PI / 2
      cable.position.y = 2.9
      rig.add(cable)
    }
  })
  return {
    update(f, x, y, s) {
      rig.visible = !!frame && !!f && !f.reduced
      if (!rig.visible) return
      rig.position.set(x, y + 4.92, -s)
      const open = smoothstep(f.t, -0.64, -0.45)
      const width = 0.35 + 0.4 * open
      frame.children[0].position.x = width
      frame.children[1].position.x = -width
      frame.scale.x = f.solo ? 1 : 0.84
      const retract = smoothstep(f.t, -0.53, -0.23)
      frame.children[0].scale.y = frame.children[1].scale.y = 1 - 0.98 * retract
      frame.position.x = f.dx + 32 * Math.max(0, f.t + 0.31) ** 2
      if (cable) cable.material.opacity = smoothstep(f.left, 0, 0.21)
      if (!f.solo) {
        if (!spray) {
          spray = makePuff()
          spray.puff.position.y = -4.92
          rig.add(spray.puff)
        }
        spray.update(f.t, f.burst)
      }
    },
  }
}
