import { hikers } from './banks.js'
import { glovePose } from './spill.js'
import { PICNIC_SCALE } from '../diorama-scale.js'
import { calderaFinish } from '../gpu/caldera.js'
import * as T from 'three/webgpu'
import { Fn, vec3, max, dot, transformDirection, normalView, cameraViewMatrix, vertexColor } from 'three/tsl'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

const navy = 0x132c46,
  cream = 0xffeed2,
  red = 0xc42032,
  gold = 0xf7ad25
const { sin, cos, PI } = Math
const up = new T.Vector3(0, 1, 0)

// The board is the origin. The little scene mirrors as a whole on the opposite bank.
// Batch the stationary geometry and keep the heads, arms and snack articulated.
export function createPicnic(root, picnic) {
  const { x, y, s, side } = picnic
  const scene = new T.Group()
  scene.name = 'Påskepiknik'
  scene.position.set(x, y, -s)
  // Uniform craft scale; negative X mirrors the set onto the opposite bank.
  scene.scale.set(side * PICNIC_SCALE, PICNIC_SCALE, PICNIC_SCALE)
  root.add(scene)

  const wool = new T.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.78 })
  // Snow bounce from the open piste keeps faces legible on the backlit bank.
  wool.emissiveNode = Fn(() => {
    const nSnow = transformDirection(normalView, cameraViewMatrix)
    const bounce = max(0, dot(nSnow, vec3(-side * 0.71, -0.23, 0.665)))
    return vertexColor().rgb.mul(vec3(0.39, 0.44, 0.53)).mul(bounce).mul(0.55)
  })()
  const sphere = new T.SphereGeometry(1, 12, 8)
  const cylinder = new T.CylinderGeometry(1, 1, 1, 16)
  const cube = new T.BoxGeometry()
  const pieces = []
  const pose = new T.Object3D()
  function paint(g, color, x, y, z, rx = 0, ry = 0, rz = 0) {
    pose.position.set(x, y, z)
    if (rx.isQuaternion) pose.quaternion.copy(rx)
    else pose.rotation.set(rx, ry, rz)
    pose.updateMatrix()
    g.applyMatrix4(pose.matrix)
    const tint = new T.Color(color)
    const rgb = new Float32Array(g.attributes.position.count * 3)
    for (let i = 0; i < rgb.length; i += 3) tint.toArray(rgb, i)
    g.setAttribute('color', new T.BufferAttribute(rgb, 3))
    if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i))
    pieces.push(g)
  }
  function ball(c, x, y, z, w, h = w, d = w, ...angles) {
    paint(sphere.clone().scale(w, h, d), c, x, y, z, ...angles)
  }
  function band(c, x, y, z, r, h, d = r) {
    paint(cylinder.clone().scale(r, h, d), c, x, y, z)
  }
  function box(c, x, y, z, w, h, d, ...angles) {
    paint(cube.clone().scale(w, h, d), c, x, y, z, ...angles)
  }
  function bake(x = 0, y = 0, z = 0) {
    const mesh = new T.Mesh(mergeGeometries(pieces), wool)
    pieces.length = 0
    mesh.receiveShadow = mesh.castShadow = true
    mesh.position.set(x, y, z)
    scene.add(mesh)
    return mesh
  }

  // The cutting board sits just below the blanket on the snowy lip.
  paint(new RoundedBoxGeometry(3.56, 0.29, 3.4, 2, 0.12), 0xe7ad65, 0, -0.145, 0)
  for (const u of [-1.54, 1.54]) box(0xab5224, u, 0, 0, 0.075, 0.012, 3.25)
  // Weave and soft pressure folds on the picnic blanket. Bake occlusion into the warp.
  const rug = new T.PlaneGeometry(15.2, 12.8, 76, 64).rotateX(-PI / 2)
  const pos = rug.attributes.position
  const plaid = new Uint8Array(256 * 256 * 4)
  function stripe(i) {
    const u = Math.abs((i % 64) - 32)
    return u < 2 || (u > 12 && u < 15) ? 225 : u < 10 ? 70 : 147
  }
  for (let j = 0; j < 256; j++)
    for (let i = 0; i < 256; i++) {
      const a = stripe(i),
        b = stripe(j),
        v = (a + b + ((i + j) % 4 < 2 ? a : b)) / 3
      const fade = 0.91 + 0.09 * sin(i * 19 + j * 47)
      plaid.set(
        [v * fade, (v > 155 ? v - 40 : v * 0.25) * fade, (v > 155 ? v - 65 : 22 + v * 0.2) * fade, 255],
        (i + j * 256) * 4,
      )
    }
  const weave = new T.DataTexture(plaid, 256, 256)
  weave.colorSpace = T.SRGBColorSpace
  weave.generateMipmaps = true
  weave.needsUpdate = true
  weave.magFilter = T.LinearFilter
  weave.minFilter = T.LinearMipmapLinearFilter
  weave.wrapS = weave.wrapT = T.RepeatWrapping
  weave.repeat.set(1.6, 1.35)
  const shade = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + 9.3,
      z = pos.getZ(i) - 7.37
    const fold = 0.076 * sin(x * 2.8 + sin(z * 3.3)) + 0.031 * cos(x * 6.8 + z * 2)
    pos.setXYZ(i, x + 0.04 * sin(z * 3), fold - 0.025, z + 0.04 * sin(x * 4))
    let ao = 0.96 + fold
    for (const [u, w, r] of [
      [11.6, -2.12, 1],
      [9.53, -2.1, 0.8],
      [4.5, -3, 2.3],
      [5, -10, 3.1],
      [12, -9, 3.8],
    ]) {
      ao *= 1 - 0.76 * Math.exp(-((x - u) ** 2 + (z - w) ** 2) / (r * r))
    }
    shade.fill(ao, 3 * i, 3 * i + 3)
  }
  rug.computeVertexNormals()
  rug.setAttribute('color', new T.BufferAttribute(shade, 3))
  // Keep the tartan dye and the baked folds under the finer linen weave.
  const tartan = new T.MeshStandardNodeMaterial({ map: weave, vertexColors: true, side: T.DoubleSide })
  calderaFinish(tartan, 'linen', { repeat: [4.75, 4], strength: 0.32, contrast: 0.56, roughness: 0.55 })
  const blanket = new T.Mesh(rug, tartan)
  blanket.receiveShadow = true
  scene.add(blanket)
  for (let i = 0; i < 86; i++) {
    const x = 1.8 + i * 0.176
    box(i % 3 ? cream : red, x, -0.09, -0.84, 0.065, 0.045, 0.48 + sin(i) * 0.18, -0.2, 0.15 * sin(i * 6.8))
  }
  // Fluted thermos, hot cocoa in an enamel mug and a small Norwegian flag.
  band(red, 11.6, 2, -2.12, 0.87, 4)
  for (const h of [0.2, 3.72]) band(cream, 11.6, h, -2.12, 0.89, 0.14)
  band(navy, 11.6, 4.02, -2.12, 0.71, 0.29)
  band(0xb7c9d6, 11.6, 4.52, -2.12, 0.84, 0.77)
  for (let i = 0; i < 20; i++) {
    const a = (PI * i) / 10
    band(0x8497a3, 11.6 + cos(a) * 0.84, 4.49, -2.12 + sin(a) * 0.84, 0.032, 0.56)
  }
  function cocoa(x, y, z) {
    band(cream, x, y, z, 0.71, 1.24)
    band(navy, x, y + 0.63, z, 0.76, 0.12)
    band(0x572c1e, x, y + 0.7, z, 0.64, 0.03)
    paint(new T.TorusGeometry(0.37, 0.11, 6, 14), navy, x + 0.71, y, z)
    for (const dir of [-1, 1]) ball(red, x + dir * 0.1, y, z + 0.68, 0.13, 0.26, 0.04, 0, 0, -dir * 0.64)
  }
  cocoa(9.53, 0.66, -2.1)
  band(0xa66638, 18.1, 6.65, -10.4, 0.085, 14.6)
  ball(gold, 18.1, 14, -10.4, 0.17)
  box(red, 20.3, 11.95, -10.4, 4.4, 3.2, 0.06)
  for (const [color, width, d] of [
    [cream, 0.8, 0.08],
    [navy, 0.4, 0.11],
  ]) {
    box(color, 20.3, 11.95, -10.4, 4.4, width, d)
    box(color, 19.7, 11.95, -10.4, width, 3.2, d + 0.01)
  }
  bake()

  // The knitted hats, faces, gaiters, waterproofs and boots are modelled in
  // Blender. Separate pivots keep the pelvis seated while the chest turns.
  const charcoal = 0x17212d
  const v = (x, y, z) => new T.Vector3(x, y, z)
  const cached = {}
  function piece(parent, name) {
    const mesh = new T.Mesh((cached[name] ??= hikers[name].clone()), wool)
    mesh.name = name
    mesh.receiveShadow = mesh.castShadow = true
    parent.add(mesh)
    return mesh
  }
  function hiker(name, x, z, size, angle) {
    const kid = name === 'Kid'
    const origin = new T.Group()
    origin.position.set(x, 0, z)
    origin.scale.setScalar(size)
    origin.rotation.y = angle
    origin.updateMatrix()
    scene.add(origin)
    const toLocal = origin.matrix.clone().invert()
    piece(origin, name + 'Legs')
    const body = piece(origin, name + 'Torso')
    const head = piece(body, name + 'Head')
    head.position.set(0, 8.35, kid ? 2.33 : 0.8)
    if (kid) head.scale.setScalar(1.28)
    const hip = kid ? 2.44 : 1.28
    const pivot = v(0, hip, 0)
    function lean(pitch, yaw, roll) {
      body.rotation.set(pitch, yaw, roll, 'YXZ')
      body.position.copy(pivot).applyQuaternion(body.quaternion).negate().add(pivot)
      body.updateMatrix()
    }
    // Two-bone IK in hip space. The wrist follows its prop independently
    // of shoulder rotation. Bend outward and down, with a soft reach limit.
    function arm(dir) {
      const upper = piece(origin, name + 'Upper'),
        lower = piece(origin, name + 'Lower')
      const a = v(),
        axis = v(),
        elbow = v(),
        delta = v(),
        pole = v()
      function point(mesh, p, q, length) {
        delta.subVectors(q, p)
        mesh.position.copy(p)
        mesh.scale.y = delta.length() / length
        mesh.quaternion.setFromUnitVectors(up, delta.normalize())
      }
      return (wrist) => {
        a.set(2.27 * dir, 7.25, kid ? 1.64 : 0.42).applyMatrix4(body.matrix)
        const d = Math.max(0.01, axis.subVectors(wrist, a).length())
        axis.normalize()
        const along = Math.min(d * 0.56, (d * d + 3.48 ** 2 - 3.35 ** 2) / (2 * d))
        const bend = Math.sqrt(Math.max(0.002, 3.48 ** 2 - along ** 2))
        pole.set(dir * (kid ? 0.83 : 0.5), -1, kid ? -0.51 : -0.17)
        pole.addScaledVector(axis, -pole.dot(axis)).normalize()
        elbow.copy(a).addScaledVector(axis, along).addScaledVector(pole, bend)
        point(upper, a, elbow, 3.48)
        point(lower, elbow, wrist, 3.35)
      }
    }
    return { head, origin, body, lean, toLocal, left: arm(-1), right: arm(1) }
  }
  if (!hikers.DadHead) return () => {}
  const dad = hiker('Dad', 5.02, -11.77, 1.05, -0.12)
  const mum = hiker('Mum', 13.49, -9.55, 0.96, -0.76)
  const kid = hiker('Kid', 5.19, -3.42, 0.642, -0.96)
  // Hands move with the enamel mug. A small thumb wraps over each grip.
  cocoa(0, 0, 0)
  for (const d of [-1, 1]) {
    ball(charcoal, d * 0.944, -0.093, 0, 0.464, 0.54, 0.45)
    for (let i = 0; i < 4; i++)
      ball(charcoal, d * 0.807, 0.15 - 0.174 * i, 0.36, 0.31, 0.112, 0.18, 0, d * 0.48, d * 0.14)
    ball(charcoal, d * 0.75, 0.259, 0.36, 0.18, 0.28, 0.15, 0, 0, d * 0.7)
  }
  const cup = bake()
  mum.origin.add(cup)
  function restingHand(person, p, colour) {
    ball(colour, 0, 0, 0, 0.63, 0.44, 0.52)
    ball(colour, -0.25, 0.16, 0.4, 0.31, 0.2, 0.31)
    const hand = bake()
    person.origin.add(hand)
    hand.position.copy(p)
    hand.rotation.z = 0.27
    return p.add(v(0.46, 0.08, -0.12))
  }
  const adultGrip = restingHand(dad, v(0.59, 4.85, 4.69), charcoal)
  const childGrip = restingHand(kid, v(-1.20, 2.29, 3.86), red)
  // Open wrapper. Four wafer fingers protrude through crumpled foil. The
  // short end comes away at the bite, revealing pale biscuit layers.
  const width = 0.32
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * width
    box([0xe1291e, 0xffca21, 0x0b9847][i], x, 0, 0, width, 1.3, 0.34)
    box([0xbd231c, 0xfab316, 0x00703c][i], x, -0.69, 0, width, 0.19, 0.15)
    box(0xe4e1d4, x, 0.63, 0.19, width + 0.02, 0.19, 0.051, 0.46, 0, i % 2 ? 0.28 : -0.17)
  }
  // Hand-letter the tiny label in two rows. Mirror the type back on the left bank.
  box(cream, 0, 0.317, 0.177, 0.78, 0.425, 0.038, 0, 0, 0.14 * side)
  const glyph = {
    K: [5, 5, 6, 5, 5],
    V: [5, 5, 5, 5, 2],
    I: [7, 2, 2, 2, 7],
    L: [4, 4, 4, 4, 7],
    U: [5, 5, 5, 5, 7],
    N: [9, 13, 15, 11, 9],
    S: [7, 4, 7, 1, 7],
    J: [7, 1, 1, 5, 7],
  }
  for (const [row, word] of ['KVIKK', 'LUNSJ'].entries()) {
    for (let i = 0; i < word.length; i++) {
      const n = word[i] === 'N' ? 4 : 3
      for (const [j, mask] of glyph[word[i]].entries()) {
        for (let k = 0; k < n; k++) {
          if (!(mask & (1 << (n - k - 1)))) continue
          const x = (i - 2) * 0.135 + (k - (n - 1) / 2) * 0.031
          const y = (0.5 - row) * 0.187 + (2 - j) * 0.031
          box(0xae1012, side * (x + 0.08 * y), 0.31 + y + 0.14 * x, 0.201, 0.034, 0.034, 0.011)
        }
      }
    }
  }
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.221
    const h = [0.54, 0.34, 0.36, 0.61][i]
    paint(new RoundedBoxGeometry(0.217, h, 0.249, 1, 0.028), 0x502111, x, 0.62 + h / 2, 0)
    box(0xce8e48, x, 0.62 + h, 0, 0.159, 0.025, 0.162)
  }
  ball(charcoal, -0.31, -0.33, -0.24, 0.53, 0.69, 0.34, 0, 0, 0.49)
  for (let i = 0; i < 4; i++) ball(charcoal, -0.45, -0.058 - i * 0.182, 0.15, 0.275, 0.11, 0.189, 0, 0, 0.13)
  ball(charcoal, 0.28, -0.19, 0.19, 0.18, 0.38, 0.15, 0.21, 0, -0.52)
  const bar = bake()
  dad.origin.add(bar)
  for (let i = 0; i < 4; i++) {
    const h = [0.13, 0.33, 0.31, 0.06][i]
    paint(
      new RoundedBoxGeometry(0.22, h + 0.055, 0.264, 1, 0.026),
      0x502111,
      (i - 1.5) * 0.221,
      1.263 - h / 2,
      0,
    )
  }
  const bite = bake()
  bar.add(bite)
  for (const d of [-1, 1]) {
    for (let j = 0; j < 2; j++)
      box(0xdca868, d * 0.11, 0.96 + 0.01 * d - 0.043 * j, 0.123, 0.163, 0.021, 0.013)
  }
  const wafers = bake()
  bar.add(wafers)

  ball(red, 0, 0, 0, 0.65, 0.52, 0.54)
  ball(red, 0.12, 0.39, 0.26, 0.27, 0.31, 0.24)
  band(navy, 0, 0.31, -0.17, 0.43, 0.18)
  const mitten = bake()
  const smooth = T.MathUtils.smoothstep
  const grip = v(),
    lips = v(),
    end = v()
  function update(time) {
    const t = time - picnic.at
    const { x, y, s, reach, startle } = glovePose(t)
    const follow = smooth(t, 0.13, 1.12) - smooth(t, 2.75, 4.55)
    // Shift weight over the knees before the mitten sweeps past the board.
    const lean = smooth(t, -0.64, 0.21) - smooth(t, 0.28, 0.92)
    kid.lean(0.032 + 0.43 * lean - 0.035 * startle, -0.19 * reach, -0.035 * lean)
    kid.head.rotation.set(
      0.34 + 0.11 * reach - 0.31 * startle + 0.13 * follow,
      0.12 - 0.29 * follow,
      0.08 * startle,
    )
    kid.head.morphTargetInfluences[0] = startle * 0.68
    mitten.position.set(x, y, -s)
    mitten.rotation.set(-0.12 + 0.37 * reach, -0.18 * lean, 0.29 - 0.55 * reach)
    grip.copy(mitten.position).add(end.set(0.42, 0.26, -0.21).applyQuaternion(mitten.quaternion))
    kid.right(grip.applyMatrix4(kid.toLocal))
    kid.left(childGrip)

    // Catch the spill after the child, bracing the cocoa with both hands.
    const flinch = smooth(t, 0.12, 0.35) - smooth(t, 0.39, 0.99)
    const breath = sin(t * 2.61 + 0.82)
    mum.lean(0.046 - 0.054 * flinch + 0.009 * breath, -0.093 * follow, 0.026 * flinch)
    mum.head.rotation.set(
      0.12 + 0.19 * follow - 0.15 * flinch + 0.013 * breath,
      -0.08 - 0.38 * follow,
      -0.076 + 0.093 * flinch,
    )
    mum.head.morphTargetInfluences[0] = 0.53 * flinch
    cup.position.set(0, 6.23 + 0.042 * breath + 0.16 * flinch, 5.19 - 0.16 * flinch)
    cup.rotation.z = 0.041 * flinch
    mum.left(grip.copy(cup.position).add(end.set(-1.09, -0.08, -0.28)))
    mum.right(grip.copy(cup.position).add(end.set(1.09, -0.08, -0.28)))

    // Lead the hand with the gaze, bring the wafer to the moving lower
    // lip, close the jaw, withdraw the bar in an arc, then chew twice.
    // Fast approaches can give only 0.55 s of warning. Keep the bite inside
    // that window so the chocolate never jumps from chest to mouth on cue.
    const lift = smooth(t, -0.49, -0.093) - smooth(t, 0.15, 0.71)
    const nod = smooth(t, -0.55, -0.15) - smooth(t, 0, 0.49)
    const turn = smooth(t, 0.32, 1.10) - smooth(t, 3.11, 4.8)
    const chew = (0.5 + 0.5 * cos(15 * (t - 0.29))) * (smooth(t, 0.08, 0.22) - smooth(t, 0.81, 1.03))
    dad.lean(0.028 + 0.06 * nod + 0.008 * sin(2.33 * t), -0.097 * turn, 0.029 * nod)
    dad.head.rotation.set(
      0.19 - 0.09 * lift + 0.21 * turn + 0.032 * chew - 0.12 * flinch,
      -0.13 - 0.53 * turn,
      -0.055 * nod,
    )
    dad.head.morphTargetInfluences[0] = smooth(t, -0.27, -0.09) - smooth(t, -0.018, 0.09) + 0.39 * chew
    dad.head.updateMatrix()
    lips.set(0, 0.703, 1.215).applyMatrix4(dad.head.matrix).applyMatrix4(dad.body.matrix)
    bar.rotation.set(-0.14 - 0.73 * lift, -0.08 - 0.065 * lift, -0.25 + 0.16 * lift)
    lips.sub(end.set(0, 1.24, 0).applyQuaternion(bar.quaternion))
    bar.position.set(-1.15, 5.72 + 0.031 * sin(2.33 * t), 5.07).lerp(lips, lift)
    bar.position.z += 0.41 * sin(PI * lift)
    bite.visible = t < 0.064
    wafers.visible = !bite.visible
    grip.set(-0.46, -0.67, -0.26).applyQuaternion(bar.quaternion).add(bar.position)
    dad.left(grip)
    dad.right(adultGrip)
  }
  update(-2)
  return update
}
