import * as T from 'three/webgpu'
import { raceFabric } from './gpu/race-fabric.js'
import { height, HZ } from './physics.js'
import { rock, sample } from './fjell-lines.js'

// Moulded socket, flexible shaft and retaining collars in a single mesh.
// Keep the reflective bands bright and the buried end blue in shadow.
function gatePole() {
  const sections = [
    [0.1, -0.18, 0x152d48],
    [0.125, 0.06, 0x2c4862],
    [0.095, 0.14, 0x183854],
    [0.09, 0.45, 0x24558a],
    [0.09, 0.46, 0xd7ecff],
    [0.09, 0.56, 0xffffff],
    [0.09, 0.57, 0x173961],
    [0.09, 0.64, 0x214877],
    [0.064, 0.67, 0xd8e6fa],
    [0.052, 1.98, 0xffffff],
    [0.068, 2.01, 0x193955],
    [0.068, 2.08, 0x214877],
    [0.049, 2.1, 0xf7fcff],
    [0.049, 2.5, 0xffffff],
    [0.068, 2.53, 0x214877],
    [0.068, 2.61, 0x193955],
    [0.046, 2.65, 0xe1edff],
    [0, 2.66, 0xffffff],
  ]
  const post = new T.LatheGeometry(
    sections.map(([radius, y]) => new T.Vector2(radius, y)),
    8,
  )
  const tint = new T.Color()
  const color = new T.Float32BufferAttribute(new Float32Array(post.attributes.position.count * 3), 3)
  for (let i = 0; i < color.count; i++) {
    tint.setHex(sections[i % sections.length][2])
    color.setXYZ(i, tint.r, tint.g, tint.b)
  }
  post.setAttribute('color', color)
  return post
}

// Bake the folding into the fabric. Sway about the fixed hoist rather
// than rebuilding eight sets of normals for every physics substep.
function gatePanel() {
  const flag = new T.PlaneGeometry(0.68, 0.52, 12, 4)
  const { position, uv } = flag.attributes
  for (let i = 0; i < position.count; i++) {
    const u = uv.getX(i)
    const fold = Math.sin(9 * u - uv.getY(i) * 1.4)
    position.setXYZ(i, u * 0.65, position.getY(i) - u * u * 0.068, u * (fold * 0.062 - 0.08))
  }
  flag.computeVertexNormals()
  return flag
}

function foamMarker() {
  const g = new T.DodecahedronGeometry(1, 2)
  const p = g.attributes.position
  const tint = new T.Color()
  const frost = new T.Color(0xeafbff)
  const color = new T.Float32BufferAttribute(new Float32Array(p.count * 3), 3)
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i)
    const edge = y + 0.14 * Math.sin(13 * x + 3 * z) + 0.08 * Math.cos(19 * z)
    tint.setHex(0x536c83).multiplyScalar(0.5 + 0.5 * y)
    tint.lerp(frost, T.MathUtils.smoothstep(edge, 0.65, 0.84))
    color.setXYZ(i, tint.r, tint.g, tint.b)
  }
  g.setAttribute('color', color)
  return new T.Mesh(g, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, flatShading: true }))
}

// Practice markers are deliberately outside the collision world. They never
// change the physics used to verify a Classic time.
export function fjellMarkers(event, mount, marks) {
  const root = new T.Group()
  const group = new T.Group()
  const colors = marks.map((_, i) => (i % 2 ? 0x0083db : 0xff4b19))
  const panels = []
  const flags = []
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  if (marks.length) {
    const post = gatePole()
    const flag = gatePanel()
    const white = new T.MeshPhongMaterial({ vertexColors: true, shininess: 44 })
    const map = raceFabric((ctx) => {
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, 440, 320)
      ctx.strokeStyle = '#aeaeae'
      ctx.lineWidth = 32
      for (const x of [108, 198]) {
        ctx.beginPath()
        ctx.moveTo(x + 70, 56)
        ctx.lineTo(x, 160)
        ctx.lineTo(x + 70, 264)
        ctx.stroke()
      }
    })
    for (const [i, mark] of marks.entries()) {
      const color = colors[i]
      const dye = new T.MeshPhongMaterial({
        map,
        side: T.DoubleSide,
        color,
        emissive: color,
        emissiveIntensity: 0.34,
        shininess: 6,
      })
      flags.push(dye)
      for (const dir of [-1, 1]) {
        const x = mark.x + dir * mark.radius
        const y = height(x, mark.s)
        const pole = new T.Mesh(post, white)
        pole.position.set(x, y, -mark.s)
        const pennant = new T.Mesh(flag, dye)
        pennant.position.set(x, y + 2.3, -mark.s)
        pennant.scale.x = dir
        pole.castShadow = pennant.castShadow = true
        root.add(pole, pennant)
        panels.push(pennant)
      }
    }
  }
  if (event === 'rock') {
    const foam = foamMarker()
    foam.castShadow = foam.receiveShadow = true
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
  function recolor(i, color) {
    flags[i].color.setHex(color)
    flags[i].emissive.copy(flags[i].color)
  }
  const at = [],
    ahead = []
  return {
    state(active) {
      if (active) colors.forEach((color, i) => recolor(i, color))
      root.visible = active
      group.visible = false
    },
    crossed(i, clear) {
      recolor(i, clear ? 0x27e6ab : 0xb51643)
    },
    update(r, pb) {
      const t = reduced.matches ? 0 : r.tick / HZ
      for (let i = 0; i < panels.length; i++) {
        const panel = panels[i]
        const phase = 6 * t + panel.position.z * 0.08 + panel.position.x * 0.22
        panel.rotation.y = panel.scale.x * (0.2 * Math.sin(phase) + 0.08 * Math.sin(phase * 2.7))
      }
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
