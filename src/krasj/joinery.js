import * as T from 'three/webgpu'
import { abs, attribute, max, mix, normalMap, texture, uv, vec2, vec3 } from 'three/tsl'
import { calderaMap } from '../gpu/caldera.js'

// The print (names, carpets, painted boards) has a different scale to
// actual wood fibres. Keep UV0 for the relief's tangent frame and UV1
// for the print. Project once, before any fragment gets its own pivot.
export function surfaceUV(geometry, weights, upright = false) {
  const { position, normal, uv: print } = geometry.attributes
  if (print) geometry.setAttribute('uv1', print)
  const coords = new T.BufferAttribute(new Float32Array(position.count * 2), 2)
  for (let i = 0; i < position.count; i++) {
    const nx = Math.abs(normal.getX(i)),
      ny = Math.abs(normal.getY(i)),
      nz = Math.abs(normal.getZ(i))
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i)
    const top = ny > Math.max(nx, nz)
    const u = !top && nx > nz ? z : x
    const v = top ? -z : y
    const turn = upright || (top && weights[i] === 1 && print)
    coords.setXY(i, (turn ? v : u) / 2.7, (turn ? -u : v) / 1.85)
  }
  geometry.setAttribute('uv', coords)
  geometry.setAttribute('surfaceWeight', new T.Float32BufferAttribute(weights, 1))
}

// Keep the village's existing Lambert and Phong batches, including the
// original vertex paint. Values in (0, 1] add wood, -1 selects tile,
// 2 marks canvas and 0 protects lettering, glass, metal trim and snow.
export function joinery(material, relief, runner = null, tile = 'walnut') {
  if (material.map) material.map.channel = 1
  const weight = attribute('surfaceWeight', 'float')
  let detail = texture(calderaMap(tile), uv())
  if (runner) {
    const woven = max(runner, weight.sub(1).saturate())
    detail = mix(detail, texture(calderaMap('cast'), uv()), weight.negate().saturate())
    detail = mix(detail, texture(calderaMap('linen'), uv()), woven)
  }
  surfaceFinish(material, detail, abs(weight).saturate(), relief)
}

export function surfaceFinish(material, detail, amount, relief) {
  const base = material.map ? texture(material.map).rgb : vec3(1)
  material.colorNode = base.mul(detail.a.sub(0.5).mul(1.85).mul(amount).add(1))
  if (relief) {
    material.normalNode = normalMap(detail.xyz, vec2(amount.mul(0.68)))
    material.normalNode.unpackNormalMode = T.NormalRGPacking
  }
  if (material.isMeshPhongNodeMaterial) {
    const polish = detail.b.oneMinus().pow2().mul(78).add(8)
    material.shininessNode = mix(material.shininess, polish, amount)
  }
}
