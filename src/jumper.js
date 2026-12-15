import finishShader from './finish.glsl?raw'
import noise from './noise.glsl?raw'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

// Geometry, PBR materials, UV artwork and articulation groups come from
// the five Blender masters in model/. Load once, then share the immutable mesh buffers.
const loader = new GLTFLoader()
const accessory = (await loader.loadAsync('/lykt.glb')).scene
const types = ['modern', 'vintage', 'alpine', 'classic', 'retro']
const templates = await Promise.all(
  types.map(async (type) => {
    const { scene } = await loader.loadAsync('/' + (type === 'modern' ? 'hopper' : type) + '.glb')
    return scene
  }),
)

// Batch each rigid part once. Constant PBR factors travel with the vertices,
// so an elbow or binding needs one draw while retaining its material zones.
for (const template of templates)
  for (const part of template.children) {
    const meshes = part.children.filter((o) => o.isMesh && !o.material.map && o.material.name !== 'Aurora')
    const batches = meshes.map(({ geometry: g, material: m }) => {
      const geo = new T.BufferGeometry()
      geo.setIndex(g.index)
      geo.setAttribute('normal', g.attributes.normal)
      geo.setAttribute('position', g.attributes.position)
      const count = g.attributes.position.count
      const color = new T.BufferAttribute(new Float32Array(count * 3), 3)
      const pbr = new T.BufferAttribute(new Float32Array(count * 3), 3)
      const ao = g.attributes.color
      const dye = m.name === 'Rubber' ? 1 : m.name === 'Twin' ? -1 : 0
      const tint = dye ? new T.Color(1, 1, 1) : m.color
      for (let i = 0; i < count; i++) {
        color.setXYZ(i, tint.r * (ao?.getX(i) ?? 1), tint.g * (ao?.getY(i) ?? 1), tint.b * (ao?.getZ(i) ?? 1))
        pbr.setXYZ(i, m.roughness, m.metalness, +dye)
      }
      geo.setAttribute('color', color)
      geo.setAttribute('pbr', pbr)
      return geo
    })
    part.remove(...meshes)
    const mesh = new T.Mesh(mergeGeometries(batches), new T.MeshStandardMaterial({ vertexColors: true }))
    mesh.name = part.name + 'Surface'
    mesh.material.name = 'Finish'
    part.add(mesh)
  }

function finish(color, deck, optics) {
  const material = new T.MeshStandardMaterial({ vertexColors: true })
  material.customProgramCacheKey = () => 'molded-rubber'
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, optics)
    shader.uniforms.rubber = { value: color }
    shader.uniforms.deck = { value: deck }
    shader.vertexShader =
      'attribute vec3 pbr; varying vec3 vPbr,mould;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n vPbr = pbr; mould=position;',
      )
    shader.fragmentShader =
      noise +
      'uniform vec3 rubber,deck,daylight,weather; uniform float wear,frostLoad,night; uniform vec3 trees[6]; varying vec3 vPbr,mould;\n' +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
        diffuseColor.rgb *= vPbr.z<0.?deck:mix(vec3(1.), rubber, vPbr.z);
        ${finishShader}`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          'float roughnessFactor=clamp(mix(vPbr.x+.14*nick+.2*scuff-.13*load,.84,frozen),.085,1.);',
        )
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vPbr.y*(1.-frozen);')
        .replace(
          '#include <opaque_fragment>',
          `
        vec3 eye = normalize(vViewPosition);
        float rim = pow(1.0 - saturate(dot(eye,normal)), 4.0);
        float h = inverseTransformDirection(reflect(-eye,normal),viewMatrix).y;
        vec3 snow = vec3(.78,.88,1.);
        vec3 sky = mix(vec3(.96,.97,1.),vec3(.14,.41,.92),smoothstep(.1,.8,h));
        vec3 landscape = mix(snow,sky,smoothstep(-.1,.2,h));
        vec3 rayDir=inverseTransformDirection(reflect(-eye,normal),viewMatrix);
        float forest=0.;
        for(int i=0;i<6;i++){
          vec3 tree=trees[i];
          float a=length(normalize(rayDir.xz)-tree.xy);
          forest=max(forest,1.-smoothstep(.012,tree.z,a));
        }
        landscape*=1.-.74*forest*smoothstep(-.28,.1,h)*(1.-smoothstep(.55,.92,h));
        landscape=mix(landscape,vec3(.67,.76,.87),weather.x*.44);
        landscape*=mix(vec3(1.),vec3(1.16,.63,.42),max(weather.y,0.)*.65);
        landscape+=vec3(1.,.83,.64)*pow(max(0.,dot(daylight,rayDir)),88.)*(1.-weather.x);
        landscape*=mix(vec3(1.),vec3(.136,.205,.34),max(night,-weather.y*.64));
        vec3 coat = landscape * (.012+.24*rim);
        coat += vec3(1.,.95,.91)*(.05*smoothstep(.07,.21,h)*(1.-smoothstep(.21,.44,h)));
        outgoingLight += (coat+.068*rubber*(1.-.85*night))*max(0.,vPbr.z);
        outgoingLight += landscape*.07*max(0.,-vPbr.z);
        outgoingLight += landscape * (.31+.24*rim)*step(.6,vPbr.y)*(1.-frozen);
        #include <opaque_fragment>
      `,
        )
  }
  return material
}

function lens(material) {
  material.customProgramCacheKey = () => 'aurora'
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      vec3 mirror = inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
      float h = mirror.y;
      float peaks = .10+.034*sin(mirror.x*18.0)+.019*cos(mirror.x*37.0);
      vec3 landscape = mix(vec3(.78,.88,1.),vec3(.14,.41,.92),smoothstep(.1,.8,h));
      landscape *= mix(.13,1.0,smoothstep(.0,.03,abs(h-peaks)-.085));
      outgoingLight += mix(vec3(1.,.14,.01),vec3(1.,.72,.13),smoothstep(.1,.35,h))*landscape*.8;
      outgoingLight += vec3(.95,.86,.64)*smoothstep(.63,.83,h);
      #include <opaque_fragment>
    `,
    )
  }
}

function rig(template, surface) {
  const root = template.clone()
  const parts = Object.fromEntries(root.children.map((o) => [o.name, o]))
  const { torso, head } = parts
  const joints = {}
  function joint(name, part, x, y, z) {
    const node = new T.Object3D()
    node.name = name + 'Anchor'
    node.position.set(x, y, z)
    part.add(node)
    joints[name] = node
  }
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? -1 : 1
    const shin = parts['shin' + side]
    const boot = parts['boot' + side]
    // The boot stays level in play and travels with the shin in a fall.
    shin.add(boot)
    delete parts['boot' + side]
    joint('ankle' + side, boot, s * 0.085, 0.162, 0)
    joint('knee' + side, shin, s * 0.085, 0.362, -0.035)
    joint('hip' + side, torso, s * 0.082, 0.693, 0.011)
    joint('shoulder' + side, torso, s * 0.206, 1.146, 0.002)
    joint('elbow' + side, parts['arm' + side], s * 0.211, 0.904, 0.031)
    joint('wrist' + side, parts['forearm' + side], s * 0.185, 0.666, 0.058)
  }
  joint('head', head, 0, 0, 0)
  joint('neck', torso, 0, 1.3, -0.022)
  root.traverse((mesh) => {
    if (!mesh.isMesh) return
    if (mesh.material.name === 'Finish') mesh.material = surface
    if (mesh.material.name === 'Aurora') lens(mesh.material)
    if (mesh.material.map) mesh.material.map.anisotropy = 8
    mesh.receiveShadow = true
    mesh.castShadow = mesh.material === surface
  })
  const pivot = new T.Vector3(0, 0.162, 0)
  const rotation = new T.Euler(0, 0, 0, 'ZXY')
  const delta = new T.Quaternion()
  const swivel = new T.Quaternion()
  const flexible = Object.values(parts)
    .filter((p) => p !== parts.ski)
    .map((body) => ({
      body,
      offset: body.position.clone().sub(pivot),
      q: body.quaternion.clone().normalize(),
    }))
  const boots = [root.getObjectByName('bootL'), root.getObjectByName('bootR')]
  function pose(lean, air, time, impact) {
    air = T.MathUtils.clamp(air, 0, 1)
    impact = T.MathUtils.clamp(impact, 0, 1)
    // Decomposing the ragdoll matrices can introduce minute scale drift.
    // Reset the exact contact frame so repeated falls start identically.
    parts.ski.position.set(0, 0, 0)
    parts.ski.quaternion.identity()
    parts.ski.scale.setScalar(1)
    delta.setFromEuler(rotation.set(-air * 0.107 - impact * 0.125, 0, -lean * 0.38, 'ZXY'))
    for (const { body, offset, q } of flexible) {
      body.scale.setScalar(1)
      body.position.copy(offset).applyQuaternion(delta).add(pivot)
      body.quaternion.multiplyQuaternions(delta, q)
    }
    for (const boot of boots) {
      boot.quaternion.copy(boot.parent.quaternion).invert()
      boot.position.copy(boot.parent.position).negate().applyQuaternion(boot.quaternion)
    }
    swivel.setFromEuler(
      rotation.set(
        air * 0.085 + 0.018 * Math.sin(time * 3) - impact * 0.14,
        -lean * 0.28,
        lean * 0.13,
        'XYZ',
      ),
    )
    head.quaternion.multiply(swivel)
  }
  return { root, pose, parts, joints }
}

export function createJumper(sky, terrain) {
  const root = new T.Group()
  const parts = {},
    joints = {}
  const color = sky.bounceTint.value.set('#f32418')
  const deck = new T.Color()
  const optics = {
    wear: { value: 0 },
    frostLoad: { value: 0 },
    trees: { value: Array.from({ length: 6 }, () => new T.Vector3(0, 0, 0.1)) },
    night: sky.night,
    weather: sky.weather,
    daylight: sky.daylight,
  }
  const initialTrees = terrain.obstacles.filter((o) => o[2] === 'pine')
  const surface = finish(color, deck, optics)
  function polish(r, frames, post) {
    let load = 0
    for (let k = 0; k < 240; k += 5) {
      const f = frames[r.tick - 1 - k]
      if (f && !f.air)
        load += Math.exp(-k / 110) * ((f.sink || 0) * 0.44 + 0.018 * Math.abs(f.lean) + 0.044 * f.shock)
    }
    optics.frostLoad.value = Math.min(
      0.92,
      0.76 * load + 0.16 * sky.weather.value.z + (r.status === 'crash' ? 0.7 * Math.min(1, post) : 0),
    )
    // Reproject the six closest pine crowns into a local reflection probe.
    const d = (o) => (o[0] - r.x) ** 2 + (o[1] - r.s) ** 2
    const nearby=terrain.endless?terrain.trees:initialTrees
    nearby.sort((a, b) => d(a) - d(b))
    nearby.slice(0, 6).forEach((o, i) => {
      const dist = Math.max(0.01, Math.sqrt(d(o)))
      optics.trees.value[i].set(
        (o[0] - r.x) / dist,
        (r.s - o[1]) / dist,
        Math.min(0.72, 0.058 + (o[4] * 0.31) / dist),
      )
    })
  }
  const rigs = []
  const band = accessory.clone(),
    emitter = new T.Object3D()
  band.add(emitter)
  emitter.position.set(0, 0.071 * 0.08, -0.304 * 0.08)
  band.visible = false
  band.traverse((node) => {
    if (node.isMesh) node.receiveShadow = true
  })
  let current
  const last = [0, 0, 0, 0]
  function pose(lean = 0, air = 0, time = 0, impact = 0) {
    last[0] = lean
    last[1] = air
    last[2] = time
    last[3] = impact
    current.pose(lean, air, time, impact)
  }
  function setType(type) {
    optics.wear.value = type === 'modern' ? 0 : type === 'vintage' ? 1 : 0.47
    deck.set(type === 'nineties' ? '#a71023' : type === 'gold' ? '#1246cb' : '#ffbf0e')
    const index = Math.max(0, types.indexOf(type === 'nineties' || type === 'gold' ? 'retro' : type))
    if (current && rigs[index] === current) return
    if (current) root.remove(current.root)
    current = rigs[index] ??= rig(templates[index], surface)
    root.add(current.root)
    current.parts.head.add(band)
    const fit = [1, 1, 0.99, 0.98, 0.885][index]
    band.scale.setScalar(fit / 0.08)
    band.position.set(0, index === 3 ? 0.031 : 0, index === 3 ? 0.008 : 0)
    band.rotation.x = [0, 0, 0.046, -0.04, 0.179][index]
    Object.assign(parts, current.parts)
    Object.assign(joints, current.joints)
    current.pose(...last)
  }
  function setColor(hex) {
    color.set(hex)
  }
  setType('modern')
  return {
    root,
    pose,
    polish,
    setColor,
    setType,
    parts,
    joints,
    band,
    emitter,
  }
}
