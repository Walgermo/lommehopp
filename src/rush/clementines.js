import * as T from 'three/webgpu'
import { duration, settleTicks } from './spill.js'
import { frozenLight } from './snow-light.js'
const { sin, cos, PI, min, max, hypot } = Math

// A tile of oil glands. Bake the rolled lip, sunken centre and finer grain
// together so the highlight breaks up close to the camera and filters at speed.
function peel() {
  const n = 128
  const height = new Float32Array(n * n)
  const texels = new Uint8Array(n * n * 4)
  let seed = 7135
  const rand = () => ((seed = Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const at = (x, y) => (x & (n - 1)) + n * (y & (n - 1))
  for (let i = 0; i < height.length; i++) height[i] = 0.11 * (rand() - 0.5)
  for (let i = 0; i < 390; i++) {
    const u = n * rand(),
      v = n * rand(),
      size = 0.8 + 1.35 * rand()
    for (let y = Math.floor(v) - 5; y <= v + 5; y++)
      for (let x = Math.floor(u) - 5; x <= u + 5; x++) {
        const d = ((x - u) ** 2 + (y - v) ** 2) / (size * size)
        height[at(x, y)] += (0.54 * d - 0.56) * Math.exp(-d)
      }
  }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = at(x, y)
      const dx = height[at(x - 1, y)] - height[at(x + 1, y)]
      const dy = height[at(x, y - 1)] - height[at(x, y + 1)]
      texels[4 * i] = 128 + 56 * dx
      texels[4 * i + 1] = 128 + 56 * dy
      texels[4 * i + 2] = 255
      texels[4 * i + 3] = max(0, min(255, 224 + 148 * height[i]))
    }
  const map = new T.DataTexture(texels, n, n)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}

// One continuous surface from the cut end of the stem through five
// pointed sepals and the shoulders of the peel to the bottom dimple.
function mandarin() {
  const cols = 40,
    rows = 25
  const geo = new T.SphereGeometry(1, cols, rows)
  const { position, uv, normal } = geo.attributes
  const color = new T.BufferAttribute(new Float32Array(position.count * 3), 3)
  geo.setAttribute('color', color)
  for (let i = 0; i < position.count; i++) {
    const row = Math.floor(i / (cols + 1)),
      u = uv.getX(i)
    const a = u * PI * 2
    if (row < 6) {
      const lobe = (0.5 + 0.5 * cos(5 * a)) ** 2
      const [r, y, red, green, blue] = [
        [0, 1.055, 0.45, 0.28, 0.066],
        [0.043, 1.05, 0.27, 0.17, 0.04],
        [0.052, 0.924, 0.072, 0.105, 0.008],
        [0.095, 0.915 + 0.013 * lobe, 0.18, 0.29, 0.026],
        [0.13 + 0.12 * lobe, 0.888 + 0.032 * lobe, 0.09, 0.18, 0.009],
        [0.137 + 0.119 * lobe, 0.872 + 0.034 * lobe, 0.54, 0.105, 0.002],
      ][row]
      position.setXYZ(i, -cos(a) * r + max(0, y - 0.93) * 0.34, y, sin(a) * r)
      color.setXYZ(i, red, green, blue)
      uv.setXY(i, u, 1.2 - row * 0.04)
      continue
    }
    const t = (row - 6) / (rows - 6)
    const theta = 0.29 + (PI - 0.29) * t
    const h = cos(theta),
      w = sin(theta)
    const fold = (0.5 + 0.5 * cos(10 * a + 0.48 * sin(3 * a) + 0.45 * h)) ** 2
    const pit = Math.exp(-21 * w * w)
    const r = w * (1.018 + 0.06 * h * h + 0.008 * sin(3 * a) - fold * (0.009 + 0.026 * h ** 4))
    const y = h * (0.959 - 0.105 * pit - 0.042 * fold * h ** 6 * w)
    const blush = sin(2 * a + 5 * h) * cos(3 * a - 4 * h)
    const shade = 1 - 0.52 * pit - fold * (0.037 + 0.09 * h ** 4)
    position.setXYZ(i, -cos(a) * r, y, sin(a) * r)
    color.setXYZ(i, shade, shade * (0.225 + 0.048 * blush + 0.038 * h), 0.004 * shade)
    uv.setXY(i, u, 0.96 * (1 - t))
  }
  geo.computeVertexNormals()
  // Share normals, but keep separate UVs along the texture seam.
  const a = new T.Vector3(),
    b = new T.Vector3()
  for (let i = 0; i < position.count; i += cols + 1) {
    a.fromBufferAttribute(normal, i)
      .add(b.fromBufferAttribute(normal, i + cols))
      .normalize()
    normal.setXYZ(i, a.x, a.y, a.z)
    normal.setXYZ(i + cols, a.x, a.y, a.z)
  }
  for (let i = 0; i <= cols; i++) {
    normal.setXYZ(i, 0, 1, 0)
    normal.setXYZ(position.count - i - 1, 0, -1, 0)
  }
  return geo.scale(0.47, 0.47, 0.47)
}

function rind() {
  const mat = new T.MeshLambertMaterial({ vertexColors: true, normalMap: peel() })
  mat.customProgramCacheKey = () => 'rush-clementine'
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + frozenLight)
      .replace(
        '#include <normal_fragment_maps>',
        `
        vec4 pore = texture2D(normalMap, vNormalMapUv * vec2(4., 2.));
        float skin = smoothstep(.4,.74,diffuseColor.r);
        vec2 slope = (pore.xy * 2. - 1.) * skin;
        normal = normalize(tbn * vec3(slope,1.));
        diffuseColor.rgb *= mix(1., .42 + .66 * pore.a, skin);
      `,
      )
      .replace(
        '#include <opaque_fragment>',
        `
        #if NUM_DIR_LIGHTS > 0
          vec3 l = directLight.direction;
          vec3 v = geometryViewDir;
          float rim = 1. - saturate(dot(normal, v));
          float wrap = saturate((dot(normal,l) + .42) / 1.42);
          float sheen = frozenGlint(normal,v,l, .57 - .18 * pore.a);
          outgoingLight += skin * directLight.color * (sheen + diffuseColor.rgb * wrap * .044);
          outgoingLight += skin * vec3(.18,.24,.32) * pow4(rim) * .36;
        #endif
        #include <opaque_fragment>
      `,
      )
  }
  return mat
}

function softDot() {
  const pixels = new Uint8Array(32 * 32 * 4).fill(255)
  for (let i = 0; i < 32 * 32; i++) {
    const x = ((i % 32) - 15.5) / 16,
      y = (Math.floor(i / 32) - 15.5) / 16
    pixels[i * 4 + 3] = 255 * max(0, 1 - x * x - y * y) ** 2
  }
  const map = new T.DataTexture(pixels, 32, 32)
  map.minFilter = map.magFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}

export function createClementines(root, course) {
  const count = 14
  const fruit = new T.InstancedMesh(mandarin(), rind(), count)
  fruit.name = 'clementines'
  fruit.castShadow = fruit.receiveShadow = true
  for (let i = 0; i < count; i++)
    fruit.setColorAt(i, new T.Color(0.95 + 0.05 * cos(i), 0.97 + 0.2 * sin(i * 2.4), 0.94))

  const map = softDot()
  const dot = new T.MeshBasicMaterial({
    map,
    color: 0x16315a,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -3,
  })
  const contact = new T.InstancedMesh(new T.PlaneGeometry(1.32, 1.32), dot, count)
  const flakes = 12
  const points = new T.BufferAttribute(new Float32Array(count * flakes * 3), 3)
  const plume = new T.Points(
    new T.BufferGeometry().setAttribute('position', points.setUsage(T.DynamicDrawUsage)),
    new T.PointsMaterial({
      map,
      size: 0.22,
      color: 0xe9f7ff,
      opacity: 0.86,
      transparent: true,
      depthWrite: false,
    }),
  )
  plume.frustumCulled = plume.visible = false
  root.add(plume)
  const meshes = [fruit, contact]
  for (const mesh of meshes) {
    mesh.count = 0
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.frustumCulled = false
    root.add(mesh)
  }
  const temp = new T.Object3D(),
    normal = new T.Vector3(),
    axis = new T.Vector3(0, 0, 1)
  const { height, picnic } = course
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
  return function update(fruits, time = 0) {
    fruit.count = contact.count = 0
    // At the end of the shared rolling window, let the fruit settle into the snow.
    const settle = T.MathUtils.smoothstep(time * 60, duration, duration + settleTicks)
    let specks = 0
    for (const f of fruits) {
      const { x, y, s } = f
      temp.position.set(x, y - settle * 0.62, -s)
      temp.scale.setScalar(1 - settle)
      temp.quaternion.set(f.qx, f.qy, f.qz, f.qw)
      temp.updateMatrix()
      fruit.setMatrixAt(fruit.count++, temp.matrix)
      const board = picnic && Math.abs(x - picnic.x) < 1.78 && Math.abs(s - picnic.s) < 1.7
      const ground = board ? picnic.y : height(x, s)
      if (y - ground > 0.8) continue
      if (board) normal.set(0, 1, 0)
      else
        normal
          .set(height(x - 0.5, s) - height(x + 0.5, s), 1, height(x, s + 0.5) - height(x, s - 0.5))
          .normalize()
      temp.position.set(x, ground + (board ? 0.009 : 0.035), -s)
      temp.quaternion.setFromUnitVectors(axis, normal)
      temp.updateMatrix()
      contact.setMatrixAt(contact.count++, temp.matrix)
      if (settle || board || !f.rolling || !f.grounded || reduced?.matches) continue
      const speed = hypot(f.vx, f.v)
      if (speed < 3 || course.surface(x, s) === 'ice') continue
      // Stateless ballistic arcs keep split-screen and replay views in sync.
      const load = min(1, speed / 13)
      for (let j = 0; j < flakes * load; j++) {
        const seed = j + fruit.count * 13
        const phase = time / 0.19 + seed * 0.618
        const age = 0.19 * (phase - Math.floor(phase))
        const dx = -age * f.vx * 0.64 + sin(seed * 7) * (0.13 + age * 1.26)
        const dz = age * f.v * 0.64 + cos(seed * 8) * 0.11
        const rise = 0.048 + age * (1.36 + 0.51 * sin(seed * 4) - 4.905 * age)
        points.setXYZ(specks++, x + dx, ground - (dx * normal.x + dz * normal.z) / normal.y + rise, -s + dz)
      }
    }
    plume.geometry.setDrawRange(0, specks)
    plume.visible = specks > 0
    if (plume.visible) points.needsUpdate = true
    for (const mesh of meshes) {
      mesh.visible = mesh.count > 0
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true
    }
  }
}
