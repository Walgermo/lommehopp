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

const { sin, cos, min, max, abs } = Math
const { smoothstep: ease, lerp, clamp } = T.MathUtils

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
  const rest = new T.Quaternion().setFromEuler(new T.Euler(0, -0.62, -Math.PI / 2, 'YXZ'))
  const rotation = new T.Euler()
  return (r, t) => {
    const flight = ease(r.y - ground(r.s, r.x), 0, 0.7)
    const age = (r.tick - r.kickAt) / HZ
    const kick = ease(age, 0, 0.1) * (1 - ease(age, 0.1, 0.46))
    const settled = r.finishAt ? ease((r.tick - r.finishAt) / HZ, 0.59, 1.18) : 0
    const twist = sin(r.spin * 0.5) ** 2 * (1 - settled)
    const stroke = min(1, r.shock + 0.3 * abs(r.lean) + (r.lastMask & 1 ? 0.5 : 0) + twist) * (1 - kick)
    skier.pose(r.lean, flight, t, r.shock, stroke, stroke * (1 - flight), stroke + kick)
    // The mono-ski stays fixed to the boots. Both arms pivot at the actual
    // moulded shoulder sockets and catch up with the body after each knock.
    const reach = min(1, 0.5 * flight + twist + r.shock + kick)
    const { parts, joints } = skier
    for (const id of ['L', 'R']) {
      const side = id === 'L' ? -1 : 1
      joint
        .copy(joints['shoulder' + id].position)
        .applyQuaternion(parts.torso.quaternion)
        .add(parts.torso.position)
      swing.setFromEuler(
        rotation.set(reach * (0.62 + 0.35 * sin(t * 9 + side)) - kick, 0, side * reach * 1.1),
      )
      for (const limb of ['arm', 'forearm']) {
        const part = parts[limb + id]
        part.position.sub(joint).applyQuaternion(swing).add(joint)
        part.quaternion.premultiply(swing)
      }
    }
    const tilt = r.pitch + r.spin
    hips.rotation.set(tilt, -r.yaw, r.roll, 'YXZ')
    hips.position.set(r.x, r.y, -r.s).sub(offset.copy(binding).applyQuaternion(hips.quaternion))
    hips.rotation.x -= r.spin
    // Let the ski carve across a somersault, keeping the helmet and
    // mittens visible when the base would otherwise face the lens.
    hips.rotation.y += twist * 0.82 * (1 - ease(r.s, 46, 49))
    // Cartwheel off the mono-ski edge instead of balancing on its tip.
    hips.quaternion.slerp(rest, settled)
    helmet
      .copy(joints.head.position)
      .applyQuaternion(joints.head.parent.quaternion)
      .add(joints.head.parent.position)
      .add(binding)
    // Ground contact is determined by the lowest rotated extremity, even
    // when the rider ends the run lying flat in front of the fireplace.
    let lift = -Infinity
    function contact(p, radius) {
      offset.copy(p).applyQuaternion(hips.quaternion).add(hips.position)
      lift = max(lift, ground(-offset.z, offset.x) + radius - offset.y)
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
    hips.position.y += lerp(max(0, lift), lift, settled)
    silhouette.update(camera, hips, helmet, binding, tips)
    return hips.position
  }
}

// Keep the downhill axis centred. As the camera passes the jamb it must
// fit through the opening even when the player is steering hard sideways.
function follow({ camera, reduced }, r, phase, focus, time, insert) {
  const small = 1 - ease(camera.aspect, 0.55, 1.4)
  const crest = 1 - ease(r.s, 0, 6.5)
  const room = ease(r.s, 15, 25)
  const lip = ease(r.s, 3, 13) * (1 - room)
  const end = r.finishAt ? ease((r.tick - r.finishAt) / HZ, 0.2, 1.55) : 0
  const kick = reduced ? 0 : 1 - ease((r.tick - r.kickAt) / HZ, 0, 0.55)
  // Look down over the helmet so the next platter stays in view.
  const table = ease(r.s, 15, 19) * (1 - ease(r.s, 37, 42)) * (1 - ease(abs(r.x), 1, 3.8))
  const distance = 5.2 + 1.45 * small - 1.18 * lip - 0.48 * room - 0.35 * end
  const s = r.s - distance
  const span = 4.2 + 4.9 * ease(s, 18.8, 23)
  const x = clamp(r.x - 2.3 * end, -span, span)
  const impact = reduced ? 0 : r.shock
  const h = max(
    ground(s, x) + 1.1,
    ground(r.s, r.x) + 3.05 + 1.38 * table + 0.67 * max(0, r.y - ground(r.s, r.x)) - 0.24 * room - 0.55 * end,
  )
  camera.position.set(x, lerp(min(h, max(5.1, ground(s, x) + 1.75)), ground(s, x) + 0.78, crest), -s)
  camera.fov = 49 + small * 16 + 9 * room + kick * 4 - end * 6
  focus.set(
    r.x - 0.76 * end * (1 - small),
    r.y + 1.34 + 0.14 * small - 0.33 * crest - 0.12 * room - 0.68 * end,
    -r.s - 0.65 - 0.79 * table,
  )
  const closeUp = insert && !reduced
  if (closeUp) {
    // Looking across the platter. Rack focus from the crackling to
    // the skier at impact, while backing away from the first spill.
    const approach = ease(r.s, 16.6, 20.65)
    const burst = ease(r.s, 19.3, 21.14)
    const side = insert
    camera.position.set(
      side * (1.16 + 0.82 * approach + small * 0.33),
      1.72 + 0.85 * approach,
      -19.83 + 0.4 * burst,
    )
    focus.set(0.3 * r.x, 1.1 + burst * 0.42, -20.86 + approach * 0.46)
    camera.fov = 41 + 14 * approach + small * 23
  } else if (phase === 'replay' && !reduced) replayCamera(camera, r, focus, small, end)
  camera.lookAt(focus)
  camera.rotateZ(0.016 * impact * sin(66 * time) - (reduced ? 0 : 0.032 * r.lean))
  camera.rotateX(0.009 * impact * cos(71 * time))
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  return closeUp
}

// The other four replay shots cut on landmarks, independent of speed, pause or
// slow motion. The live chase always stays on the skier’s centre line.
function replayCamera(camera, r, focus, portrait, end) {
  const { s, x, y } = r
  focus.set(x, y + 0.91 - 0.62 * end, -s)
  if (s < 11.5) {
    const u = ease(s, 0, 11.5)
    const back = 3.6 + 0.8 * portrait
    camera.position.set(
      clamp(x - 2.6 + 1.4 * u, -4.62, 4.62),
      max(y + 1.1, ground(s - back, x) + 1.38),
      back - s,
    )
    camera.fov = 44 + portrait * 14 + 5 * u
  } else if (s < 20.7) {
    // Track along the lip, then pan through the open sash from outside.
    const u = ease(s, 11.5, 20.7)
    const station = s - 5.2 - portrait
    camera.position.set(lerp(3.34, 0, u) + x * u, max(ground(station, x) + 1.05, 2.15 + u), -station)
    camera.fov = 42 + 9 * portrait + 6 * u
  } else if (s < 35) {
    // Rise above the debris as the first secondary impacts propagate.
    const u = ease(s, 20.7, 35)
    const back = 4.1 + portrait
    const limit = 4.3 + 4.5 * ease(s - back, 18.9, 22.6)
    camera.position.set(
      clamp(x - 3.4 * ease(s, 22, 29), -limit, limit),
      max(y + 1.2, 2.45 + 2.2 * u),
      back - s,
    )
    camera.fov = 50 + 13 * portrait - 6 * u
  } else {
    const u = ease(s, 35, 48)
    const distance = 4.5 + portrait
    camera.position.set(
      clamp(x + distance * (0.69 - u * 1.16), -8.9, 8.9),
      3.1 + y * 0.5 - u * 1.24,
      -s + distance,
    )
    camera.fov = 48 + portrait * 11 - 3 * u
    focus.x -= 0.55 * end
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
  function draw(r, time, phase, dt, insert, rate) {
    renderer.info.reset()
    if (width !== innerWidth || height !== innerHeight) {
      width = innerWidth
      height = innerHeight
      camera.aspect = width / height
      renderer.setPixelRatio(compactPixelRatio({ dpr: devicePixelRatio, width, height, tier, mobile }))
      renderer.setSize(width, height, false)
    }
    const closeUp = follow(ctx, r, phase, focus, time, insert)
    const pivot = animate(r, time)
    for (const update of updates) update(r, time, phase, dt, rate)
    dome.position.copy(camera.position)
    dome.userData.seconds.value = time
    lens.draw(camera, closeUp ? focus : pivot, 0.022, (frame) => {
      renderer.setRenderTarget(frame)
      renderer.render(scene, camera)
    })
  }
  return { draw, camera, renderer }
}
