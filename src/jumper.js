import { createGear } from './skistua/equipment.js'
import { palette } from './wardrobe.js'
import { makeRig } from './rig.js'
import finishShader from './finish.glsl?raw'
import noise from './noise.glsl?raw'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

// Geometry, PBR materials, UV artwork and articulation groups come from
// the five Blender masters in model/. Load once, then share the immutable mesh buffers.
const loader = new GLTFLoader()
const lamp = loader.loadAsync('/lykt.glb')
const types = ['modern', 'vintage', 'alpine', 'classic', 'retro']
const [{ scene: accessory }, ...models] = await Promise.all([
  lamp,
  ...types.map((type) => loader.loadAsync('/' + (type === 'modern' ? 'hopper' : type) + '.glb')),
])
const templates = models.map(({ scene }) => scene.clone())

export function workshopModels() {
  return [0, 3, 2, 1].map((i) => {
    const model = models[i].scene.clone()
    model.traverse((mesh) => {
      if (mesh.isMesh) mesh.material = mesh.material.clone()
    })
    return model
  })
}

// Bake accessories into the same draw as their rigid parent. The workbench
// uses nested transforms and some procedural shapes have no index buffer.
function flatten(part) {
  const children = []
  part.updateMatrixWorld(true)
  const inverse = part.matrixWorld.clone().invert()
  part.traverseVisible((child) => {
    if (!child.isMesh) return
    const mesh = new T.Mesh(child.geometry.clone(), child.material)
    mesh.geometry.applyMatrix4(new T.Matrix4().multiplyMatrices(inverse, child.matrixWorld))
    if (!mesh.geometry.index)
      mesh.geometry.setIndex(Array.from({ length: mesh.geometry.attributes.position.count }, (_, i) => i))
    children.push(mesh)
  })
  part.clear()
  part.add(...children)
}

// Batch each rigid part once. Constant PBR factors travel with the vertices,
// so an elbow or binding needs one draw while retaining its material zones.
function batch(template, outfit) {
  for (const part of template.children) {
    if (outfit) flatten(part)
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
      const dye = m.name === 'Rubber' && !(outfit && part.name === 'head') ? 1 : m.name === 'Twin' ? -1 : 0
      const tint = dye ? new T.Color(1, 1, 1) : m.color
      const glove =
        outfit?.body === 1 && part.name.startsWith('forearm') && dye
          ? new T.Color(palette[outfit.colors.gloves])
          : null
      for (let i = 0; i < count; i++) {
        color.setXYZ(i, tint.r * (ao?.getX(i) ?? 1), tint.g * (ao?.getY(i) ?? 1), tint.b * (ao?.getZ(i) ?? 1))
        // Classic mittens are moulded into the forearm below the cuff.
        if (glove && g.attributes.position.getY(i) < 0.684) {
          color.setXYZ(i, glove.r, glove.g, glove.b)
          pbr.setXYZ(i, m.roughness, m.metalness, 0)
        } else pbr.setXYZ(i, m.roughness, m.metalness, dye)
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
  return template
}
for (const template of templates) batch(template)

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
      'uniform vec3 rubber,deck,daylight,weather; uniform float wear,frostLoad,night,pattern; uniform vec3 trees[6]; varying vec3 vPbr,mould;\n' +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
        diffuseColor.rgb *= vPbr.z<0.?deck:mix(vec3(1.), rubber, vPbr.z);
        if(vPbr.z>0.5){
          float line=mould.y-mould.x*.34;
          if(pattern>1.5){
            if(line<.87)diffuseColor.rgb=vec3(.007,.018,.055);
            else if(line<.92)diffuseColor.rgb=vec3(.96,.91,.82);
          } else if(pattern>.5&&line>.28&&mod(line,.245)<.051)diffuseColor.rgb=vec3(.98,.93,.82);
        }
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
  const result = makeRig(template)
  const { root } = result
  root.traverse((mesh) => {
    if (!mesh.isMesh) return
    if (mesh.material.name === 'Finish') mesh.material = surface
    if (mesh.material.name === 'Aurora') lens(mesh.material)
    if (mesh.material.map) mesh.material.map.anisotropy = 8
    mesh.receiveShadow = true
    mesh.castShadow = mesh.material === surface
  })
  return result
}

export function createJumper(sky, terrain) {
  const root = new T.Group()
  const parts = {},
    joints = {}
  const color = sky.bounceTint.value.set('#f32418')
  const deck = new T.Color()
  const optics = {
    pattern: { value: 0 },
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
    const nearby = terrain.endless ? terrain.trees : initialTrees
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
  const band = new T.Group(),
    nightKit = accessory.clone(),
    emitter = new T.Object3D()
  band.add(nightKit, emitter)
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
  let gear, custom, signature
  function setType(type, outfit) {
    optics.pattern.value = outfit?.suit || 0
    nightKit.visible = !outfit?.lamp
    optics.wear.value = type === 'modern' ? 0 : type === 'vintage' ? 1 : 0.47
    deck.set(type === 'nineties' ? '#a71023' : type === 'gold' ? '#1246cb' : '#ffbf0e')
    const index = Math.max(0, types.indexOf(type === 'nineties' || type === 'gold' ? 'retro' : type))
    const key = outfit && JSON.stringify(outfit)
    if (key && key !== signature) {
      gear ??= createGear(workshopModels(), new T.Group(), palette)
      // Each snapshot owns all of its geometry. Materials, textures and
      // the light rig are reused for every subsequent configuration.
      band.removeFromParent()
      custom?.root.traverse((mesh) => mesh.geometry?.dispose())
      custom = rig(batch(gear.template(outfit), outfit), surface)
      signature = key
    }
    const next = outfit ? custom : (rigs[index] ??= rig(templates[index], surface))
    if (current === next) return
    if (current) root.remove(current.root)
    current = next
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
