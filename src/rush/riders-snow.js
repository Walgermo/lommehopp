import * as T from 'three/webgpu'
import { grindEnergy } from './workbench.js'
import { contacts } from './snow-bed.js'
import { rockGlideAt } from './joints.js'
import { createSlipstream } from './slipstream.js'
const { abs, cos, sin, min, max, hypot, atan2 } = Math

// Alpha fades to zero at both edges so the two snow tracks read as grooves.
function mask(round) {
  const n = 32
  const bytes = new Uint8Array(n * n * 4).fill(255)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) / 16 - 1,
        v = (y + 0.5) / 16 - 1
      const a = round ? max(0, 1 - u * u - v * v) ** 2 : max(0, 1 - abs(abs(u) - 0.47) * 2.05) ** 0.7
      bytes[(y * n + x) * 4 + 3] = Math.round(255 * a)
    }
  const texture = new T.DataTexture(bytes, n, n)
  texture.minFilter = texture.magFilter = T.LinearFilter
  texture.needsUpdate = true
  return texture
}

export function createSnow(root, course) {
  const dot = mask(true),
    track = mask(false)
  const layers = []
  const plane = new T.PlaneGeometry().rotateX(-Math.PI / 2)
  const temp = new T.Object3D()
  function overlay(maxCount, map, color, opacity) {
    const mesh = new T.InstancedMesh(
      plane,
      new T.MeshBasicMaterial({
        color,
        map,
        opacity,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -3,
      }),
      maxCount,
    )
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.frustumCulled = false
    root.add(mesh)
    layers.push(mesh)
    return mesh
  }
  const shadows = overlay(12, dot, 0x17375c, 0.42)
  const tracks = overlay(12 * 64, track, 0x5785b5, 0.39)
  function layer(size, capacity, opacity, material) {
    const geometry = new T.BufferGeometry()
    const pos = new T.BufferAttribute(new Float32Array(capacity * 3), 3)
    pos.setUsage(T.DynamicDrawUsage)
    geometry.setAttribute('position', pos)
    const cloud = new T.Points(
      geometry,
      material ?? new T.PointsMaterial({
        size,
        map: dot,
        opacity,
        transparent: true,
        depthWrite: false,
        color: 0xe9f7ff,
      }),
    )
    cloud.frustumCulled = false
    root.add(cloud)
    layers.push(cloud)
    return cloud
  }
  // One bounded batch for every rider. Each contact sample ejects hot
  // flecks from both edges, cooling to orange as the skier pulls away.
  const sparksPerSample = 48
  const sparkLifetime = 0.30
  const sparks = layer(0, 12 * 12 * sparksPerSample, 1, new T.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: `
      // Shader Skills, color.glsl (MIT). Evaluate once per flake in linear space.
      vec3 blackbody(float kelvin) {
          float T = clamp(kelvin, 1000.0, 15000.0);
          float u = (0.860117757 + 1.54118254e-4 * T + 1.28641212e-7 * T * T) / (1.0 + 8.42420235e-4 * T + 7.08145163e-7 * T * T);
          float v = (0.317398726 + 4.22806245e-5 * T + 4.20481691e-8 * T * T) / (1.0 - 2.89741816e-5 * T + 1.61456053e-7 * T * T);
          float x = 3.0 * u / (2.0 * u - 8.0 * v + 4.0);
          float y = 2.0 * v / (2.0 * u - 8.0 * v + 4.0);
          vec3 xyz = vec3(x / y, 1.0, (1.0 - x - y) / y);
          vec3 rgb = xyz * mat3(3.2406, -1.5372, -0.4986,
                                -0.9689, 1.8758, 0.0415,
                                0.0557, -0.2040, 1.0570);
          rgb = max(rgb, 0.0);
          return rgb / max(max(rgb.r, rgb.g), max(rgb.b, 1e-6));
      }
      attribute vec4 flare;
      varying vec2 axis;
      varying vec3 fire;
      varying float glow;
      void main() {
        vec4 view = modelViewMatrix * vec4(position,1.);
        vec3 v = mat3(modelViewMatrix) * flare.xyz;
        vec2 motion = (v.xy + view.xy * v.z / max(.1,-view.z)) * vec2(1.,-1.);
        float speed = length(motion);
        axis = speed > .001 ? motion / speed : vec2(1.,0.);
        glow = flare.w;
        fire = blackbody(mix(1100.,4350.,glow*glow));
        gl_Position = projectionMatrix * view;
        gl_PointSize = clamp((29.+min(202.,speed*15.))*(.5+.75*glow)/max(.5,gl_Position.w),2.,54.);
      }`,
    fragmentShader: `
      varying vec2 axis;
      varying vec3 fire;
      varying float glow;
      void main() {
        // GLSL Studies 06: approximate a shutter trail by a Gaussian capsule.
        vec2 uv = gl_PointCoord-.5;
        vec2 q = vec2(max(0.,abs(dot(uv,axis))-.31),dot(uv,vec2(-axis.y,axis.x)));
        float d2 = dot(q,q);
        float halo = exp(-138.*d2);
        float core = exp(-1600.*d2);
        vec3 hot = mix(vec3(1.,.088,.003),fire*1.7,core);
        gl_FragColor = vec4(hot,min(1.,(core+.65*halo)*glow*1.65));
        #include <colorspace_fragment>
      }`,
  }))
  sparks.name = 'railSparks'
  const flare = new T.BufferAttribute(new Float32Array(sparks.geometry.attributes.position.count * 4), 4)
  sparks.geometry.setAttribute('flare', flare.setUsage(T.DynamicDrawUsage))
  const mist = layer(0.93, 12 * 96, 0.38)
  const specks = layer(0.11, 12 * 160, 0.89)
  const drifts = layer(3.8, 40 * 30, 0.6)
  const wisps = layer(0.28, 96, 0.52)
  wisps.name = 'slipstream'
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
  const wakes = new Map()
  function point(layer, x, y, z) {
    const a = layer.geometry.attributes.position
    const range = layer.geometry.drawRange
    if (range.count < a.count) a.setXYZ(range.count++, x, y, z)
  }

  const history = new Map()
  let lastTime = -1
  function trace(r, time, focus, cue) {
    const onIce = r.s >= course.length && r.s < course.iceEdge(r.x) && !r.air && r.finish == null
    let line = history.get(r.id)
    if (!line) history.set(r.id, (line = []))
    let last = line.at(-1)
    if (last && (r.s < last.s - 1 || hypot(r.x - last.x, r.s - last.s) > 5 || time - last.time > 0.24)) {
      line.length = 0
      last = null
    }
    if (!last || time - last.time > 0.027 || r.touch !== last.touch || !!r.air !== last.air) {
      const samples = contacts(r, course)
      const tap = rockGlideAt(r, time)
      const rockTap = tap?.time
      if (tap && rockTap !== last?.rockTap)
        samples.push({ id: -3, x: tap.x, s: -tap.z, y: tap.y, volume: 0.025, depth: 0.035, side: 0 })
      const speed = hypot(r.v, r.vx)
      const rail = r.grind && course.decks.find(d => d.rail && r.s >= d.s && r.s <= d.s + d.length)
      line.push({
        x: r.x,
        y: r.y,
        s: r.s,
        time,
        samples,
        rockTap,
        onIce,
        grind: rail && grindEnergy(r),
        rail,
        grade: r.grind ? r.vy / max(r.v, 1) : 0,
        touch: r.touch,
        air: !!r.air,
        pace: min(1, speed / 27),
        vx: r.vx,
        // A distant skier's edge spray should still resolve when seen
        // against snow. Keep the close player's line of sight clear.
        plume: r !== focus && r.s > focus.s && r.s - focus.s < 38 ? min(1, abs(r.lean) * 1.3) : 0,
        shock: max(r.shock || 0, last?.air && samples.length ? 0.52 : 0),
      })
      if (line.length > 48) line.shift()
    }
    for (let n = line.length - 1; n >= 0; n--) {
      const b = line[n],
        a = line[n - 1]
      const age = time - b.time
      if (age > 1.8) break
      // Keep the existing faint, short-lived scratches on the separate
      // floating ice. All snow tracks are in the actual terrain.
      if (b.onIce && a?.onIce) {
        const dx = b.x - a.x,
          ds = b.s - a.s
        const d = hypot(dx, ds)
        if (d < 0.04 || d > 4) continue
        temp.position.set(a.x + 0.5 * dx, course.iceY + 0.006, -a.s - 0.5 * ds)
        temp.rotation.set(0, -atan2(dx, ds), 0, 'YXZ')
        temp.scale.set(0.19, 1, d + 0.008)
        temp.updateMatrix()
        tracks.setMatrixAt(tracks.count++, temp.matrix)
        if (age < 0.25) point(specks, b.x + 0.13 * sin(78 * b.s), b.y + 0.045, -b.s)
      }
      if (b.grind && age < sparkLifetime && !reduced?.matches) {
        const range = sparks.geometry.drawRange
        for (let j = 0; j < Math.ceil(sparksPerSample * b.grind) && range.count < flare.count; j++) {
          const seed = b.s * 78.34 + j * 31.73
          const side = j % 2 ? 1 : -1
          if (abs(b.x + side * 0.14 - b.rail.x) > b.rail.width * 0.5) continue
          // Scatter births along the travelled edge between loaded samples.
          // Fine filings hug the steel, hotter chips break into a wider fan.
          const spread = a?.grind && a.rail === b.rail ? 0.5 + 0.5 * sin(seed * 2.73) : 0
          const life = age + (spread ? spread * (b.time - a.time) : 0)
          const chip = j % 4 === 0
          const heat = 1 - life / ((chip ? 0.24 : 0.16) + 0.06 * sin(seed * 1.43))
          if (heat <= 0) continue
          const speed = (chip ? 1.32 : 0.78) * (0.48 + b.grind * 0.72)
          const across = side * (6.8 + 5.2 * sin(seed)) * speed
          const up = (5.4 + 4.5 * cos(seed * 4.13)) * speed
          const along = 6 + 4 * cos(seed)
          const tail = spread ? spread * (b.s - a.s) : 0
          const ds = max(-0.35 - tail, b.rail.s - b.s) + life * along
          flare.setXYZW(range.count, across, up + b.grade * along - 9.82 * life, -along, min(1, 1.35 * heat))
          point(sparks, b.x + side * 0.14 + life * across,
            b.y + b.grade * ds + 0.04 + life * (up - 4.91 * life), -b.s - ds)
        }
      }
      if (age > 0.62) continue
      const wake = cue?.leader === r && b.s > focus.s && age < 0.36
      const fan = cue && r === focus && b.time >= cue.passAt && b.time - cue.passAt < 0.15 && age < 0.23
      for (const p of b.samples) {
        const prev = a?.samples.find((c) => c.id === p.id)
        // Curl two thin filaments along the lead skier's actual tracks.
        // The passing skier throws a short, wider fan from the loaded edges.
        if ((wake || fan) && p.side && prev && p.s > prev.s) {
          const steps = min(6, Math.ceil((p.s - prev.s) * 4))
          for (let i = 0; i < steps; i++) {
            const u = i / steps
            const life = age + u * (b.time - a.time)
            const curl = sin(24 * life + p.side * 1.7)
            const spread = fan ? 5 + curl : 2.5 + cue.pull * 1.3 + curl * 0.74
            const x = p.x + u * (prev.x - p.x) + p.side * life * spread
            const y = p.y + u * (prev.y - p.y) + 0.06 + life * ((fan ? 3.5 : 2.1) + 0.47 * curl - 4.9 * life)
            point(wisps, x, y, -p.s + u * (p.s - prev.s))
          }
        }
        const powder = p.side ? b.plume * min(1, 28 * p.volume + 4 * p.depth) : 0
        const load = min(1.42, (0.14 + 22 * p.volume + 3 * p.depth + 0.63 * powder) * b.pace + 0.78 * b.shock)
        if (load < 0.06) continue
        const count = min(p.side ? 5 : 3, 1 + Math.floor(3.2 * load))
        for (let i = 0; i < count; i++) {
          const u = prev ? i / count : 0
          const life = age + (prev ? u * (b.time - a.time) : 0)
          const k = sin(b.time * 317 + i * 8.3 + p.id * 0.83)
          const side = p.side || (k < 0 ? -1 : 1)
          const lift = 0.048 + life * (load * (3.05 + k + 0.85 * powder) - 4.905 * life)
          if (lift <= 0) continue
          const lateral = life * (side * load * (3.4 + k) + b.vx * 0.22)
          const x = p.x + (prev ? (prev.x - p.x) * u : 0) + lateral
          const y = p.y + (prev ? (prev.y - p.y) * u : 0) + lift
          const z = -p.s + (prev ? (p.s - prev.s) * u : 0) - life * b.pace * (2.2 + k)
          if (load > 0.22 || i === 0) point(mist, x, y, z)
          point(specks, x + life * 0.84 * k, y + lift * 0.44, z + 0.19 * k)
          if (load > 0.5) point(specks, x + life * cos(b.time * 173 + i), y - lift * 0.24, z - 0.15 * k)
        }
      }
    }
    if (r.joints || r.air || r.finish != null || (!onIce && r.s >= course.length)) return
    const tilt = r.s === 0 ? Math.atan(course.height(r.x, 1) - r.y) : r.tilt
    temp.position.set(r.x, r.y + 0.04, -r.s)
    temp.rotation.set(tilt, -atan2(r.vx, max(2, r.v)), 0, 'YXZ')
    temp.scale.set(r.fall ? 1.8 : 1.1, 1, 3.1)
    temp.updateMatrix()
    shadows.setMatrixAt(shadows.count++, temp.matrix)
  }
  function update(riders, slides, time, focus) {
    if (time < lastTime - 0.12 || time - lastTime > 1 || !riders.length) {
      history.clear()
      wakes.clear()
    } else time = max(time, lastTime)
    lastTime = time
    for (const layer of layers) {
      if (layer.isPoints) layer.geometry.setDrawRange(0, 0)
      else layer.count = 0
    }
    // Split screen draws the same instant twice with independent chasers.
    let cue
    if (!reduced?.matches && riders.length > 1) {
      if (!wakes.has(focus.id)) wakes.set(focus.id, createSlipstream())
      cue = wakes.get(focus.id)(riders, focus, time)
    }
    for (const rider of riders) {
      if (abs(rider.s - focus.s) < 62) trace(rider, time, focus, cue)
    }
    sparks.visible = sparks.geometry.drawRange.count > 0
    if (sparks.visible) {
      // Send only the live prefix, even though the pool fits a full room.
      for (const attr of [flare, sparks.geometry.attributes.position]) {
        attr.clearUpdateRanges()
        attr.addUpdateRange(0, sparks.geometry.drawRange.count * attr.itemSize)
        attr.needsUpdate = true
      }
    }
    wisps.visible = wisps.geometry.drawRange.count > 0
    for (const slide of slides) {
      if (!focus || abs(slide.s - focus.s) > 100) continue
      for (let i = 0; i < 30; i++) {
        const r = slide.r * Math.sqrt((i + 0.5) / 30)
        const x = slide.x + r * cos(i * 2.4 + time * 0.6),
          s = slide.s + r * sin(i * 2.4 + time * 0.6)
        const y = course.height(x, s) + 0.35 + 0.32 * sin(time * 6 + i * 2.9)
        point(drifts, x, y, -s)
      }
    }
    for (const layer of layers) {
      if (!layer.visible || layer === sparks) continue
      if (layer.isPoints) layer.geometry.attributes.position.needsUpdate = true
      else layer.instanceMatrix.needsUpdate = true
    }
  }
  function dispose() {
    for (const layer of layers) {
      layer.material.dispose()
      if (layer.isPoints) layer.geometry.dispose()
      else layer.dispose()
    }
    plane.dispose()
    track.dispose()
    dot.dispose()
    history.clear()
    wakes.clear()
  }
  return { update, dispose }
}
