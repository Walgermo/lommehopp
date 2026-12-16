import { column, extraColumns } from './strip.js'
import * as meadow from './physics.js'
import * as T from 'three'
import disks from './disks.glsl?raw'
import skyLight from './skylight.glsl?raw'
import atmosphere from './atmosphere.glsl?raw'
import fjord from './fjord.glsl?raw'
import summit from './summit.glsl?raw'
import surface from './snow.glsl?raw'
import impactShader from './impact.glsl?raw'
import { impactBed } from './impact.js'
import finishSnow from './ice.glsl?raw'
import noise from './noise.glsl?raw'
import { height, ice, powder, center, width, clamp, gate, LENGTH } from './physics.js'

export function rng(seed = 77) {
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
}
const { sin, cos, floor, abs, max, min, exp } = Math
function grid(nx, ny, fn) {
  const pos = [],
    idx = [],
    rgb = []
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const k = pos.length / 3
      const [x, y, z, ...data] = fn(i / nx, j / ny)
      pos.push(x, y, z)
      if (data.length) rgb.push(...data)
      if (i * j) idx.push(k - 1 - nx - 1, k - nx - 1, k, k - 1 - nx - 1, k, k - 1)
    }
  const geom = new T.BufferGeometry()
  geom.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  if (rgb.length) geom.setAttribute('color', new T.Float32BufferAttribute(rgb, 3))
  geom.setIndex(idx)
  geom.computeVertexNormals()
  return geom
}

export function horizon(scene, mobile, skyUniforms, alpine = false) {
  const dome = new T.Group()
  scene.add(dome)
  const seconds = { value: 0 }
  dome.userData.seconds = seconds
  const vertexShader = `varying vec3 p;varying vec3 nv;
 void main(){p=position;nv=normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`
  const sky = new T.Mesh(
    new T.SphereGeometry(5350, 48, 24),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      vertexShader,
      uniforms: { ...skyUniforms, seconds },
      fragmentShader: noise + atmosphere + disks + skyLight,
    }),
  )
  sky.renderOrder = -3
  dome.add(sky)
  // Successive ridgelines with independent glacial folds, talus and snow cover.
  const rnd = rng(141),
    values = Float32Array.from({ length: 65536 }, rnd)
  function n(x, y) {
    const i = floor(x),
      j = floor(y),
      k = (j << 8) + i
    let a = x - i,
      b = y - j
    a *= a * (3 - 2 * a)
    b *= b * (3 - 2 * b)
    return (
      (values[k & 65535] * (1 - a) + values[(k + 1) & 65535] * a) * (1 - b) +
      (values[(k + 256) & 65535] * (1 - a) + values[(k + 257) & 65535] * a) * b
    )
  }
  // Glacial horns and arêtes above a crooked inlet. Vary both faces of
  // each horn so the skyline never resolves into repeated symmetric cones.
  const horns = [
    [-1.17,.10,.95,.8], [-.89,.12,1.6,.54], [-.72,.072,1.8,1.1],
    [-.54,.123,1.1,1.58], [-.46,.073,1.24,.88], [-.33,.001,.71,1.34],
    [-.17,-.026,.74,.69], [-.02,.042,1.2,.68], [.089,.124,1.18,1.65],
    [.151,.087,.89,1.41], [.253,.059,.85,.5], [.46,.105,1.5,.91],
    [.55,.165,.75,1.34], [.63,.081,.68,1.74], [.93,.072,1.1,1.14],
  ]
  const peaks = [
    [-1.06, 0.12],
    [-0.82, 0.075],
    [-0.57, 0.093],
    [-0.42, 0.09],
    [-0.23, -0.03],
    [0.075, 0.124],
    [0.24, 0.105],
    [0.54, 0.164],
    [0.93, 0.09],
  ]
  // The dome is camera-centred. Mirror the eye through the water plane
  // once and store the highest reflected slope of each ridge per azimuth.
  const samples = mobile ? 410 : 770
  const sea = -394
  const skyline = alpine && new Uint8Array((samples + 1) * 4)
  for (let layer = 0; layer < 3; layer++) {
    const geo = grid(samples, mobile ? 27 : 51, (i, j) => {
      const a = (i - 0.5) * 3.6,
        u = a + 0.08 * sin(a * 11 + 2 * layer) * j
      let profile = -0.05
      for (const [ang, high] of peaks) profile = max(profile, high - abs(ang - u + layer * 0.115) * 0.82)
      if (layer === 1) profile = 0.14 * min(1, abs(a + 0.18) * 1.55) - 0.135 + 0.035 * cos(13 * u)
      if (layer === 2) profile = 0.24 * min(1, abs(a + 0.15) * 1.1) - 0.225 + 0.034 * sin(u * 8)
      if (alpine) {
        // Stagger the spurs so the water is visible between overlapping capes.
        if (layer === 0) {
          profile = -0.107
          for (const [angle, top, left, right] of horns) {
            const delta = u - angle
            profile = max(profile, top - abs(delta) * (delta < 0 ? left : right))
          }
        }
        if (layer === 1) {
          profile += 0.066 * sin(6 * u + 0.66) - 0.046
          // A low western headland closes part of the sight line at sea level.
          profile += .091 * exp(-((u + .269) ** 2) * 98) - .045 * exp(-((u + .09) ** 2) * 166)
        }
        if (layer === 2) profile += 0.083 * sin(8 * u - 0.6) - 0.117
      }
      let rough = 0,
        xx = u * 11 + layer * 67,
        zz = j * 3.6
      for (let k = 0; k < 6; k++) {
        rough += (0.42 - abs(n(xx, zz) - 0.5) * 1.55) * 0.058 * 0.52 ** k
        const q = xx
        xx = xx * 1.93 + zz * 0.63
        zz = zz * 1.93 - q * 0.63
      }
      const dist = [3440, 1940, 1020][layer]
      const cape = alpine && layer === 1 ? .16 * j * sin(10 * a - 1.58) : 0
      const radius = dist * (1 - j * 0.55 + 0.035 * sin(13 * u + layer) + cape)
      const y = dist * (profile + rough - j * 0.4 - (alpine ? 0.37 * j ** 4 : 0))
      if (alpine && y > sea) {
        const index = Math.round(i * samples) * 4 + layer
        skyline[index] = max(skyline[index], min(255, Math.round(160 * (y - 2 * sea) / radius)))
      }
      return [sin(a) * radius, y, -cos(a) * radius]
    })
    const mat = new T.ShaderMaterial({
      side: T.DoubleSide,
      vertexShader,
      uniforms: { ...skyUniforms, layer: { value: layer }, seconds },
      fragmentShader: (alpine ? '#define FJORD\n' : '') + noise + atmosphere + summit,
    })
    dome.add(new T.Mesh(geo, mat))
  }
  if (alpine) {
    const mirrored = new T.DataTexture(skyline, samples + 1, 1)
    mirrored.magFilter = mirrored.minFilter = T.LinearFilter
    mirrored.needsUpdate = true
    const water = grid(1, 1, (i, j) => [(i - 0.5) * 8300, sea, -60 - j * 3900])
    dome.add(new T.Mesh(water, new T.ShaderMaterial({
      vertexShader, fragmentShader: noise + atmosphere + fjord,
      uniforms: { ...skyUniforms, seconds, mirrored: { value: mirrored } },
    })))
  }
  return dome
}

export function piste(scene, mobile, terrain = meadow, skyUniforms) {
  const { height, ice, powder, center, width, jump } = terrain
  const bed = impactBed(terrain)
  const bedMap = new T.DataTexture(bed.pixels, bed.N, bed.N, T.RGFormat)
  bedMap.magFilter = bedMap.minFilter = T.LinearFilter
  bedMap.needsUpdate = true
  const bedOrigin = new T.Vector3()
  function syncBed() {
    bedOrigin.set(bed.x0, bed.z0, bed.active ? 1 / (bed.N * bed.cell) : 0)
    if (bed.flush()) bedMap.needsUpdate = true
  }
  const mat = new T.MeshLambertMaterial({ vertexColors: true })
  const contactPoint = { value: new T.Vector4() }
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.contactPoint = contactPoint
    sh.uniforms.bedOrigin = { value: bedOrigin }
    sh.uniforms.bedMap = { value: bedMap }
    // Add a small microfacet return to the same shadowed incident light
    // as the diffuse snow. The wet, compressed surface has a narrower lobe.
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <lights_lambert_pars_fragment>',
      T.ShaderChunk.lights_lambert_pars_fragment.replace(
        'vec3 irradiance = dotNL * directLight.color;',
        `
        vec3 irradiance=dotNL*directLight.color;
        float smoothIce=1.-smoothstep(.54,.94,material.diffuseColor.r);
        vec3 halfway=normalize(directLight.direction+geometryViewDir);
        float nh=saturate(dot(geometryNormal,halfway));
        float power=mix(14.,94.,smoothIce);
        float fresnel=.018+.982*pow(1.-saturate(dot(geometryViewDir,halfway)),5.);
        irradiance+=irradiance*fresnel*(power+2.)*.072*pow(nh,power);
      `,
      ),
    )
    sh.uniforms.quality = skyUniforms.quality
    sh.uniforms.bounceTint = skyUniforms.bounceTint
    sh.uniforms.isWild = { value: jump ? 0 : 1 }
    sh.uniforms.night = skyUniforms.night
    sh.uniforms.daylight = skyUniforms.daylight
    sh.vertexShader =
      impactShader +
      'varying vec3 wp;\n' +
      sh.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n if(bedOrigin.z>0.)transformed.y+=bedRise(position.xz); wp=transformed;',
      )
    sh.fragmentShader =
      noise +
      impactShader +
      '\nuniform float night,quality,isWild; uniform vec3 daylight,bounceTint; uniform vec4 contactPoint; varying vec3 wp;\n' +
      sh.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
     ${surface}
     if(${!terrain.free} && abs(p.y+420.)<.52&&abs(p.x-(${gate.toFixed(4)}))<10.15)albedo=mix(vec3(.05,.09,.135),vec3(1.),mod(floor(p.x*2.)+floor(p.y*2.),2.));
     ${
       jump
         ? `
        float s=-p.y;
        float x=abs(p.x);
        if(s<26.4 && x<2.2){
          float pressed=1.-smoothstep(.5,.91,x+.15*(wind-.5));
          float cut=1.-smoothstep(.009,.051,abs(x-.163));
          albedo*=1.-(.052+.16*cut+.04*faces)*pressed;
          float scrape=abs(fract(.37*s+.12*p.x+.04*wind)-.5);
          albedo*=1.-.06*smoothstep(.63,.96,x)*(1.-smoothstep(.01,.045,scrape));
        }
        if(x<4.3&&s>26.4&&s<79.){
          float mark=1.-smoothstep(.02,.093,abs(s-63.9+.086*(wind-.5)));
          albedo=mix(albedo,vec3(.81,.035,.014),mark*.85);
        }
        // Offset boot impressions from the person who built the jump.
        if(p.x>4.8&&p.x<10.&&s<88.){
          float n=floor((s+1.)/5.7);
          vec2 boot=vec2(p.x-7.-.71*sin(2.84*n),mod(s+1.,5.7)-2.85);
          boot.x+=.14*boot.y*cos(n*2.6);
          float deep=length(boot*vec2(1.57,.58))+.12*(wind-.5);
          float tread=step(.47,fract(boot.y*3.7+abs(boot.x)*1.7));
          albedo*=1.-(.12+.12*tread)*(1.-smoothstep(.75,1.,deep));
        }
      `
         : ''
     }
     if(${!!terrain.endless}){
       vec3 outcrop=normalize(cross(dFdx(wp),dFdy(wp)));
       float faceRock=1.-smoothstep(.50,.69,abs(outcrop.y)+.13*(wind-.5));
       vec2 folds=vec2(.6*p.x+.23*p.y,wp.y*2.4+.42*p.x+.36*p.y);
       float joint=fb3(folds+vec2(wind*1.4,drift));
       vec3 gneiss=mix(vec3(.043,.058,.077),vec3(.31,.293,.275),joint*joint+.17*drift);
       albedo=mix(albedo,gneiss,faceRock);
       gradient+=faceRock*lumps.yz*.22;
     }
     diffuseColor.rgb=albedo*dust;
    `,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `
          vec3 g=mat3(viewMatrix)*vec3(gradient.x,0.,gradient.y);
          normal=normalize(normal-g+normal*dot(g,normal));
        `,
        )
        .replace('#include <opaque_fragment>', finishSnow + '\n#include <opaque_fragment>')
  }
  const parts = [],
    nx = extraColumns + (mobile ? (jump ? 80 : 90) : 138),
    ny = jump ? 140 : mobile ? 75 : 105
  function tile(line, origin = 0) {
    const geo = grid(nx, ny, (i, j) => {
      const s = (line + j) * 42
      const sampleX = origin + column(Math.round(i * nx), nx, jump)
      const y = height(sampleX, s)
      return [
        sampleX,
        y,
        -s,
        ice(sampleX, s),
        powder(sampleX, s),
        clamp((abs(sampleX - center(s)) - width(s) - 1) * 0.12) * 0.5,
      ]
    })
    const mesh = new T.Mesh(geo, mat)
    mesh.receiveShadow = true
    scene.add(mesh)
    geo.userData.origin = origin
    parts[line + 1] = mesh
  }
  let origin = 0
  function stream(x, s) {
    if (!terrain.endless) return
    terrain.focus(x, s)
    const section = Math.floor(s / 42)
    const shifted = abs(x - origin) > 21
    if (shifted) origin = Math.round(x / 16) * 16
    for (const index of Object.keys(parts)) {
      const line = Number(index) - 1
      if (!shifted && line >= section - 2 && line <= section + 5) continue
      const mesh = parts[index]
      scene.remove(mesh)
      mesh.geometry.userData.retired = true
      mesh.geometry.dispose()
      delete parts[index]
    }
    for (let line = max(-1, section - 2); line <= section + 5; line++)
      if (!parts[line + 1]) tile(line, origin)
  }
  if (terrain.endless) stream(0, 0)
  else {
    for (let line = -1; line <= (terrain.free ? terrain.LENGTH / 42 + 1 : 11); line++) tile(line)
  }
  return { parts, nx, ny, contactPoint, bed, syncBed, stream }
}
