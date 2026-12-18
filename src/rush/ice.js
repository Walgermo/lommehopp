import * as T from 'three/webgpu'
import { frozenLight } from './snow-light.js'
import { inletBuoys } from './inlets.js'
import noise from '../noise.glsl?raw'

// Adapted from glsl-studies terrain 29 (bubble rafts and thermal shear)
// and 30 (subsurface fractures and pressure ice). MIT, see public/NOTICE.txt.
const varying = 'varying vec3 shelf; varying float toRim;\n'
const frost = `
  vec2 q = shelf.xz;
  float px=max(length(dFdx(q)),length(dFdy(q)));
  float nearIce=1.-smoothstep(.04,.17,px);
  float d=max(0.,toRim);
  float drift=fb3((R*q)*vec2(.23,.74));
  float glass=valueNoise(q*3.4);
  float rind=exp(-d*2.2)*(.47+.53*glass);
  float shear=.39*(drift-.5)+.053*(glass-.5);
  float cut=0.;
  for(int j=0;j<2;j++){
    vec2 a=j==0 ? R*q : transpose(R)*q;
    float slope=abs(fract(.22*a.y)-.5);
    float line=a.x+.27*a.y+1.61*slope+shear+1.13*valueNoise(a*.18);
    float period=j==0?7.21:3.86;
    float gap=abs(fract(line/period)-.5)*period;
    float width=.012+min(.06,px*.49);
    float crack=.93*exp(-gap/width)+.26*exp(-gap/.091);
    float echo=.34*exp(-abs(gap-.094*glass-.03)/width);
    cut+=(crack+echo)*smoothstep(.16,.61,drift+.25*glass-.21*float(j));
  }
  float bubbles=0.;
  if(nearIce>0.){
    vec2 cell=(R*q+.021*glass)*10.;
    vec2 id=floor(cell);
    vec2 jitter=vec2(hash12(id),hash12(id+7.));
    float r=length((fract(cell)-.24-.52*jitter)*vec2(.95,1.17));
    float radius=.04+.19*hash12(id-13.);
    float aa=max(.014,px*6.);
    float raft=smoothstep(.51,.69,glass*.4+.6*drift+.18*cut);
    bubbles=raft*nearIce*min(1.,radius/aa)*(1.-smoothstep(radius-aa,radius+aa,r));
  }
  float airborne=mix(.5,valueNoise((R*q)*vec2(4.,24.)+shear),nearIce);
  float rime=smoothstep(.54,.78,.68*drift+.18*glass+.14*airborne+.14*rind);
  vec3 layer=mix(vec3(.023,.13,.20),vec3(.15,.42,.55),drift);
  layer+=vec3(.14,.21,.21)*airborne*.22;
  layer=mix(layer,vec3(.46,.81,.88),clamp(.81*cut+.74*rind+.56*bubbles,0.,1.));
  diffuseColor.rgb=mix(layer,vec3(.71,.84,.91),rime*.89);
  if(toRim<0.){
    float chips=valueNoise(q*19.+shelf.y*6.);
    float wet=smoothstep(-.06,.14,shelf.y+.046*chips);
    float milk=smoothstep(.32,.89,.69*glass+.31*chips)+.41*cut;
    diffuseColor.rgb=mix(vec3(.038,.33,.41),vec3(.53,.95,1.),milk)*(.35+.65*wet);
  }
`

// Reflect the existing fjord atlas without sampling the active water mirror pass.
const sheen = `
  vec3 eye=normalize(cameraPosition-shelf);
  vec3 sheetNormal=normalize(vec3(.018*(glass-.5),1.,.035*(drift-.5)));
  vec3 ray=reflect(-eye,sheetNormal);
  vec3 sky=mix(vec3(.70,.82,1.),vec3(.13,.33,.59),smoothstep(0.,.81,ray.y));
  float u=atan(ray.x,-ray.z)/3.6+.5;
  if(hasPeaks && u>.0 && u<1.){
    vec2 coast=textureLod(peaks,vec2(u,.5/float(textureSize(peaks,0).y)),0.).rg;
    float range=max(50.,dot(coast,vec2(256.,1.))*(255./16.));
    float elevation=atan(max(.0,ray.y)+394./range,length(ray.xz));
    vec4 atlas=textureLod(peaks,vec2(u,elevation),3.);
    vec3 mountain=mix(vec3(.045,.12,.22),vec3(.63,.79,.95),atlas.b);
    sky=mix(sky,mountain,atlas.a*smoothstep(0.,.12,min(u,1.-u)));
  }
  float film=(1.-rime*.9)*(1.-.5*rind)*step(0.,toRim);
  float grazing=pow(1.-clamp(abs(eye.y),0.,1.),3.);
  outgoingLight=mix(outgoingLight,sky,film*(.16+.57*grazing));
  #if NUM_DIR_LIGHTS > 0
    float roughness=mix(.23,.55,min(1.,rime+.55*cut+.35*rind));
    float sun=frozenGlint(mat3(viewMatrix)*sheetNormal,geometryViewDir,directLight.direction,roughness);
    outgoingLight+=directLight.color*film*sun;
  #endif
  outgoingLight+=vec3(.025,.18,.2)*rind;
`

// Four soft race markers on the water side of the shortest crossings.
// One instanced draw, including the white reflector bands.
function markers(course) {
  const sites = inletBuoys(course)
  const profile = [
    [0, -0.5],
    [0.68, -0.12],
    [0.68, 0.52],
    [0.56, 0.84],
    [0.56, 0.84],
    [0.48, 1.18],
    [0.48, 1.18],
    [0.4, 1.52],
    [0, 1.6],
  ]
  const geo = new T.LatheGeometry(
    profile.map(([x, y]) => new T.Vector2(x, y)),
    12,
  )
  const colors = []
  const red = new T.Color(0xff3810)
  for (let i = 0; i < geo.attributes.position.count; i++) {
    const row = i % profile.length
    if (row === 4 || row === 5) colors.push(1, 1, 1)
    else colors.push(red.r, red.g, red.b)
  }
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  const mesh = new T.InstancedMesh(geo, new T.MeshLambertMaterial({ vertexColors: true }), sites.length)
  sites.forEach(({ x, s }, i) => mesh.setMatrixAt(i, new T.Matrix4().makeTranslation(x, 0, -s)))
  return mesh
}

export function createIce(scene, course) {
  // Per-column depth interpolates linearly over both triangles, including
  // the sharp inlets. This is the same 50 cm polyline as the physics.
  const positions = [],
    depth = [],
    faces = []
  const y = course.iceY
  for (let i = 0; i <= 400; i++) {
    const x = -100 + i * 0.5
    const end = course.iceEdge(x)
    // Duplicate the edge to keep the normals of the flat sheet and its broken face separate.
    positions.push(x, y, -course.length, x, y, -end, x, y, -end, x, -0.37, -end)
    depth.push(end - course.length, 0, -1, -1)
    if (i) for (const k of [i * 4, i * 4 + 2]) faces.push(k - 4, k, k - 3, k, k + 1, k - 3)
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geo.setAttribute('rim', new T.Float32BufferAttribute(depth, 1))
  geo.setIndex(faces)
  geo.computeVertexNormals()
  let peaks
  scene.traverse((o) => {
    peaks ??= o.material?.uniforms?.mirrored?.value
  })
  const material = new T.MeshLambertMaterial({ side: T.DoubleSide })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.peaks = { value: peaks ?? null }
    shader.uniforms.hasPeaks = { value: !!peaks }
    shader.vertexShader =
      varying +
      'attribute float rim;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nshelf=position;toRim=rim;',
      )
    shader.fragmentShader =
      noise +
      varying +
      'uniform sampler2D peaks;uniform bool hasPeaks;\n' +
      shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + frozenLight)
        .replace('#include <color_fragment>', frost)
        .replace('#include <opaque_fragment>', sheen + '\n#include <opaque_fragment>')
  }
  const shelf = new T.Mesh(geo, material)
  shelf.receiveShadow = true
  const buoys = markers(course)
  scene.add(shelf, buoys)
  return {
    dispose() {
      scene.remove(shelf, buoys)
      buoys.geometry.dispose()
      buoys.material.dispose()
      buoys.dispose()
      geo.dispose()
      material.dispose()
    },
  }
}
