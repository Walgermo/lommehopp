import * as T from 'three/webgpu'
import {
  Fn,
  atan,
  cameraPosition,
  dot,
  float,
  mix,
  normalWorldGeometry,
  positionWorld,
  reflect,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { valueNoise } from '../../gpu/noise.js'
import { OBJECTS } from './layout.js'
import { assets } from '../../core/assets.js'
import { TWILIGHT } from './lighting.js'

// Match the rebates in interior.windowBay. Keep the entire hall on one
// panorama, so the view continues behind the logs and across the corners.
function glazing() {
  const panes = []
  const bay = () => new T.PlaneGeometry(4.23, 3.58)
  for (const side of [-1, 1]) {
    panes.push(bay().translate(6 * side, 3.3, -49.868))
    for (const s of [23, 30 + 1 / 3, 37 + 2 / 3, 45])
      panes.push(
        bay()
          .rotateY((-side * Math.PI) / 2)
          .translate(side * 9.868, 3.3, -s),
      )
  }
  return mergeGeometries(panes)
}

export async function windows({ scene, tier }) {
  const vista = await assets.texture('/hytta/vista.webp')
  vista.wrapS = T.MirroredRepeatWrapping
  vista.colorSpace = T.SRGBColorSpace
  const candles = uniform(1)
  const chandelier = OBJECTS.find((o) => o.kind === 'chandelier')
  const glass = new T.MeshBasicNodeMaterial({ fog: false })
  const glazingColor = (probe) =>
    Fn(() => {
      const ray = positionWorld.sub(cameraPosition).normalize().toVar()
      // The nearer, lower band of firs shifts faster than the distant ridge.
      const near = smoothstep(0, 0.32, ray.y.negate())
      const bearing = ray.add(cameraPosition.sub(vec3(0, 3.3, -34)).mul(mix(0.003, 0.016, near)))
      const u = atan(bearing.x, bearing.z.negate()).mul(0.343).add(0.522)
      const v = bearing.y.mul(1.32).add(0.557)
      // The panorama was shot at blue hour. Take it on into late twilight.
      const view = texture(vista, vec2(u, v))
        .rgb.mul(vec3(1.2, 1.09, 0.95))
        .mul(vec3(...TWILIGHT))
      const blue = vec3(0.37, 0.54, 0.74).mul(vec3(...TWILIGHT))
      const outside = mix(blue, view, smoothstep(0.44, 0.53, v.sub(0.5).abs()).oneMinus())

      // Condensation is fixed to each pane, thickest along the cold rebate.
      const cell = uv().sub(0.5).mul(vec2(4.23, 3.58))
      const border = vec2(2.01, 1.69).sub(cell.abs())
      const edge = border.x.min(border.y)
      const mist = tier ? valueNoise(cell.mul(12)).mul(0.1) : float(0.05)
      const frost = smoothstep(-0.08, 0.21, edge.sub(mist)).oneMinus()
      const cold = mix(outside, vec3(0.65, 0.76, 0.88), frost.mul(0.53))

      // Distance from the reflected ray to the practical lights. Angular
      // highlights stay attached to the room without a second scene render.
      const normal = normalWorldGeometry
      const mirror = reflect(ray, normal).toVar()
      function glow(x, y, z, radius) {
        const delta = vec3(x, y, z).sub(positionWorld)
        const offset = delta.sub(mirror.mul(dot(delta, mirror).max(0)))
        return float(1).div(
          dot(offset, offset)
            .mul(1 / (radius * radius))
            .add(1),
        )
      }
      const lamp = glow(0, 5.35, -24, 0.48)
      const candle = glow(chandelier.x, chandelier.y + 0.48, -chandelier.s, 0.73).mul(candles)
      const light = lamp
        .add(candle)
        .add(glow(0, 1.24, -48.5, 1.02))
        .toVar()
      if (tier) light.addAssign(glow(-3.22, 3.67, -49.32, 0.24).add(glow(3.22, 3.67, -49.32, 0.24)))
      const fresnel = dot(ray, normal).abs().oneMinus().pow(5).mul(0.63).add(0.068)
      // Reflect the opposite bank of windows and rafters. Roughen the
      // reflection where condensation gathers, keeping the winter view
      // clear in the centre. Limit bright bulbs already in the capture
      // so the live chandelier can still wink out on impact.
      const timber = vec3(0.15, 0.066, 0.034)
      const room = probe
        ? mix(timber, probe.sample(mirror, frost.mul(0.34).add(0.09)).min(1.15), 0.78)
        : timber
      const highlights = vec3(2.45, 1.22, 0.46).mul(light)
      return mix(cold, room.add(highlights), fresnel)
    })()
  glass.colorNode = glazingColor()
  const mesh = new T.Mesh(glazing(), glass)
  mesh.name = 'Hytta · blåtime i vinduene'
  scene.add(mesh)
  const update = (r) => {
    candles.value = r.broken[chandelier.id] ? 0 : 1
  }
  update.bindProbe = (probe) => {
    glass.colorNode = glazingColor(probe)
    glass.needsUpdate = true
  }
  return update
}
