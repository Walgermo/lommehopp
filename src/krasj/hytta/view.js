import { mix, positionGeometry, smoothstep, uniform, vec2, vec3, vec4 } from 'three/tsl'
import { calderaReady } from '../../gpu/caldera.js'
import { fb3 } from '../../gpu/noise.js'
import { ROOF_CUT, ERUPT, chimneyPosition } from './chimney.js'
import { detailEnabled } from '../../gpu/detail-policy.js'
import { localProbes } from './local-probes.js'
import { bindCabinProbe } from './cabin-surface.js'
import { chimneyFX } from './chimney-fx.js'
import { nordlys } from './nordlys.js'
import { metal, extreme, portable, profileUrl } from './profile.js'
import * as T from 'three/webgpu'
import { applyRendererPicture } from '../../gpu/picture.js'
import { compactLens } from '../../gpu/compact-lens.js'
import { routeAhead } from '../../gpu/miniature.js'
import { createRenderHost } from '../../core/render-host.js'
import { compactTierIndex, isCompactView } from '../../gpu/view-policy.js'
import { skyPreset, tiers } from '../../graphics.js'
import { storage } from '../../storage.js'
import { makeSky } from '../../sky.js'
import { horizon } from '../../alpine.js'
import { createJumper } from '../../jumper.js'
import { playableWardrobe } from '../../wardrobe-play.js'
import { sightline } from '../sightline.js'
import { HZ, LIP, ground, freshRun } from './physics.js'
import { BODY_HEIGHT, SKI_LENGTH, SKI_TAIL, TOY_SCALE } from './scale.js'
import { follow, skid } from './camera.js'
import { casements } from './casements.js'
import { windows } from './windows.js'
import { indirect } from './indirect.js'
import { lighting, TWILIGHT } from './lighting.js'
import { exterior } from './exterior.js'
import { television } from './television.js'
import { interior } from './interior.js'
import { props } from './props.js'
import { mobileBudget } from './mobile-budget.js'
import { particles } from './particles.js'
import { fireworks } from './fireworks.js'

const { sin, min, max, abs } = Math
const { smoothstep: ease, lerp } = T.MathUtils

function toy(ctx) {
  const { scene, camera, silhouette, sky } = ctx
  const skier = createJumper(sky, { obstacles: [] })
  const { model, color, outfit } = playableWardrobe()
  skier.setType(model, outfit)
  skier.setColor(color)
  // Attach soot to the mould, so the speckling turns with each limb
  // and clears in the slipstream. Only the local skier uses this finish.
  const soot = uniform(0)
  const finishes = new Set()
  skier.root.traverse(({ material }) => {
    if (!material?.colorNode || finishes.has(material)) return
    finishes.add(material)
    const grain = fb3(vec2(positionGeometry.x.add(positionGeometry.z.mul(0.71)), positionGeometry.y).mul(18))
    const ash = smoothstep(0.18, 0.72, grain).mul(soot)
    material.colorNode = mix(material.colorNode.rgb, vec3(0.008, 0.005, 0.004), ash)
  })
  const hips = new T.Group()
  // Keep the rig, accessories and animation in their native Blender coordinates.
  hips.scale.setScalar(TOY_SCALE)
  ctx.rider = hips
  scene.add(hips)
  const binding = skier.root.position.set(0, -0.8, 0.24)
  hips.add(skier.root)
  const tips = [new T.Vector3(0, 0.21, -1.59), new T.Vector3(0, 0.02, 1.06)]
  for (const tip of tips) tip.add(binding)
  // The shovel curls upward. Sample the actual running edges separately
  // so a tilted deck touches the snow without burying its downhill edge.
  const edges = []
  for (const side of [-1, 1]) {
    for (const z of [-1.24, 0, 1.02]) edges.push(new T.Vector3(side * 0.205, 0, z).add(binding))
    edges.push(new T.Vector3(side * 0.205, 0.034, -1.4).add(binding))
    edges.push(new T.Vector3(side * 0.2, 0.07, -1.47).add(binding))
    edges.push(new T.Vector3(side * 0.16, 0.02, 1.06).add(binding))
  }
  const joint = new T.Vector3()
  const helmet = new T.Vector3()
  const offset = new T.Vector3()
  const swing = new T.Quaternion()
  const rotation = new T.Euler()
  return (r, t) => {
    const flight = ease(r.y - ground(r.s, r.x), 0, BODY_HEIGHT * 0.5)
    const age = (r.tick - r.jumpAt) / HZ
    const launch = ease(age, 0, 0.1) * (1 - ease(age, 0.1, 0.46))
    const slide = skid(r)
    const twist = sin(r.spin * 0.5) ** 2
    const tuck =
      (1 - ease(r.angle, 7, 22)) * ease(r.speed, 7, 23) * (r.jumpAt < 0 ? 1 : 1 - ease(age, 0, 0.1))
    const stroke = min(1, r.shock + 0.3 * abs(r.lean) + 0.6 * tuck + twist) * (1 - launch)
    skier.pose(r.lean, flight, t, r.shock, stroke, stroke * (1 - flight), stroke + launch)
    // The mono-ski stays fixed to the boots. Both arms pivot at the actual
    // moulded shoulder sockets and catch up with the body after each knock.
    const reach = min(1, 0.5 * flight + twist + r.shock + launch)
    const { parts, joints } = skier
    for (const id of ['L', 'R']) {
      const side = id === 'L' ? -1 : 1
      joint
        .copy(joints['shoulder' + id].position)
        .applyQuaternion(parts.torso.quaternion)
        .add(parts.torso.position)
      swing.setFromEuler(
        rotation.set(reach * (0.62 + 0.35 * sin(t * 9 + side)) - launch, 0, side * reach * 1.1),
      )
      for (const limb of ['arm', 'forearm']) {
        const part = parts[limb + id]
        part.position.sub(joint).applyQuaternion(swing).add(joint)
        part.quaternion.premultiply(swing)
      }
    }
    // The first ground impact unbalances the toy permanently. Keep the
    // angular momentum of subsequent hits while it slides on its side.
    const first = r.events[0]
    const side = first && first.tick <= r.slideAt && first.x < 0 ? -1 : 1
    const skidYaw = side * (0.62 + 0.23 * sin(0.84 * r.s))
    let pitch = r.pitch + r.spin
    if (r.jumpAt < 0) {
      // The simulation smooths pitch over several ski lengths. Follow
      // the snow under this particular deck while it is still in contact.
      const z = Math.cos(r.yaw)
      const x = sin(r.yaw)
      const fore = min(SKI_LENGTH / 2, (LIP - r.s) / z)
      const nose = ground(r.s + fore * z, r.x + fore * x)
      const tail = ground(r.s - SKI_TAIL * z, r.x - SKI_TAIL * x)
      pitch = Math.atan((nose - tail) / (fore + SKI_TAIL))
    }
    hips.rotation.set(
      pitch * (1 - slide),
      lerp(-r.yaw, skidYaw, slide),
      lerp(r.roll, (side * Math.PI) / 2, slide),
      'YXZ',
    )
    hips.position
      .set(r.x, r.y, -r.s)
      .sub(offset.copy(binding).multiplyScalar(TOY_SCALE).applyQuaternion(hips.quaternion))
    hips.rotation.x -= r.spin
    // Let the ski carve across a somersault, keeping the helmet and
    // mittens visible when the base would otherwise face the lens.
    const lensSide = T.MathUtils.clamp((camera.position.x - r.x) / 0.18, -1, 1)
    hips.rotation.y -= twist * lensSide * 0.86 * (1 - ease(r.s, 46, 49))
    helmet
      .copy(joints.head.position)
      .applyQuaternion(joints.head.parent.quaternion)
      .add(joints.head.parent.position)
      .add(binding)
    // Ground contact is determined by the lowest rotated extremity, even
    // when the rider ends the run lying flat in front of the fireplace.
    let lift = -Infinity,
      inset = 0,
      forward = 0
    const clearance = r.s < 18 ? 0.0015 : 0.003
    function contact(p, localRadius) {
      const radius = localRadius * TOY_SCALE
      offset.copy(p).multiplyScalar(TOY_SCALE).applyQuaternion(hips.quaternion).add(hips.position)
      lift = max(lift, ground(-offset.z, offset.x) + clearance + radius - offset.y)
      if (r.s > 19) {
        inset = max(inset, abs(offset.x) + radius - 9.75)
        const back = abs(offset.x) < 2.7 ? 48.35 : 49.75
        forward = max(forward, -offset.z + radius - back)
      }
    }
    for (const edge of edges) contact(edge, 0)
    for (const tip of tips) contact(tip, 0.02)
    contact(helmet, 0.18)
    function limb(node, radius) {
      contact(
        joint
          .copy(node.position)
          .applyQuaternion(node.parent.quaternion)
          .add(node.parent.position)
          .add(binding),
        radius,
      )
    }
    for (const side of ['L', 'R']) {
      limb(joints['wrist' + side], 0.065)
      limb(joints['elbow' + side], 0.077)
      limb(joints['shoulder' + side], 0.082)
    }
    hips.position.x -= Math.sign(r.x) * inset
    hips.position.z += forward
    hips.position.y += lerp(max(0, lift), lift + r.y, slide)
    soot.value = 0
    hips.visible = true
    if (r.chimneyAt) {
      const age = (r.tick - r.chimneyAt) / HZ
      soot.value = ease(age, 0.08, 0.31) * (1 - 0.86 * ease(age, ERUPT + 0.23, ERUPT + 1.28))
      if (age < ROOF_CUT) {
        const draft = ease(age, 0.12, 0.55)
        hips.position.lerp(offset.set(r.x * 0.54, 2.28, -49.06), draft)
        hips.position.z -= 0.09 * sin(Math.PI * ease(age, 0, 0.5))
        hips.rotation.x += draft * (ctx.reduced ? 1.4 : 5.4)
      } else {
        chimneyPosition(age, hips.position)
        const flip = ease(age, ERUPT, ERUPT + 0.96)
        hips.rotation.set(
          1.36 - 1.61 * flip + (ctx.reduced ? 0 : Math.PI * 2 * flip),
          -0.61 + flip * 0.45,
          -0.21 + 0.47 * sin(3 * age),
          'YXZ',
        )
      }
      hips.visible = age < 0.51 || age >= ERUPT - 0.018
    }
    silhouette.update(camera, hips, helmet, binding, tips)
    return hips.position
  }
}

export async function makeView(canvas, programme, { keepRider = false } = {}) {
  const budget = portable ? mobileBudget() : null
  const mobile =
    portable || isCompactView({ coarse: matchMedia('(pointer:coarse)').matches, width: innerWidth })
  const tier = portable
    ? 0
    : metal
      ? 2
      : compactTierIndex({
          requested: new URLSearchParams(location.search).get('grafikk'),
          stored: storage.getItem('graphics'),
          mobile,
        })
  canvas.dataset.graphicsTier = portable ? 'portable' : extreme ? 'extreme' : metal ? 'metal' : tiers[tier]
  // Renderer and shadow policy from the shared render host. Hytta sizes its
  // buffer with its own mobile budget (mobile-budget.js), not the frame budget.
  const host = await createRenderHost(canvas, { tier, mobile, budget: false, antialias: !tier && !portable })
  const { renderer } = host
  if (metal && !renderer.backend.isWebGPUBackend) {
    location.replace(profileUrl(false))
    return null
  }
  renderer.info.autoReset = false
  applyRendererPicture(renderer, 'hytta')
  const scene = new T.Scene()
  host.shadows(scene)
  const camera = new T.PerspectiveCamera(55, 1, 0.015, 5700)
  const focus = new T.Vector3()
  const { uniforms: sky } = makeSky(renderer, { night: false, preset: skyPreset('blaatime') })
  sky.quality.value = tier
  sky.toySky.capture()
  const dome = horizon(scene, true, sky, false, true)
  // The cabin draws the dome in its own scene pass, not via withSkyDome():
  // let the layer-0 camera see it as before.
  dome.userData.skyDome.layers.enable(0)
  // Late twilight. Grade the shared blue-hour dome and the far ridges
  // down and towards indigo, leaving a little warmth on the horizon.
  for (const layer of dome.children) {
    const output = layer.material?.fragmentNode
    if (!output) continue
    layer.material.fragmentNode = vec4(output.rgb.mul(vec3(...TWILIGHT)), output.a)
    layer.material.needsUpdate = true
  }
  function skyBehindCabin() {
    // Let the room and mountains reject hidden sky samples before the
    // expensive atmosphere shader. The dome still leaves depth untouched.
    dome.userData.skyDome.renderOrder = 100
    dome.userData.skyDome.material.depthTest = true
    for (const ridge of dome.children) {
      if (ridge !== dome.userData.skyDome) ridge.renderOrder = 90
    }
  }
  if (portable) skyBehindCabin()

  const ctx = {
    keepRider,
    budget,
    programme,
    scene,
    camera,
    sky,
    renderer,
    tier,
    mobile,
    reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
    silhouette: sightline(TOY_SCALE),
  }
  const kit = props(ctx)
  const animate = toy(ctx)
  const light = lighting(ctx)
  const [architecture, furniture, glass, locals] = await Promise.all([
    interior(ctx),
    kit,
    windows(ctx),
    metal && detailEnabled('probes') ? localProbes() : undefined,
    // Load the facade stencils and the cabin surfaces in parallel with
    // geometry, before creating the exterior atlas and reflection probe.
    calderaReady('basalt', 'walnut', 'steel', 'celadon'),
  ])
  const tv = television(ctx)
  const show = await fireworks(ctx)
  ctx.fireworks = show
  const updates = [
    light,
    exterior(ctx),
    architecture,
    glass,
    tv.update,
    particles(ctx),
    furniture,
    casements(ctx),
    chimneyFX(ctx),
    show,
  ]
  indirect(ctx)
  // Convolve the actual cabin once, before the skier enters. Glossy metal
  // and lacquer now reflect the windows and lamps without per-frame probes.
  const probe = freshRun()
  probe.s = 32
  probe.y = 0
  camera.position.set(0, 3, -16)
  camera.updateMatrixWorld()
  for (const update of updates) update(probe, 0, 'probe', 0)
  const pmrem = new T.PMREMGenerator(renderer)
  const probeOrigin = new T.Vector3(0, 2.45, -31)
  const env = pmrem.fromScene(scene, 0, 0.12, 65, {
    size: mobile ? 128 : 256,
    position: probeOrigin,
  })
  scene.environment = env.texture
  scene.environmentIntensity = 0.2
  if (metal) bindCabinProbe(scene, probeOrigin, glass, locals)
  pmrem.dispose()
  // Preserve the original probe capture order and its short far plane.
  if (!portable) skyBehindCabin()
  const nightSky = nordlys(dome, ctx.reduced, tier)
  const lens = compactLens(renderer, tier, dome, 'hytta', 1.55 * TOY_SCALE)
  host.viewport(camera, { metal, budget })
  function draw(r, time, phase, dt, shot, rate, benchmark, cut = -1) {
    renderer.info.reset()
    budget?.sample(dt, phase === 'run' || phase === 'replay', benchmark)
    host.frame(phase)
    if (cut >= 0) tv.closeup(cut)
    else follow(ctx, r, phase, focus, shot)
    const pivot = animate(r, time)
    for (const update of updates) update(r, time, phase, dt, rate, cut)
    dome.position.copy(camera.position)
    dome.userData.seconds.value = time
    const roof = nightSky(r, time)
    const subject = cut >= 0 ? tv.screen : !keepRider && show.weight > 0.5 ? show.focus : pivot
    // The room is the target: hold it in focus until the first thing breaks.
    const route = phase === 'run' && cut < 0 && !r.events?.length ? routeAhead(r.v) : 0
    lens.draw(camera, subject, roof ? 0.001 : 0.022 - 0.019 * show.weight, (frame) => {
      renderer.setRenderTarget(frame)
      renderer.render(scene, camera)
    }, route)
  }
  // Build effect pipelines behind the loading label (src/gpu/prewarm.js).
  const warm = (draws) => host.prewarm([scene], draws)
  return { host, draw, camera, renderer, prewarm: warm }
}
