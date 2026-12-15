import { rockSnow } from './rock-snow.js'
import { PATCH } from './wild.js'
import windShader from './wind.glsl?raw'
import { flutter } from './cloth.js'
import { undergrowth } from './undergrowth.js'
import * as meadow from './physics.js'
import noise from './noise.glsl?raw'
import * as T from 'three'
import { rng } from './alpine.js'
import { height, LENGTH, gate } from './physics.js'
const { sin, cos } = Math
const random = rng(945)
const vertexMat = new T.MeshLambertMaterial({
  vertexColors: true,
  side: T.DoubleSide,
})
const navy = 0x152c45,
  red = 0xef2419
// Adapted from glsl-studies' 03_snow_sliding_off_a_pine_bough (MIT).
// Bake the shoot silhouettes and merged snow fields once. Only the bending,
// lighting and snow tint run on the GPU, even on the distant forest.
let atlas
function branches() {
  if (atlas) return atlas
  const random = rng(74)
  const n = 320
  atlas = texture(
    n * 2,
    n * 2,
    (c) => {
      for (let index = 0; index < 4; index++) {
        const ox = (index % 2) * n,
          oy = Math.floor(index / 2) * n
        c.save()
        c.translate(ox, oy)
        c.beginPath()
        c.rect(5, 4, n - 10, n - 8)
        c.clip()
        const field = new Float32Array(n * n)
        const load = [0.94, 0.64, 1.23, 0.79][index]
        // Positive height is above the needles. Small overlapping lobes settle
        // into a single rounded cap, with narrower ridges over the new shoots.
        function cap(x, y, w, h, weight) {
          const x0 = Math.max(4, Math.floor(x - w)),
            x1 = Math.min(n - 4, x + w)
          const y0 = Math.max(4, Math.floor(y - h)),
            y1 = Math.min(n - 4, y + h)
          for (let j = y0; j < y1; j++) {
            const row = 1 - ((j - y) / h) ** 2
            for (let i = x0; i < x1; i++) {
              const d = row - ((i - x) / w) ** 2
              if (d <= 0) continue
              const k = j * n + i
              const z = weight * d
              const blend = Math.max(0, 0.4 - Math.abs(z - field[k]))
              field[k] = Math.max(field[k], z) + blend * blend * 0.625
            }
          }
        }
        function shoot(x, y, a, len, size) {
          const tx = sin(a),
            ty = cos(a)
          c.lineCap = 'round'
          c.strokeStyle = '#17332f'
          c.lineWidth = 6 * size
          c.beginPath()
          c.moveTo(x, y)
          c.lineTo(x + len * tx, y + len * ty)
          c.stroke()
          for (let j = 0; j < len * 0.7; j++) {
            const t = j / (len * 0.7)
            const side = j % 2 ? 1 : -1
            const u = x + len * tx * t,
              v = y + len * ty * t
            const theta = a + side * (0.33 + random() * 1.13) * (1 - 0.58 * t)
            const reach = size * (9 + 21 * random())
            const w = size * (1 + 2.6 * random())
            c.beginPath()
            c.moveTo(u - ty * w, v + tx * w)
            c.lineTo(u + reach * sin(theta), v + reach * cos(theta))
            c.lineTo(u + ty * w, v - tx * w)
            c.fillStyle = ['#153f3d', '#213e34', '#092e33', '#315545', '#204f4a'][Math.floor(random() * 5)]
            c.fill()
          }
        }
        shoot(160, 6, 0, 278, 1)
        for (let j = 0; j < 22; j++) {
          const side = j % 2 ? 1 : -1
          const t = (j + random() * 0.6) / 22
          const x = 160 + 7 * sin(13 * t + index),
            y = 6 + 247 * t
          const a = side * (0.78 + random() * 0.58 - 0.46 * t)
          const len = (125 + random() * 27) * (1 - 0.71 * t)
          const dx = sin(a) * len,
            dy = cos(a) * len
          shoot(x, y, a, len, 0.88)
          for (let m = 1; m < 7; m++) {
            const q = m / 8
            shoot(x + dx * q, y + dy * q, a + (m % 2 ? -0.73 : 0.6) * side, 16 + 28 * random(), 0.66)
          }
          const r = (1 - 0.45 * t) * load
          cap(x, y + 18, r * 44, r * 46, 1.3)
          if (random() > 0.26) {
            const end = 0.39 + 0.52 * random()
            for (let k = 0; k < 6; k++) {
              const u = k / 6
              const size = r * (1 - 0.38 * u)
              cap(
                x + dx * u * end,
                y + dy * u * end + 10,
                size * (25 + 12 * random()),
                size * (26 + 15 * random()),
                0.7 + 0.46 * random(),
              )
            }
          }
        }
        c.restore()
        const pixels = c.getImageData(ox, oy, n, n),
          data = pixels.data
        for (let y = 3; y < n - 3; y++)
          for (let x = 3; x < n - 3; x++) {
            const i = y * n + x,
              h = field[i]
            if (h === 0) continue
            const grit = random() - 0.5
            const mass = h + 0.045 * sin(x * 0.29 + y * 0.18) + 0.08 * grit
            const k = i * 4
            if (mass < 0.18) {
              for (let channel = 0; channel < 3; channel++) data[k + channel] *= 0.68
              continue
            }
            const dx = (field[i - 1] - field[i + 1]) * 11
            const dy = (field[i - n] - field[i + n]) * 11
            const slope = (0.42 + dx * 0.35 - dy * 0.71) / Math.sqrt(0.36 + dx * dx + dy * dy)
            const light = Math.max(
              0,
              Math.min(1, 0.37 + 0.62 * slope + 0.23 * Math.min(1, mass) + 0.08 * grit),
            )
            data[k] = 102 + 151 * light
            data[k + 1] = 137 + 116 * light
            data[k + 2] = 174 + 81 * light
            data[k + 3] = 255
          }
        c.putImageData(pixels, ox, oy)
      }
    },
    true,
  )
  atlas.anisotropy = 2
  return atlas
}
function bough(clearance, time) {
  const mat = new T.MeshLambertMaterial({
    map: branches(),
    alphaTest: 0.34,
    side: T.DoubleSide,
    vertexColors: true,
  })
  // Give the depth pass the same silhouette and wind phase as the canopy.
  const depth = new T.MeshDepthMaterial({
    depthPacking: T.RGBADepthPacking,
    map: mat.map,
    alphaTest: mat.alphaTest,
    side: T.DoubleSide,
  })
  function bend(shader) {
    shader.uniforms.pineTime = time
    shader.vertexShader =
      windShader +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
 #include <begin_vertex>

 float tint;
 transformed=windBough(transformed,tint);
 #ifdef USE_COLOR
 vColor.rgb*=tint;
 #endif
 `,
      )
  }
  depth.customProgramCacheKey = () => 'fir-snow-shadow'
  depth.onBeforeCompile = bend
  mat.customProgramCacheKey = () => 'fir-snow-drift'
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.clearance = clearance
    bend(shader)
    shader.fragmentShader =
      noise +
      '\nuniform float clearance;\n' +
      shader.fragmentShader.replace(
        '#include <alphatest_fragment>',
        `
   // Leave a clear sight line between camera and skier after a near miss.
   // Fade only the twigs in the actual sightline. The previous near-plane
   // cut removed complete boughs at the edges of the frame while turning.
   float d=vViewPosition.z;
   float corridor=clearance>0.?clearance+.52:5.8;
   if(d<corridor+1.){
    float centre=length(vViewPosition.xy*vec2(.94,1.05));
    float visibility=max(smoothstep(.10*d+.14,.29*d+.38,centre),smoothstep(corridor-.85,corridor+.8,d));
    if(visibility<fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584)))))discard;
   }
   #include <alphatest_fragment>
   if(diffuseColor.b>.19){
     float grain=d<16.?valueNoise(vMapUv*401.):.5;
     float frost=1.-smoothstep(3.,14.,vViewPosition.z);
     float up=abs(inverseTransformDirection(normalize(vNormal),viewMatrix).y);
     diffuseColor.rgb*=.79+.24*smoothstep(.10,.74,up);
     diffuseColor.rgb*=1.+frost*((grain-.5)*.16+.14*smoothstep(.84,.98,grain));
   }
  `,
      )
  }
  return { leaves: mat, depth }
}
function fir(far, mobile = false, jump = false) {
  const pts = [],
    uv = [],
    idx = [],
    colors = [],
    branch = [],
    flex = []
  const random = rng(far ? 824 : 121)
  const count = far ? (mobile ? (jump ? 18 : 14) : 24) : mobile ? (jump ? 30 : 36) : 76
  const g = new T.BufferGeometry()
  for (let i = 0; i < count; i++) {
    const u = i / count
    const a = 2.39996 * i + 0.67 * random(),
      n = far ? 1 : 2
    const radius = (1 - 0.86 * u) * (0.206 + 0.099 * random())
    // Slight whorls and sharp sky gaps like glsl-studies spruce fan impostors.
    const tier = Math.floor(i / 5)
    const base = 0.198 + 0.805 * (far ? u : (tier * 5 + 0.57 * (i % 5) + random() * 0.68) / count)
    const sag = (0.079 + 0.045 * random()) * (1 - 0.76 * u) + 0.012
    const spread = far ? 0.98 : (mobile ? 0.65 : 0.49) + 0.18 * random()
    const tile = Math.floor(random() * 4)
    const curve = (random() - 0.5) * radius * 0.32
    const roll = (random() - 0.5) * 0.5
    const occlusion = 0.7 + 0.29 * random()
    const columns = far || mobile || i % 3 !== 0 ? 1 : 2,
      stride = 2 * columns + 1
    for (let j = 0; j <= n; j++)
      for (let col = -columns; col <= columns; col++) {
        const k = col / columns,
          t = j / n
        const dx = k * radius * spread * (0.43 + 0.72 * t) + curve * t * t
        const r = radius * t
        const drape = radius * (0.21 + 0.074 * sin(i * 6.8))
        const cushion = 0.067 * radius * (1 - k * k) * sin(t * 3.14)
        const curl = radius * 0.058 * t * t * t
        const y =
          base +
          cushion +
          curl -
          sag * t * (0.45 + 0.55 * t) -
          Math.abs(k) ** 1.5 * drape * (0.36 + 0.77 * t) +
          dx * roll
        flex.push(t, [0.78, 1, 0.52, 0.92][tile])
        const q = pts.length / 3
        pts.push(cos(a) * r - sin(a) * dx, y, sin(a) * r + cos(a) * dx)
        branch.push(cos(a) * radius * 0.64, base - sag * 0.63, sin(a) * radius * 0.64)
        uv.push(((k + 1) / 2 + (tile % 2)) / 2, 1 - (t + Math.floor(tile / 2)) / 2)
        const light = occlusion * (0.47 + 0.62 * t + 0.17 * u + 0.13 * (1 - k * k))
        colors.push(light * 0.93, light, light * 1.04)
        if (j > 0 && col > -columns) idx.push(q - stride - 1, q - 1, q, q - stride - 1, q, q - stride)
      }
  }
  g.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  g.setAttribute('shootFlex', new T.Float32BufferAttribute(flex, 2))
  g.setAttribute('shootCenter', new T.Float32BufferAttribute(branch, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}
function rock() {
  const g = new T.IcosahedronGeometry(1, 4)
  const a = g.attributes.position
  g.setAttribute('capDir', a.clone())
  for (let i = 0; i < a.count; i++) {
    const x = a.getX(i),
      y = a.getY(i),
      z = a.getZ(i)
    // Keep the snow crown close to the collision ellipsoid.
    const rough = (sin(x * 7 + z * 4 + y) * 0.155 + 0.082 * cos(z * 9 + y * 13)) * (1 - 0.74 * Math.max(0, y))
    a.setXYZ(i, x * (1 + rough), Math.min(0.92, y * (0.92 + rough) + 0.055 * x), z * (1 + rough))
  }
  g.computeVertexNormals()
  return g
}
export function scenery(scene, mobile, terrain = meadow, caps = rockSnow(terrain)) {
  const { height, center, width, obstacles } = terrain
  const list = [],
    far = [],
    rocks = []
  const add = (arr, x, s, w, h, rot = random() * 6, y = height(x, s), d = w) =>
    arr.push([x, y, -s, w, h, d, rot])
  if (!terrain.endless)
    for (const [x, s, k, r, h] of obstacles)
      if (k === 'pine') {
        // Trunk at the snow line matches the collision cylinder. These
        // young spruces are mixed in with much older, taller edge trees.
        const full = s % 3 !== 0
        add(list, x, s, full ? r / 0.042 : h, full ? h * 3.4 : h)
      } else add(rocks, x, s, r, h, 0, height(x, s) - 0.16)
  if (!terrain.endless)
    for (const sign of [-1, 1]) {
      for (let i = 0; i < 99; i++) {
        const s = terrain.free
            ? terrain.treeline + random() * (terrain.LENGTH + 46 - terrain.treeline)
            : random() * 478 - 8,
          x = center(s) + sign * (width(s) + 2 + random() * 11),
          h = 3 + random() * 9
        if (i % 7 === 0) add(rocks, x, s, h * 0.36, h * 0.28)
        else if (i % 3 === 1) add(list, x, s, h * 3.6, h * 9)
        else add(list, x, s, h * 1.22, h * 2.06)
      }
      for (let i = 0; i < 272; i++) {
        const s = terrain.free
            ? terrain.treeline + random() * (terrain.LENGTH + 46 - terrain.treeline)
            : random() * 480 - 5,
          h = 4 + random() * 12
        add(far, center(s) + sign * (width(s) + 12 + random() * 61), s, h * 2.65, h * 6)
      }
    }
  // Mature trunks frame the clearing; leave the skyline open.
  for (const [x, s, h] of terrain.free
    ? []
    : terrain.jump
      ? [
          [-11, 6, 86],
          [14, 11, 94],
          [-18, 34, 76],
          [18, 62, 76],
          [-12, 94, 91],
        ]
      : [
          [-13, 8, 89],
          [15, 16, 106],
          [-19, 63, 85],
          [18, 165, 98],
          [-18, 197, 86],
        ]) {
    if (terrain.jump || Math.abs(x - center(s)) > width(s) + 1) add(list, x, s, h * 0.38, h)
  }
  const data = [],
    tmp = new T.Object3D()
  const rockDepth = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking })
  function batch(
    arr,
    geo,
    mat,
    shadow = true,
    lo = 0,
    hi = terrain.free ? Math.ceil((terrain.LENGTH + 70) / 44) : 12,
  ) {
    if (terrain.endless) return
    for (let i = lo; i < hi; i++) {
      const items = arr.filter((v) => Math.floor((-v[2] + 10) / 44) === i)
      if (!items.length) continue
      const mesh = new T.InstancedMesh(geo, mat, items.length)
      items.forEach(([x, y, z, w, h, d, a], j) => {
        tmp.position.set(x, y, z)
        tmp.rotation.y = a
        tmp.scale.set(w, h, d)
        tmp.updateMatrix()
        mesh.setMatrixAt(j, tmp.matrix)
      })
      if (mat === leaves && shadow) mesh.customDepthMaterial = depth
      if (geo.attributes.capDir) mesh.customDepthMaterial = rockDepth
      mesh.castShadow = shadow
      mesh.receiveShadow = shadow
      scene.add(mesh)
      data.push([i * 44 + 12, mesh, shadow])
    }
  }
  const clearance = { value: 0 }
  const time = { value: 0 }
  const { leaves, depth } = bough(clearance, time)
  const wood = new T.MeshLambertMaterial()
  wood.customProgramCacheKey = () => 'fir-bark'
  wood.onBeforeCompile = (shader) => {
    shader.uniforms.clearance = clearance
    shader.vertexShader =
      'varying vec2 barkUv;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      barkUv=vec2(uv.x, position.y * (length(instanceMatrix[1].xyz)>36.?3.6:1.));
    `,
      )
    shader.fragmentShader =
      noise +
      '\nuniform float clearance;varying vec2 barkUv;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
     if(vViewPosition.z<clearance)discard;
     #include <color_fragment>
     float flakes=valueNoise(barkUv*vec2(13.,62.));
     vec2 grain=vec2(barkUv.x*44.+1.13*flakes,barkUv.y*19.+1.26*flakes);
     float grooves=.75*valueNoise(grain)+.25*valueNoise(grain*3.);
     vec3 bark=mix(vec3(.027,.019,.017),vec3(.21,.117,.064),grooves*grooves+.26*flakes);
     // Raised, flaking plates separated by deep longitudinal cracks.
     vec2 plate=grain*vec2(.57,1.15)+vec2(.25*grooves,flakes*.64);
     plate.y+=hash12(vec2(0.,floor(plate.x)));
     vec2 split=.5-abs(fract(plate)-.5);
     float relief=smoothstep(.009,.148,min(split.x,split.y*3.7)+.12*(flakes-.5));
     bark*=.43+.63*relief+.21*valueNoise(plate*5.);
     float coating=1.-smoothstep(.0,.026,barkUv.y-.018*flakes-.008*grooves+.01);
     coating=max(coating,smoothstep(.78,.97,flakes+.14*grooves)*(.48+.52*relief));
     diffuseColor.rgb=mix(bark*mix(1.,.53,smoothstep(.1,.24,barkUv.y)),vec3(.69,.81,.95),coating*.86);
    `,
      )
  }
  const trunk = new T.LatheGeometry(
    [
      new T.Vector2(0.05, -0.064),
      new T.Vector2(0.042, 0.01),
      new T.Vector2(0.029, 0.089),
      new T.Vector2(0.009, 0.93),
    ],
    mobile ? 7 : 10,
  )
  const distantTrunk = new T.CylinderGeometry(0.01, 0.029, 0.98, 5, 1, true).translate(0, 0.425, 0)
  batch(list, fir(false, mobile, terrain.jump), leaves)
  batch(list, trunk, wood)
  batch(far, fir(true, mobile), leaves, false)
  batch(far, distantTrunk, wood, false)
  const granite = new T.MeshLambertMaterial({ side: T.DoubleSide })
  const map = new T.DataTexture(caps.pixels, caps.N, caps.N * caps.slots, T.RGFormat)
  map.magFilter = map.minFilter = T.LinearFilter
  map.needsUpdate = true
  function capVertex(shader) {
    shader.uniforms.caps = { value: caps.centres }
    shader.uniforms.capMap = { value: map }
    shader.vertexShader =
      `
      attribute vec3 capDir;
      uniform vec4 caps[${caps.slots}];
      uniform sampler2D capMap;
      varying vec3 local, capUV;
    ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      local = position;
      capUV = vec3(0.);
      if (caps[0].w > 0. && capDir.y > .05) {
        for(int i=0; i<${caps.slots}; i++){
          vec2 delta = instanceMatrix[3].xz - caps[i].xy;
          if(caps[i].w > 0. && dot(delta,delta) < .000001) {
            vec2 dir = (mat3(instanceMatrix)*capDir).xz / length(instanceMatrix[0].xyz);
            vec2 uv = .5 + .5*dir/(1.+capDir.y);
            capUV = vec3(uv.x, (uv.y+caps[i].z)/${caps.slots}.0, 1.);
            vec2 snow = texture2D(capMap, capUV.xy).rg;
            float h = instanceMatrix[1].y;
            float depth = min(.16, .16/h)*smoothstep(.22,.57,capDir.y);
            transformed.y += (.22*snow.g-snow.r)*depth;
          }
        }
      }
    `,
      )
  }
  rockDepth.onBeforeCompile = capVertex
  granite.onBeforeCompile = (shader) => {
    shader.uniforms.clearance = clearance
    capVertex(shader)
    shader.fragmentShader =
      noise +
      '\nuniform float clearance; uniform sampler2D capMap; varying vec3 local, capUV;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
    if(vViewPosition.z<clearance-(capUV.z>.5?1.2:0.))discard;
    vec2 uv=(local.xy+local.zy*.67)*8.;
    float veins=fb(uv+vec2(1.,.3)*fb3(uv*2.6));
    float coat=smoothstep(.27,.32,local.y+.49*(veins-.48));
    vec3 cliff=mix(vec3(.027,.036,.05),vec3(.22,.26,.29),veins*veins+fb3(uv*6.)*.16);
    vec2 cut=vec2(0.);
    if(capUV.z>.99) cut=texture2D(capMap,capUV.xy).rg;
    float scrape = smoothstep(.52,.82,cut.r + (veins-.48)*.82);
    coat *= 1.-scrape;
    vec3 snow = mix(vec3(.83,.92,1.),vec3(.44,.63,.82),cut.r);
    diffuseColor.rgb=mix(cliff*(1.-.28*scrape),snow*(.8+veins*.24+.12*cut.g),coat);
  `,
      )
  }
  batch(rocks, rock(), granite)
  if (terrain.endless) {
    // Share materials and geometry across streamed patches. Per-instance
    // transforms are replaced only when a new 21-unit cell comes into view.
    function pool(geo, mat, capacity) {
      const mesh = new T.InstancedMesh(geo, mat, capacity)
      mesh.castShadow = mesh.receiveShadow = true
      mesh.frustumCulled = false
      if (mat === leaves) mesh.customDepthMaterial = depth
      if (geo.attributes.capDir) mesh.customDepthMaterial = rockDepth
      scene.add(mesh)
      return mesh
    }
    const firs = pool(fir(false, mobile), leaves, 320),
      trunks = pool(trunk, wood, 320),
      crags = pool(rock(), granite, 480)
    const distant = pool(fir(true, mobile), leaves, 520),
      woodland = pool(distantTrunk, wood, 520)
    woodland.castShadow = distant.castShadow = false
    const groups = [firs, trunks, crags, distant, woodland]
    let last
    return (s, cut, seconds, tier, x) => {
      time.value = seconds
      clearance.value = cut
      if (caps.flush()) map.needsUpdate = true
      const X = Math.round(x / 21) * 21,
        S = Math.round(s / 21) * 21,
        key = X + '/' + S
      if (last === key) return
      last = key
      for (const group of groups) group.count = 0
      for (let i = Math.floor((X - 175) / PATCH); i <= Math.floor((X + 175) / PATCH); i++)
        for (let j = Math.floor((S - 54) / PATCH); j <= Math.floor((S + 205) / PATCH); j++) {
          for (const [u, v, type, r, h] of terrain.chunk(i, j).obstacles) {
            const d = Math.hypot(u - X, v - S)
            if (v < S - 38 || d > 165) continue
            tmp.position.set(u, height(u, v) - (type === 'rock' ? 0.16 : 0), -v)
            tmp.rotation.y = u * 0.73 + v * 0.31
            if (type === 'rock') tmp.scale.set(r, h, r)
            else tmp.scale.set(r / 0.042, h * 3.4, r / 0.042)
            tmp.updateMatrix()
            const pair = type === 'rock' ? [crags] : d < 70 ? [firs, trunks] : [distant, woodland]
            for (const mesh of pair)
              if (mesh.count < mesh.instanceMatrix.count) mesh.setMatrixAt(mesh.count++, tmp.matrix)
          }
        }
      for (const group of groups) group.instanceMatrix.needsUpdate = true
    }
  }
  const detail = undergrowth(scene, terrain, list)
  return (s, cut = 0, seconds = 0, tier = 1) => {
    detail(s, tier)
    time.value = seconds
    clearance.value = cut
    if (caps.flush()) map.needsUpdate = true
    for (const [d, mesh, casts] of data) {
      mesh.visible = d - s > -37 && d - s < (mobile ? 110 : 145)
      mesh.castShadow = casts && Math.abs(d - s) < 53
    }
  }
}
function texture(w, h, draw, willReadFrequently = false) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d', { willReadFrequently }), w, h)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 8
  return map
}
export function raceKit(scene) {
  const white = new T.MeshLambertMaterial({ color: 0xfefefe }),
    dark = new T.MeshLambertMaterial({ color: navy })
  const vermilion = new T.MeshLambertMaterial({ color: red })
  function put(geo, mat, x, y, s) {
    const m = new T.Mesh(geo, mat)
    m.position.set(x, y, -s)
    m.castShadow = true
    scene.add(m)
    return m
  }
  const bib = texture(440, 320, (c, w, h) => {
    c.fillStyle = '#de162b'
    c.fillRect(0, 0, w, h)
    c.fillStyle = '#fff'
    c.fillRect(120, 0, 80, h)
    c.fillRect(0, 120, w, 80)
    c.fillStyle = '#032757'
    c.fillRect(140, 0, 40, h)
    c.fillRect(0, 140, w, 40)
    c.fillStyle = '#ece3cd'
    c.fillRect(0, 0, 13, h)
    c.strokeStyle = 'rgba(48,22,19,.38)'
    c.lineWidth = 2
    c.setLineDash([5, 3])
    c.strokeRect(8, 6, w - 15, h - 12)
    // A low-contrast woven rib in the printed fabric.
    c.fillStyle = 'rgba(40,19,28,.08)'
    for (let i = 0; i < w; i += 4) c.fillRect(i, 0, 1, h)
    for (let j = 0; j < h; j += 4) c.fillRect(0, j, w, 1)
  })
  const banners = []
  for (const sign of [-1, 1]) {
    const x = sign * 10.35,
      s = 8.5,
      y = height(x, s)
    put(new T.CylinderGeometry(0.041, 0.063, 4.45, 10), dark, x, y + 2.18, s)
    put(new T.CylinderGeometry(0.064, 0.068, 1.32, 10), vermilion, x, y + 0.54, s)
    put(new T.SphereGeometry(0.078), white, x, y + 4.42, s)
    for (const offset of [-0.69, 0.69])
      put(new T.CylinderGeometry(0.064, 0.064, 0.067, 10), white, x, y + 3.59 + offset, s)
    banners.push(flutter(scene, x - 0.035, y + 3.59, s, 2.14, 1.56, { map: bib }))
    const bx = gate + 10.35 * sign,
      base = height(gate, LENGTH)
    put(new T.BoxGeometry(0.75, 13, 0.95), vermilion, bx, base + 2.1, LENGTH)
    for (let i = 0; i < 3; i++) put(new T.BoxGeometry(0.78, 0.4, 1), white, bx, base + 1.6 + i * 0.78, LENGTH)
  }
  const arch = texture(2048, 256, (c, w, h) => {
    c.fillStyle = '#f43424'
    c.fillRect(0, 0, w, h)
    c.fillStyle = 'white'
    c.font = 'italic 900 215px Arial'
    c.textAlign = 'center'
    c.fillText('MÅL', w / 2, 210)
    for (let i = 0; i < 10; i++)
      for (let j = 0; j < 4; j++) {
        c.fillStyle = (i + j) % 2 ? 'white' : '#0a2236'
        c.fillRect(i * 64, j * 64, 64, 64)
        c.fillRect(w - (i + 1) * 64, j * 64, 64, 64)
      }
  })
  put(
    new T.BoxGeometry(21.5, 2.68, 1.05),
    new T.MeshBasicMaterial({ map: arch }),
    gate,
    height(gate, LENGTH) + 7.5,
    LENGTH,
  )
  return (time) => {
    for (const wave of banners) wave(time)
  }
}
