import * as T from 'three/webgpu'
import { compactLens } from '../../gpu/compact-lens.js'
import { createGameRenderer } from '../../gpu/renderer.js'
import { compactPixelRatio, compactTierIndex, isCompactView } from '../../gpu/view-policy.js'
import { skyPreset, tiers } from '../../graphics.js'
import { storage } from '../../storage.js'
import { makeSky } from '../../sky.js'
import { horizon } from '../../alpine.js'
import { createJumper } from '../../jumper.js'
import { playableWardrobe } from '../../wardrobe-play.js'
import { sightline } from '../sightline.js'
import { HZ, ground, freshRun } from './physics.js'
import { follow, skid } from './camera.js'
import { casements } from './casements.js'
import { windows } from './windows.js'
import { indirect } from './indirect.js'
import { cabinLens } from './optics.js'
import { lighting } from './lighting.js'
import { exterior } from './exterior.js'
import { television } from './television.js'
import { interior } from './interior.js'
import { props } from './props.js'
import { particles } from './particles.js'

const { sin, min, max, abs } = Math
const { smoothstep: ease, lerp } = T.MathUtils

function toy(ctx) {
  const { scene, camera, silhouette, sky } = ctx
  const skier = createJumper(sky, { obstacles: [] })
  const { model, color, outfit } = playableWardrobe()
  skier.setType(model, outfit)
  skier.setColor(color)
  const hips = new T.Group()
  ctx.rider = hips
  scene.add(hips)
  const binding = skier.root.position.set(0, -0.8, 0.24)
  hips.add(skier.root)
  const tips = [-1.31, 1.18].map((z) => new T.Vector3(0, 0, z).add(binding))
  const joint = new T.Vector3()
  const helmet = new T.Vector3()
  const offset = new T.Vector3()
  const swing = new T.Quaternion()
  const rotation = new T.Euler()
  return (r, t) => {
    const flight = ease(r.y - ground(r.s, r.x), 0, 0.7)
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
    hips.rotation.set(
      (r.pitch + r.spin) * (1 - slide),
      lerp(-r.yaw, skidYaw, slide),
      lerp(r.roll, (side * Math.PI) / 2, slide),
      'YXZ',
    )
    hips.position.set(r.x, r.y, -r.s).sub(offset.copy(binding).applyQuaternion(hips.quaternion))
    hips.rotation.x -= r.spin
    // Let the ski carve across a somersault, keeping the helmet and
    // mittens visible when the base would otherwise face the lens.
    hips.rotation.y += twist * 0.82 * (1 - ease(r.s, 46, 49))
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
    function contact(p, radius) {
      offset.copy(p).applyQuaternion(hips.quaternion).add(hips.position)
      lift = max(lift, ground(-offset.z, offset.x) + radius - offset.y)
      if (r.s > 19) {
        inset = max(inset, abs(offset.x) + radius - 9.75)
        const back = abs(offset.x) < 2.7 ? 48.35 : 49.75
        forward = max(forward, -offset.z + radius - back)
      }
    }
    for (const tip of tips) contact(tip, 0.018)
    contact(binding, 0.018)
    contact(helmet, 0.18)
    for (const side of ['L', 'R']) {
      const hand = joints['wrist' + side]
      contact(
        joint
          .copy(hand.position)
          .applyQuaternion(hand.parent.quaternion)
          .add(hand.parent.position)
          .add(binding),
        0.065,
      )
    }
    hips.position.x -= Math.sign(r.x) * inset
    hips.position.z += forward
    hips.position.y += lerp(max(0, lift), lift + r.y, slide)
    silhouette.update(camera, hips, helmet, binding, tips)
    return hips.position
  }
}

export async function makeView(canvas, programme) {
  const mobile = isCompactView({ coarse: matchMedia('(pointer:coarse)').matches, width: innerWidth })
  const tier = compactTierIndex({
    requested: new URLSearchParams(location.search).get('grafikk'),
    stored: storage.getItem('graphics'),
    mobile,
  })
  canvas.dataset.graphicsTier = tiers[tier]
  const { renderer } = await createGameRenderer(canvas, { antialias: !tier })
  renderer.info.autoReset = false
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(55, 1, 0.075, 5700)
  const focus = new T.Vector3()
  const { uniforms: sky } = makeSky(renderer, { night: false, preset: skyPreset('blaatime') })
  sky.quality.value = tier
  sky.toySky.capture()
  const dome = horizon(scene, true, sky, false, true)
  dome.userData.skyDome.visible = true

  const ctx = {
    programme,
    scene,
    camera,
    sky,
    renderer,
    tier,
    mobile,
    reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
    silhouette: sightline(),
  }
  const kit = props(ctx)
  const animate = toy(ctx)
  const light = lighting(ctx)
  const [architecture, furniture, glass] = await Promise.all([interior(ctx), kit, windows(ctx)])
  const updates = [
    light,
    exterior(ctx),
    architecture,
    glass,
    television(ctx),
    particles(ctx),
    furniture,
    casements(ctx),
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
  const env = pmrem.fromScene(scene, 0, 0.12, 65, {
    size: mobile ? 128 : 256,
    position: new T.Vector3(0, 2.45, -31),
  })
  scene.environment = env.texture
  scene.environmentIntensity = 0.3
  pmrem.dispose()
  const lens = compactLens(renderer, tier, dome, cabinLens)
  let width, height
  function draw(r, time, phase, dt, shot, rate) {
    renderer.info.reset()
    if (width !== innerWidth || height !== innerHeight) {
      width = innerWidth
      height = innerHeight
      camera.aspect = width / height
      renderer.setPixelRatio(compactPixelRatio({ dpr: devicePixelRatio, width, height, tier, mobile }))
      renderer.setSize(width, height, false)
    }
    follow(ctx, r, phase, focus, shot)
    const pivot = animate(r, time)
    for (const update of updates) update(r, time, phase, dt, rate)
    dome.position.copy(camera.position)
    dome.userData.seconds.value = time
    lens.draw(camera, pivot, 0.022, (frame) => {
      renderer.setRenderTarget(frame)
      renderer.render(scene, camera)
    })
  }
  return { draw, camera, renderer }
}
