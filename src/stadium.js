import { decimal } from './i18n.js'
import { flutter } from './cloth.js'
import { edgeWear } from './edge-wear.js'
import * as T from 'three/webgpu'
import { profile, grade, EDGE, hill, jumpWind } from './jump.js'
import { venue } from './jump-hills.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { float, vec2, vec3, uv, vertexColor, mix, normalMap, texture, smoothstep } from 'three/tsl'
import { calderaMap } from './gpu/caldera.js'
import { METRE } from './physics.js'
import { bakeIrradianceProbes, giEnabled, hexToRadiance } from './gi/index.js'
import { applyIrradiance } from './gi/apply-irradiance.js'
import { setBakeHemiCut } from './gpu/architectural-light.js'

// A child's snow jump made with an ordinary spade, wood strips, twine
// and measuring tape. Positions are laid out in the 8 cm model frame.
export function stadium(scene, lighting) {
  const flags = [],
    pieces = [],
    occluders = [],
    wood = 0xc69460,
    handle = 0xe7bc86,
    dark = 0x442a1b,
    red = 0xc52117,
    white = 0xfff6e5
  // Orient the grain along the long axis before pitching each strip.
  // A zero chart keeps painted parts in the same merged draw.
  function stock(g, color) {
    const { position, uv } = g.attributes
    const { width = 0, height, depth = 0 } = g.parameters
    // Skip the short ink ticks printed on the measuring tape.
    if (color !== wood && color !== handle && !(color === dark && height > 0.1)) {
      uv.array.fill(0)
      return g
    }
    const offset = pieces.length * 0.73
    for (let i = 0; i < uv.count; i++) {
      const x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i)
      if (depth > height && depth > width) uv.setXY(i, offset + z, 2 + x + y)
      else if (width > height) uv.setXY(i, offset + x, 2 + y + z)
      else uv.setXY(i, offset + y, 2 + x + z)
    }
    return g
  }
  function add(g, color) {
    const v = g.index ? g.toNonIndexed() : g
    const c = new T.Color(color),
      attr = new T.Float32BufferAttribute(new Float32Array(v.attributes.position.count * 3), 3)
    for (let i = 0; i < attr.count; i++) attr.setXYZ(i, c.r, c.g, c.b)
    v.setAttribute('color', attr)
    pieces.push(v)
  }
  function beam(x, y, s, w, h, d, a, c, tilt = 0) {
    const g = stock(new T.BoxGeometry(w, h, d), c)
    add(g.rotateX(a).rotateZ(tilt).translate(x, y, -s), c)
    // Axis-aligned shell for GI bake (rotation ignored — conservative leak bounds).
    const hw = Math.max(w, d) * 0.55 + Math.abs(h * Math.sin(a)) * 0.5
    const hh = Math.max(h * Math.abs(Math.cos(a)), w) * 0.55
    const hd = Math.max(d, w) * 0.55 + Math.abs(h * Math.sin(a)) * 0.5
    occluders.push({
      min: [x - hw, y - hh, -s - hd],
      max: [x + hw, y + hh, -s + hd],
      albedo: hexToRadiance(c, 0.55),
    })
  }
  function pin(x, y, s, r, h, c, a = 0) {
    const g = stock(new T.CylinderGeometry(r, r * 1.04, h, 12), c)
    add(g.rotateZ(a).translate(x, y, -s), c)
    occluders.push({
      min: [x - r * 1.2, y - h * 0.5, -s - r * 1.2],
      max: [x + r * 1.2, y + h * 0.5, -s + r * 1.2],
      albedo: hexToRadiance(c, 0.55),
    })
  }
  // A turned beech peg: painted collar, domed head and a cap of old snow.
  function peg(x, y, s, r, h, lean = 0) {
    pin(x, y, s, r, h, wood, lean)
    const top = y + h / 2
    const dx = -Math.sin(lean) * (h / 2)
    add(stock(new T.CylinderGeometry(r * 1.06, r * 1.06, h * 0.085, 14), red).rotateZ(lean).translate(x + dx * 0.86, top - h * 0.07, -s), red)
    add(stock(new T.SphereGeometry(r, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1), handle).translate(x + dx, top - 0.004, -s), handle)
    add(stock(new T.SphereGeometry(r * 0.92, 12, 6).scale(1, 0.42, 1), white).translate(x + dx + r * 0.08, top + r * 0.5, -s), 0xe4efff)
  }
  // Retaining strips follow the pressed channel, irregularly pegged.
  for (const side of [-1, 1]) {
    for (let i = -5; i < 27; i++) {
      const length = Math.min(1, EDGE - i),
        s = i + length * 0.5,
        y = profile(s),
        a = Math.atan(grade(s))
      const x = side * 1.04
      beam(x, y + 0.073, s, 0.113, 0.414, (length + 0.008) / Math.cos(a), a, wood)
      beam(x, y + 0.292, s, 0.115, 0.036, (length + 0.008) / Math.cos(a), a, s > 24 ? 0x26a45c : handle)
      if ((i + 5) % 4 === 0) peg(x + side * 0.126, y + 0.08, s, 0.066, 0.89, Math.sin(i) * 0.078)
      if (i >= 0 && i < 8) {
        beam(x, y + 0.313, s, 0.123, 0.015, 0.041, a, red)
      }
    }
    beam(1.01 * side, profile(EDGE) + 0.15, EDGE, 0.16, 0.39, 0.06, 0, red)
    for (let i = 0; i < 6; i++) {
      const s = EDGE - 1 - i * 2.8
      peg(side * 2.03, profile(s) - 0.26, s, 0.115, 1.12, 0.05 * Math.sin(i * 5 + side))
    }
  }
  // Measurement is horizontal from the lip. Clamp tape flush to the landing.
  for (let i = 0; i < 84; i++) {
    const s = EDGE + 1.5 + i * 0.625
    beam(
      -3.68,
      profile(s) + 0.044,
      s,
      0.39,
      0.024,
      0.633 / Math.cos(Math.atan(grade(s))),
      Math.atan(grade(s)),
      0xffca36,
    )
  }
  for (let cm = 16; cm <= 420; cm += 2) {
    const s = EDGE + cm / (METRE * 100)
    beam(
      -3.5 - (cm % 10 === 0 ? 0.116 : 0.05),
      profile(s) + 0.065,
      s,
      cm % 10 === 0 ? 0.27 : 0.12,
      0.012,
      0.03,
      Math.atan(grade(s)),
      cm % 50 === 0 ? red : dark,
    )
  }
  const plates = [],
    canvas = document.createElement('canvas')
  canvas.width = 2048
  canvas.height = 192
  const ctx = canvas.getContext('2d')
  for (let j = 0; j < 8; j++) {
    const n = (j + 1) * 50,
      s = EDGE + n / 8,
      x = -4.38,
      y = profile(s)
    ctx.fillStyle = n === venue.hill.k ? '#ce2819' : '#f4d6a3'
    ctx.fillRect(j * 256, 0, 256, 192)
    ctx.fillStyle = '#48260952'
    for (let i = 0; i < 16; i++) {
      const cut = edgeWear(j, i)
      ctx.fillRect(j * 256 + i * 16, 0, 16, 4 + 6 * cut)
      if (cut < 0.4) ctx.fillRect(j * 256 + i * 16, 184 + i % 5, 5 + cut * 25, 2)
    }
    ctx.save()
    ctx.translate(j * 256 + 128, 96)
    ctx.rotate(0.041 * Math.sin(7 * j))
    ctx.font = 'italic bold 92px Arial'
    ctx.textAlign = 'center'
    ctx.fillStyle = n === venue.hill.k ? '#fff2df' : '#352418'
    ctx.fillText((n / 100).toFixed(1).replace('.', decimal) + ' m', 0, 30, 221)
    ctx.restore()
    // Keep the full post behind the print, seated in the back of the board.
    pin(x, y + 0.5, s + 0.1, 0.06, 1.8, wood, 0.03 * Math.sin(j * 4))
    beam(x, y + 1.31, s, 1.36, 0.956, 0.09, 0, wood)
    const cap = stock(new T.BoxGeometry(1.41, 0.08, 0.14, 8), white)
    const p = cap.attributes.position
    for (let i = 0; i < p.count; i++) {
      const dx = p.getX(i)
      const snow = edgeWear(j, Math.round(dx * 8 / 1.41) + 4)
      // Leave room for the small amber light clipped to every full metre.
      const clip = j % 2 === 1 && Math.abs(dx) < 0.2
      p.setY(i, p.getY(i) > 0 ? (clip ? 0.01 : 0.042 + snow * 0.063) : -0.013 - snow * 0.018)
    }
    cap.computeVertexNormals()
    add(cap.translate(x, y + 1.788, -s), 0xe4efff)
    const face = new T.PlaneGeometry(1.35, 0.95).translate(x, y + 1.31, -s + 0.051)
    const u = face.attributes.uv
    for (let k = 0; k < 4; k++) u.setX(k, (j + u.getX(k)) / 8)
    plates.push(face)
    // The opposite marker is a small triangular cloth pennant.
    if (j % 2 === 1 || n === venue.hill.k) {
      pin(8.35, y + 0.61, s, 0.042, 1.8, wood)
      flags.push(
        flutter(scene, 8.35, y + 1.24, s, 0.96, 0.54, {
          wind: jumpWind(s),
          color: n === venue.hill.k ? red : 0x275587,
        }),
      )
    }
  }
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  const labels = new T.Mesh(
    mergeGeometries(plates),
    new T.MeshLambertMaterial({ map: tex, side: T.DoubleSide }),
  )
  labels.receiveShadow = true
  scene.add(labels)
  // Full-size shovel: 28 cm blade, rolled rails, socket, shaft and D grip.
  const x = -5.3,
    s = 13.8,
    y = hill(x, s) - 0.58
  for (let i = -7; i <= 7; i++) {
    const a = i / 7
    beam(x + 0.228 * i, y + 1.72, s - 0.63 * a * a, 0.239, 3.48, 0.145, -0.095, red)
    if (i % 3 === 0)
      beam(x + 0.228 * i, y + 1.79, s - 0.63 * a * a - 0.077, 0.077, 3.02, 0.111, -0.095, 0xa6190a)
  }
  beam(x, y + 0.09, s - 0.38, 3.48, 0.19, 0.65, 0, 0xbec5c8)
  pin(x, y + 3.39, s - 0.08, 0.327, 2.45, 0x9b1b13)
  pin(x, y + 7.64, s - 0.08, 0.183, 6.42, handle)
  for (const side of [-1, 1]) pin(x + side * 0.38, y + 11.29, s - 0.08, 0.119, 1.21, red, -side * 0.5)
  pin(x, y + 11.8, s - 0.08, 0.171, 1.55, red, Math.PI / 2)
  for (const offset of [-0.38, 0.38]) pin(x + offset, y + 3, s - 0.27, 0.061, 0.11, white)
  // colorNode already samples vertexColor(); avoid NodeMaterial's extra multiply.
  const kit = new T.MeshPhongNodeMaterial({ side: T.DoubleSide, shininess: 36 })
  // One 12 cm length of walnut per tile. The mip chain removes fine
  // fibres in the distance without losing the knots. Paint has a zero UV.
  const woodMask = smoothstep(0, 0.001, uv().y)
  const grain = texture(calderaMap('walnut'), uv().mul(vec2(0.67, 0.92)))
  kit.colorNode = vertexColor().rgb.mul(grain.a.sub(0.5).mul(1.38).mul(woodMask).add(1))
  kit.normalNode = normalMap(vec3(grain.rg, 1), vec2(woodMask.mul(0.6)))
  kit.shininessNode = mix(float(36), mix(float(16), float(4), grain.b), woodMask)
  // Multi-bounce SH irradiance: on by default for kvalitet/ultra; ytelse stays lighter.
  // Temporary debug escape: ?gi=0. Force-on: ?gi=1.
  // Uses shader-skills diffusePatchWeight + hemisphere fill; snow albedo from glsl-studies ice/snow.
  const baked = giEnabled()
  // Alpine `setSky` calls `balanceSunSky` every draw and resets hemi first.
  // Register the cut here so hoppbakke can honour LOM-15 without editing scene.js.
  setBakeHemiCut(baked)
  if (baked) {
    // Match graphics.js `skies.sol` ambient/bounce/fill without importing that module
    // (LOM-15 owns scene/preset light balance; keep GI coupling read-only here).
    const sky = hexToRadiance(0xa7caff, 1.94 * 0.45)
    const ground = hexToRadiance(0xd7e4ff, 1.94 * 0.38)
    const field = bakeIrradianceProbes({
      origin: [-2.4, 0.05, -14],
      size: [4.8, 2.4, 16],
      resolution: [5, 4, 7],
      occluders: occluders.filter((o) => o.max[1] - o.min[1] > 0.05),
      sky,
      ground,
      snowAlbedo: [0.86, 0.92, 0.98],
      bounces: 2,
      samples: 32,
    })
    applyIrradiance(kit, field, { strength: 0.2 })
  }
  lighting?.apply(kit, 0.63, kit.colorNode)
  const mesh = new T.Mesh(mergeGeometries(pieces), kit)
  mesh.receiveShadow = mesh.castShadow = true
  scene.add(mesh)
  return (time) => {
    for (const wave of flags) wave(time)
  }
}
