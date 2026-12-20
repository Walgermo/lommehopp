import * as T from 'three/webgpu'
import { height } from './physics.js'
import { rock, sample } from './fjell-lines.js'

// Practice markers are deliberately outside the collision world. They never
// change the physics used to verify a Classic time.
export function fjellMarkers(event, mount, marks) {
  const root = new T.Group()
  const group = new T.Group()
  const post = new T.CylinderGeometry(0.055, 0.075, 2.8, 6)
  const flag = new T.BoxGeometry(0.68, 0.52, 0.08)
  const white = new T.MeshBasicMaterial({ color: 0xf7fcff })
  const colors = marks.map((_, i) => (i % 2 ? 0x0083db : 0xff4b19))
  const flags = colors.map((color) => new T.MeshBasicMaterial({ color }))
  for (const [i, mark] of marks.entries()) {
    for (const dir of [-1, 1]) {
      const x = mark.x + dir * mark.radius
      const y = height(x, mark.s)
      const pole = new T.Mesh(post, white)
      pole.position.set(x, y + 1.25, -mark.s)
      const pennant = new T.Mesh(flag, flags[i])
      pennant.position.set(x + dir * 0.3, y + 2.3, -mark.s)
      root.add(pole, pennant)
    }
  }
  if (event === 'rock') {
    const foam = new T.Mesh(
      new T.DodecahedronGeometry(1, 1),
      new T.MeshStandardMaterial({
        color: 0x4c6174,
        roughness: 0.8,
        flatShading: true,
      }),
    )
    foam.position.set(rock.x, height(rock.x, rock.s), -rock.s)
    foam.scale.set(rock.radius, rock.height, 1.2)
    root.add(foam)
    const stripe = new T.Mesh(new T.BoxGeometry(rock.radius * 2, 0.12, 0.28), flags[0])
    stripe.position.copy(foam.position)
    stripe.position.y += rock.height
    root.add(stripe)
  }
  // A translucent single ski and cap mark the pace without hiding the rider.
  const material = new T.MeshBasicMaterial({
    color: 0x02b6f5,
    transparent: true,
    opacity: 0.54,
    depthWrite: false,
  })
  const ski = new T.Mesh(new T.BoxGeometry(0.29, 0.075, 1.8), material)
  const shell = new T.Mesh(new T.CapsuleGeometry(0.14, 0.49, 3, 7), material)
  shell.rotation.x = -0.4
  shell.position.set(0, 0.52, -0.12)
  const helmet = new T.Mesh(new T.SphereGeometry(0.17, 9, 6), material)
  helmet.position.set(0, 1, -0.33)
  group.add(ski, shell, helmet)
  group.visible = false
  root.add(group)
  root.visible = false
  mount(root)
  const at = [],
    ahead = []
  return {
    state(active) {
      if (active) flags.forEach((material, i) => material.color.setHex(colors[i]))
      root.visible = active
      group.visible = false
    },
    crossed(i, clear) {
      flags[i].color.setHex(clear ? 0x27e6ab : 0xb51643)
    },
    update(r, pb) {
      group.visible = !!pb && r.tick < pb.ticks
      if (!group.visible) return
      const [x, s, y] = sample(pb, r.tick, at)
      sample(pb, r.tick + 4, ahead)
      group.position.set(x, y + 0.08, -s)
      group.rotation.set(
        Math.atan2(ahead[2] - y, ahead[1] - s),
        -Math.atan2(ahead[0] - x, ahead[1] - s),
        0,
        'YXZ',
      )
      material.opacity = Math.min(0.54, Math.hypot(x - r.x, s - r.s) * 0.65)
    },
  }
}
