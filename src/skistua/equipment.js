import { createScarf } from './scarf.js'
import { t as tr } from '../i18n.js'
import * as T from 'three/webgpu'
import {
  Fn,
  If,
  float,
  vec3,
  uniform,
  varying,
  positionLocal,
  reference,
  mod,
  mix,
  select,
  materialColor,
} from 'three/tsl'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
const options = (label, ...choices) => ({ label, choices })
export const parts = {
  body: options(tr('Kropp'), tr('Moderne'), tr('Klassiker'), tr('Alpinist')),
  suit: options(tr('Drakt'), 'Original', tr('Striper'), tr('Tofarget')),
  head: options(tr('Hodeplagg'), tr('Hjelm'), tr('Topplue'), tr('Skilue')),
  skis: options('Ski', 'Racing', tr('Dobbel linje'), tr('Ensfarget')),
  boots: options(tr('Skisko'), tr('Spenner'), tr('Klassisk'), tr('Alpint')),
  goggles: options(tr('Briller'), 'Original', tr('Speilvisir'), tr('Snøbriller')),
  lamp: options(tr('Hodelykt'), tr('Ingen'), tr('Kompakt'), tr('Dobbel')),
  gloves: options(tr('Hansker'), 'Original', tr('Votter'), 'Racing'),
  bindings: options(tr('Binding'), 'Original', tr('Bøyle'), tr('Fjær')),
}
// Illustrative bench parameters only. No competitive advantage.
export const profiles = [
  { mass: 84, flex: tr('Middels'), rebound: 31, stiffness: 19, damping: 0.31 },
  { mass: 72, flex: tr('Myk'), rebound: 24, stiffness: 12, damping: 0.37 },
  { mass: 93, flex: tr('Stiv'), rebound: 38, stiffness: 29, damping: 0.26 },
]
function group(parent, x = 0, y = 0, z = 0) {
  const node = new T.Group()
  if (parent) parent.add(node)
  node.position.set(x, y, z)
  return node
}
function material(color, roughness = 0.42, metalness = 0.06) {
  return new T.MeshStandardNodeMaterial({ color, roughness, metalness })
}
function shape(parent, geom, mat, x, y, z) {
  const o = new T.Mesh(geom, mat)
  o.position.set(x, y, z)
  parent.add(o)
  return o
}
const sphere = new T.SphereGeometry(1, 20, 12)
function oval(parent, mat, x, y, z, a, b, c) {
  const o = shape(parent, sphere, mat, x, y, z)
  o.scale.set(a, b, c)
  return o
}
function box(parent, mat, x, y, z, w, h, d, r = 0.006) {
  return shape(parent, new RoundedBoxGeometry(w, h, d, 2, r), mat, x, y, z)
}
function wire(parent, mat, r, ...points) {
  const path = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)))
  return shape(parent, new T.TubeGeometry(path, points.length * 4, r, 7, false), mat, 0, 0, 0)
}
function band(parent, mat, y, w, d, h) {
  const o = shape(parent, new T.CylinderGeometry(1, 1, h, 48), mat, 0, y, 0)
  o.scale.set(w, 1, d)
  return o
}
const navy = material(0x0b1726, 0.32),
  silver = material(0xb4bfca, 0.24, 0.86),
  ivory = material(0xfff4dc)
const sides = [-1, 1]
function lampKit(style, mat) {
  const lamp = group()
  if (!style) return lamp
  band(lamp, navy, 0.076, 0.176, 0.195, 0.054)
  band(lamp, mat, 0.076, 0.178, 0.197, 0.025)
  const lens = material(0xbee7fc, 0.08, 0.3)
  lens.emissive.set(0xffe7bf)
  lens.emissiveIntensity = 1.2
  box(lamp, navy, 0, 0.076, -0.192, style === 1 ? 0.137 : 0.192, 0.092, 0.058, 0.017)
  box(lamp, mat, 0, 0.076, -0.212, style === 1 ? 0.135 : 0.182, 0.084, 0.032, 0.013)
  const count = style === 1 ? [0] : [-1, 1]
  for (const s of count) {
    const x = s * 0.043
    for (const [m, r, z, h] of [
      [navy, 0.04, -0.226, 0.032],
      [silver, 0.034, -0.242, 0.009],
      [lens, 0.026, -0.248, 0.008],
    ]) {
      shape(lamp, new T.CylinderGeometry(r, r, h, 24), m, x, 0.076, z).rotation.x = Math.PI / 2
    }
  }
  box(lamp, navy, 0, 0.073, 0.196, 0.115, 0.062, 0.037)
  box(lamp, mat, 0, 0.073, 0.213, 0.102, 0.047, 0.012)
  return lamp
}
function gogglesKit(style, mat) {
  const set = group()
  if (!style) return set
  band(set, navy, -0.024, 0.186, 0.197, 0.043)
  band(set, ivory, -0.022, 0.188, 0.198, 0.011)
  // Sewn edge and a sliding buckle on the rear of the elastic strap.
  band(set, ivory, -0.04, 0.187, 0.198, 0.003)
  box(set, navy, 0, -0.024, 0.199, 0.078, 0.057, 0.012)
  for (const s of sides) box(set, silver, 0.024 * s, -0.024, 0.206, 0.006, 0.046, 0.006)
  const lens = style === 1 ? [0] : sides
  for (const side of lens) {
    const frame = group(set, side * 0.081, -0.032, style === 2 ? -0.229 : -0.214)
    frame.rotation.y = -side * 0.46
    if (style === 1) {
      // Rounded corners plus subdivisions across the entire cylindrical lens.
      for (const [m, w, h, z] of [
        [navy, 0.185, 0.074, -0.052],
        [mat, 0.174, 0.061, -0.06],
      ]) {
        const geo = new T.BoxGeometry(2, 2, 0.017, 36, 18, 1)
        const v = geo.attributes.position
        for (let i = 0; i < v.count; i++) {
          const u = v.getX(i),
            y = v.getY(i) * h
          const r = 0.031
          const k = Math.max(0, Math.abs(y) - h + r)
          const x = u * (w - r + Math.sqrt(Math.max(0, r * r - k * k)))
          const dip = 0.018 * Math.exp(-Math.pow(x / 0.036, 2)) * Math.max(0, -y / 0.06)
          v.setXYZ(i, x, y + dip, v.getZ(i) + 2.92 * x * x)
        }
        geo.computeVertexNormals()
        shape(frame, geo, m, 0, 0, z)
      }
    } else {
      oval(frame, navy, 0, 0, 0, 0.09, 0.069, 0.048)
      oval(frame, silver, 0, 0, -0.011, 0.084, 0.061, 0.044)
      oval(frame, mat, 0, 0, -0.019, 0.078, 0.055, 0.042)
    }
  }
  if (style === 2) box(set, navy, 0, -0.021, -0.247, 0.052, 0.027, 0.023)
  return set
}
function bindKit(style, mat) {
  const g = group()
  for (const s of sides) {
    const x = 0.176 * s
    box(g, mat, x, 0.044, -0.065, 0.038, 0.036, 0.424)
    for (const z of [0.123, -0.257]) oval(g, silver, x, 0.062, z, 0.011, 0.004, 0.011)
    if (style === 0) continue
    box(g, navy, x, 0.068, -0.202, 0.041, 0.048, 0.093)
    box(g, mat, x, 0.066, 0.088, 0.043, 0.047, 0.101)
    if (style === 2) {
      const points = []
      for (let i = 0; i <= 96; i++) {
        const a = (i * Math.PI) / 4
        points.push([x + 0.018 * Math.cos(a), 0.077 + 0.018 * Math.sin(a), -0.155 + (0.19 * i) / 96])
      }
      wire(g, silver, 0.005, ...points)
    }
  }
  if (style) {
    wire(
      g,
      silver,
      0.012,
      [-0.176, 0.069, -0.2],
      [-0.167, 0.097, -0.215],
      [0, 0.103, -0.232],
      [0.167, 0.097, -0.215],
      [0.176, 0.069, -0.2],
    )
    box(g, mat, 0, 0.088, -0.236, 0.214, 0.046, 0.041, 0.012)
    wire(
      g,
      silver,
      0.012,
      [-0.176, 0.066, 0.09],
      [-0.16, 0.087, 0.116],
      [0, 0.085, 0.124],
      [0.16, 0.087, 0.116],
      [0.176, 0.066, 0.09],
    )
    box(g, navy, 0, 0.09, 0.123, 0.132, 0.05, 0.036)
    box(g, mat, 0, 0.097, 0.14, 0.093, 0.028, 0.019)
  }
  return g
}
function gloveKit(s, style, mat) {
  const g = group()
  // Centred on the original wrist socket in forearm coordinates.
  const x = 0.184 * s
  if (style === 0) return g
  oval(g, mat, x, 0.616, 0.056, 0.053, 0.097, 0.081)
  oval(g, mat, x - 0.04 * s, 0.621, 0.015, 0.026, 0.055, 0.029).rotation.x = 0.25
  oval(g, style === 1 ? ivory : navy, x, 0.679, 0.057, 0.059, 0.031, 0.081)
  wire(
    g,
    style === 1 ? navy : ivory,
    0.0025,
    [x + s * 0.036, 0.678, -0.008],
    [x + s * 0.06, 0.678, 0.057],
    [x + s * 0.036, 0.678, 0.122],
  )
  if (style === 2) {
    for (let i = 0; i < 3; i++)
      oval(g, i === 1 ? mat : ivory, x + 0.05 * s, 0.63 - i * 0.023, 0.056, 0.009, 0.009, 0.043)
    oval(g, silver, x + 0.045 * s, 0.671, 0.056, 0.018, 0.014, 0.032)
  }
  return g
}
function preparePrint(body, pattern) {
  body.traverse((m) => {
    if (!m.isMesh || m.material.name !== 'Rubber') return
    const printing = varying(vec3(), 'printPos')
    const patternU = reference('value', 'float', pattern)
    const nodeMat = new T.MeshStandardNodeMaterial()
    nodeMat.copy(m.material)
    nodeMat.name = m.material.name
    nodeMat.positionNode = Fn(() => {
      printing.assign(positionLocal)
      return positionLocal
    })()
    nodeMat.colorNode = Fn(() => {
      const line = printing.y.sub(printing.x.mul(0.34))
      const col = materialColor.toVar()
      If(patternU.greaterThan(1.5), () => {
        If(line.lessThan(0.87), () => {
          col.assign(vec3(0.007, 0.018, 0.055))
        }).ElseIf(line.lessThan(0.92), () => {
          col.assign(vec3(0.96, 0.91, 0.82))
        })
      }).ElseIf(patternU.greaterThan(0.5).and(line.greaterThan(0.28)).and(mod(line, 0.245).lessThan(0.051)), () => {
        col.assign(vec3(0.98, 0.93, 0.82))
      })
      return col
    })()
    m.material = nodeMat
  })
}
function map(w, h) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  return canvas.getContext('2d')
}
export function createGear(models, rig, palette, onLand = () => {}) {
  const base = models.slice(0, 3)
  const heads = [models[0], models[1], models[3]].map((o) => o.getObjectByName('head'))
  const headFrames = base.map((o) => o.getObjectByName('head').clone(false))
  const sockets = base.map((o) => o.getObjectByName('head').position.clone())
  const skis = models[0].getObjectByName('ski')
  const lacquer = skis.getObjectByName('ski_Lacquer').material
  const decal = map(192, 1024),
    deck = new T.CanvasTexture(decal.canvas)
  deck.flipY = false
  deck.colorSpace = T.SRGBColorSpace
  deck.anisotropy = 4
  function paintSki(style, c) {
    decal.fillStyle = palette[c]
    decal.fillRect(0, 0, 192, 1024)
    const ink = c === 1 || c === 2 ? '#101e32' : '#ffffff'
    if (style === 0) {
      decal.fillStyle = ink
      decal.fillRect(7, 0, 4, 1024)
      decal.fillRect(181, 0, 4, 1024)
      for (let i = 0; i < 3; i++) {
        decal.beginPath()
        const y = 152 + i * 44
        decal.moveTo(0, y)
        decal.lineTo(96, y - 56)
        decal.lineTo(192, y)
        decal.lineTo(192, y + 26)
        decal.lineTo(96, y - 30)
        decal.lineTo(0, y + 26)
        decal.fill()
      }
      decal.save()
      decal.fillStyle = ink
      decal.translate(94, 845)
      decal.rotate(-Math.PI / 2)
      decal.scale(-1, 1)
      decal.font = 'bold 38px sans-serif'
      decal.textAlign = 'center'
      decal.fillText('LOMMEHOPP', 0, 12)
      decal.restore()
    } else if (style === 1) {
      decal.fillStyle = ink
      decal.fillRect(27, 0, 18, 1024)
      decal.fillRect(53, 0, 8, 1024)
    }
    deck.needsUpdate = true
    lacquer.map = deck
  }
  const sled = group(rig),
    ankle = group(sled, 0, 0.162, 0),
    mount = group(ankle, 0, -0.162, 0)
  const boots = base.map((o) => ['bootL', 'bootR'].map((name) => o.getObjectByName(name)))
  const bodies = base.map((o) => {
    const body = group()
    body.add(...o.children.filter((c) => !['head', 'ski', 'bootL', 'bootR'].includes(c.name)))
    return body
  })
  const print = { value: 0 }
  bodies.forEach((body) => preparePrint(body, print))
  const tint = {
    gloves: material(0xffffff),
    bindings: material(0xffffff, 0.22, 0.44),
    // MeshPhysicalNodeMaterial + r187 thickness min/max (Range deprecated).
    goggles: new T.MeshPhysicalNodeMaterial({
      name: 'Aurora',
      roughness: 0.12,
      metalness: 0.52,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
      iridescence: 0.44,
      iridescenceIOR: 1.38,
      iridescenceThicknessMinimum: 220,
      iridescenceThicknessMaximum: 430,
    }),
    lamp: material(0xffffff),
  }
  const kits = (fn) => [0, 1, 2].map((i) => fn(i))
  const bindings = kits((i) => bindKit(i, tint.bindings))
  const goggles = kits((i) => gogglesKit(i, tint.goggles))
  const lamps = kits((i) => lampKit(i, tint.lamp))
  const gloves = kits((i) => sides.map((s) => gloveKit(s, i, tint.gloves)))
  const dome = group()
  const headCollar = group()
  mount.add(headCollar)
  const handMounts = sides.map(() => group())
  const lampFix = group()
  const lensMount = group()
  dome.add(lampFix, lensMount)
  const collar = group()
  const wool = material(0xffffff, 0.87, 0)
  band(collar, wool, 0, 0.155, 0.153, 0.068)
  band(collar, ivory, 0.019, 0.156, 0.154, 0.007)
  collar.position.set(0, -0.15, 0.089)
  collar.rotation.x = -0.41
  let scarf
  const headRot = heads.map((head) => head.rotation.x)
  const headOptics = heads.map((head) =>
    head.children.filter((m) => m.material?.name === 'Aurora' || m.material?.name.startsWith('SmokedGlass')),
  )
  // The old casting has mittens moulded into its forearm. Recolour only
  // below its cuff in the original local coordinates.
  for (const side of ['L', 'R']) {
    const glove = bodies[1].getObjectByName('forearm' + side + '_Rubber')
    const gloveTint = uniform(tint.gloves.color.clone())
    const prevColor = glove.material.colorNode
    const printing = varying(vec3(), 'glovePrint')
    glove.material.positionNode = Fn(() => {
      printing.assign(positionLocal)
      return positionLocal
    })()
    glove.material.colorNode = Fn(() => {
      const base = prevColor ? vec3(prevColor) : materialColor
      return select(printing.y.lessThan(0.684), gloveTint, base)
    })()
    // Keep tint synced when palette changes.
    glove.material.userData.gloveTint = gloveTint
  }
  // Each joint has a natural angular frequency (rad/s), damping ratio,
  // and a signed impulse gain. The local hinge always returns to its bind pose.
  const joints = []
  function joint(hz, drag, gain, render) {
    joints.push({ hz, drag, gain, render, x: 0, v: 0 })
  }
  function impulse(k) {
    for (const j of joints) j.v += j.gain * k
  }
  function fitJoints(config, toy) {
    joints.length = 0
    const { head, lamp, goggles: lens, gloves: mitts } = config
    // The neck is just behind the head origin. Accessories rotate with it.
    headCollar.pivot = new T.Vector3(0, -0.08, 0.072)
    joint(
      [26, 17, 21][head] / Math.sqrt(inertia),
      [0.29, 0.34, 0.38][head],
      4.6,
      (x) => (headCollar.rotation.x = x),
    )
    if (lamp) joint(lamp === 2 ? 29 : 37, lamp === 2 ? 0.31 : 0.38, 4.4, (x) => (lampFix.rotation.x = x))
    if (lens) joint(lens === 2 ? 35 : 42, 0.36, 2.5, (x) => (lensMount.rotation.x = x))
    else for (const m of headOptics[head]) joint(46, 0.5, 1.6, (x) => (m.rotation.x = x))
    for (const [i, side] of ['L', 'R'].entries()) {
      // Rotate in the elbow frame even on the Alpine figure's folded arms.
      const arm = toy.getObjectByName('forearm' + side)
      const q = arm.quaternion.clone()
      const delta = new T.Quaternion()
      const hinge = new T.Vector3(0, 0, 0)
      const axis = new T.Vector3(1, 0, 0)
      const pivot = new T.Vector3(sides[i] * 0.211, 0.904, 0.031)
      const position = arm.position.clone()
      const origin = pivot.clone().applyQuaternion(q).add(position)
      joint([19, 16, 24][mitts] + i * 0.4, [0.35, 0.34, 0.39][mitts], -4.3, (x) => {
        if (x === 0) {
          arm.quaternion.copy(q)
          arm.position.copy(position)
          return
        }
        arm.quaternion.copy(q).multiply(delta.setFromAxisAngle(axis, x))
        arm.position.copy(origin).sub(hinge.copy(pivot).applyQuaternion(arm.quaternion))
      })
    }
    // Compress the flexible suit from the ankle instead of scaling the ski.
    joint(25, profile.damping + 0.15, 0.84, (x) => (ankle.scale.y = 1 + x))
  }
  let profile = profiles[0],
    angle = 0,
    angular = 0,
    velocity = 0,
    height = 0,
    elapsed = 0,
    active = false
  let inertia = 1,
    bounce = 0.3,
    spring = 15
  function apply(config, preview = true) {
    const {
      body,
      suit,
      head,
      skis: style,
      boots: shoes,
      gloves: mitts,
      bindings: bind,
      goggles: lens,
      lamp,
      colors,
    } = config
    reset()
    profile = profiles[body]
    const color = (key) => palette[colors[key] ?? 7]
    for (const key of Object.keys(tint)) tint[key].color.set(color(key))
    // Remove accessories before tinting the original meshes. Shared material
    // instances on the removable hardware must stay independent of the suit.
    handMounts.forEach((o) => o.removeFromParent())
    const toy = bodies[body]
    toy.traverse((m) => {
      if (m.material?.name === 'Rubber') m.material.color.set(color('suit'))
      else if (m.name.startsWith('forearm') && m.material?.name === 'Navy')
        m.material.color.set(color('gloves'))
    })
    print.value = suit
    mount.clear()
    mount.add(toy, headCollar)
    for (const [i, side] of ['L', 'R'].entries()) {
      const hand = handMounts[i]
      hand.clear()
      hand.add(gloves[mitts][i])
      hand.position.set(body === 1 ? 0.017 * sides[i] : 0, 0, body === 1 ? -0.009 : 0)
      toy.getObjectByName('forearm' + side).add(hand)
      const boot = boots[shoes][i]
      boot.position.y = [0.013, 0.004, 0.002][shoes]
      boot.children.forEach((m) => {
        if (m.material.name === ['Boot', 'Obsidian', 'Alabaster'][shoes]) m.material.color.set(color('boots'))
      })
    }
    headCollar.clear()
    headCollar.position.copy(sockets[body])
    const h = heads[head]
    h.position.set(0, 0, 0)
    h.rotation.x = headRot[head]
    h.children.forEach((m) => {
      if (['Rubber', 'Enamel', 'Earband'].includes(m.material.name)) m.material.color.set(color('head'))
    })
    for (const m of headOptics[head]) {
      m.visible = lens === 0
      m.material.color.set(color('goggles'))
      m.material.roughness = 0.13
      m.material.metalness = 0.48
    }
    headCollar.add(h, dome)
    if (head === 1) {
      wool.color.set(color('suit'))
      headCollar.add(collar)
      if (preview) {
        scarf ??= createScarf()
        scarf.fit(color('suit'), body)
        headCollar.add(scarf.mesh)
      }
    }
    dome.rotation.copy(h.rotation)
    lampFix.clear()
    lampFix.add(lamps[lamp])
    lampFix.position.set(0, head === 1 ? 0.018 : 0, 0)
    lampFix.scale.set(head === 1 ? 0.981 : 1, 1, head === 1 ? 0.98 : 1.02)
    lensMount.clear()
    lensMount.add(goggles[lens])
    lensMount.position.set(0, head === 1 ? -0.021 : 0, head === 1 ? -0.011 : 0)
    lensMount.scale.setScalar(head === 1 ? 0.94 : 1)
    sled.clear()
    sled.add(ankle, skis, bindings[bind], ...boots[shoes])
    paintSki(style, colors.skis)
    // Headgear changes inertia around the ankle. A stiffer boot and a
    // spring binding change how quickly the casting settles on impact.
    inertia = (profile.mass + [0, -3, -1][head] + lamp * 2 + lens) / 84
    spring = (profile.stiffness + [0, -1, 3][shoes] + [0, 1, 2][bind]) / inertia
    bounce = profile.rebound * 0.01 + [0, -0.03, 0.05][bind]
    fitJoints(config, toy)
  }
  function reset() {
    elapsed = height = angle = velocity = angular = 0
    active = false
    for (const j of joints) {
      j.x = j.v = 0
      j.render(0)
    }
    sled.position.y = ankle.rotation.x = headCollar.rotation.x = 0
  }
  function test() {
    reset()
    active = true
    velocity = 0.54 / Math.sqrt(inertia)
    angular = 2.6 / inertia
    impulse(0.27 / inertia)
  }
  function update(dt, time = 0) {
    if (scarf?.mesh.parent) scarf.move(time, Math.min(1, height * 55), 0, angle * 3)
    if (!active) return false
    // Fixed substeps, metres and seconds. A 2.65-unit ski represents 21 cm.
    const step = 1 / 240
    for (let t = Math.min(0.1, dt); t > 0; t -= step) {
      const h = Math.min(step, t)
      elapsed += h
      if (height > 0 || velocity > 0) {
        velocity -= 9.81 * h
        height += velocity * h
        if (height <= 0) {
          height = 0
          onLand(Math.abs(velocity))
          impulse(velocity)
          angular += velocity * 6.2
          velocity = velocity < -0.07 ? -velocity * bounce : 0
        }
      }
      angular -= h * (spring * spring * angle + 2 * profile.damping * spring * angular)
      angle += h * angular
      for (const j of joints) {
        j.v -= h * (j.hz * j.hz * j.x + 2 * j.drag * j.hz * j.v)
        j.x += h * j.v
      }
    }
    sled.position.y = (height * 2.65) / 0.21
    ankle.rotation.x = angle
    for (const j of joints) j.render(j.x)
    if (
      elapsed > 1.92 ||
      (elapsed > 0.5 &&
        Math.abs(angle) < 0.0004 &&
        Math.abs(angular) < 0.011 &&
        !height &&
        joints.every((j) => Math.abs(j.x) < 0.0005 && Math.abs(j.v) < 0.01))
    )
      reset()
    return active
  }
  // Snapshot the fitted parts in the original Blender joint frames.
  // Only meshes move when changing hats or boots. The physics skeleton,
  // ankle pivot, and head anchor remain exactly those of the chosen body.
  function template(config) {
    apply(config, false)
    const root = bodies[config.body].clone()
    const head = headFrames[config.body].clone()
    const socket = headCollar.clone()
    socket.position.set(0, 0, 0)
    socket.quaternion.copy(head.quaternion).invert()
    head.add(socket)
    const ski = skis.clone()
    ski.add(bindings[config.bindings].clone())
    root.add(head, ski)
    for (const shoe of boots[config.boots]) {
      const boot = group(root)
      boot.name = shoe.name
      boot.add(shoe.clone())
    }
    return root
  }
  return {
    template,
    apply,
    update,
    test,
    reset,
    get height() {
      return height
    },
  }
}
