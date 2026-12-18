import * as T from 'three/webgpu'
import { drift, spectrum, strength } from './waves.js'
import waterSurface from './water.glsl?raw'
import noise from '../noise.glsl?raw'

// World units are metres. Keep the swells in phase with the floating riders.
// Contact waves, foam and spray are functions of race time so a replay can seek.
const maxRiders = 12
const drops = 600
const common = `
  uniform float seconds;
  uniform int count;
  uniform float surge[${maxRiders}];
  uniform vec4 impacts[${maxRiders}]; // x, z, time since entry, strength
`

const vertexShader =
  common +
  `
  varying vec3 wp;
  varying vec2 waveSlope;
  uniform vec4 bands[${spectrum.length}];
  void main(){
    wp=position;
    waveSlope=vec2(0.);
    float fade=1.-smoothstep(42.,125.,distance(wp,cameraPosition));
    if(fade>0.){
      for(int i=0;i<${spectrum.length};i++){
        vec4 b=bands[i];
        float phase=dot(wp.xz,b.xy)-b.z*seconds;
        float h=sin(phase);
        float steep=b.z*b.z*b.w/9.81;
        wp.y+=fade*b.w*(h+steep*(h*h-.5));
        waveSlope+=fade*b.w*b.xy*cos(phase)*(1.+2.*steep*h);
      }
      for(int i=0;i<count;i++){
        vec4 hit=impacts[i];
        float d=length(wp.xz-hit.xy);
        if(d>14.)continue;
        float t=hit.z;
        float f=(d-1.45*t)/(.62+.24*t);
        wp.y+=fade*hit.w*.14*min(1.,t*8.)*exp(-f*f-.65*t)*sin(4.5*d-6.65*t);
      }
    }
    gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
  }`

const fragmentShader =
  common +
  noise +
  `
  varying vec3 wp;
  uniform vec3 daylight;
  uniform int skimCount;
  uniform float washout[${maxRiders}];
  uniform vec4 skims[${maxRiders}]; // x, z, lateral slope, wake length
  uniform float travel[${maxRiders}];
  uniform sampler2D mirrored;
  uniform float lip;
  uniform bool hasMirror;

  // The mountain backdrop already supplies a baked normal/snow atlas.
  // Reuse it rather than rendering a second copy of the scene for reflections.
  vec3 reflectFjord(vec3 ray, float blur) {
    if(dot(ray.xz,ray.xz)<1.e-8) return vec3(.12,.31,.58);
    float a=atan(ray.x,-ray.z)/3.6+.5;
    vec3 sky=mix(vec3(.58,.73,.91),vec3(.12,.31,.58),smoothstep(.0,.85,ray.y));
    if(!hasMirror || a<.0 || a>1.) return sky;
    vec2 size=vec2(textureSize(mirrored,0));
    // The atlas was baked for a viewpoint 394 metres above the fjord.
    vec2 coast=textureLod(mirrored,vec2(a,.5/size.y),0.).rg;
    float range=max(50.,dot(coast,vec2(256.,1.))*(255./16.));
    // Depth discontinuities at headlands must not stretch vertical seams
    // through the reflection. Smooth only the parallax correction.
    vec2 coastUV=vec2(a,.5/size.y);
    float du=1.5/size.x;
    vec2 pair=textureLod(mirrored,coastUV-vec2(du,0.),0.).rg
             +textureLod(mirrored,coastUV+vec2(du,0.),0.).rg;
    range=mix(range,dot(pair,vec2(256.,1.))*(255./32.),.62);
    float elevation=atan(max(.0,ray.y)+clamp(394.-cameraPosition.y,0.,394.)/range,length(ray.xz));
    vec2 uv=vec2(a*(size.x-1.)+.5,1.75+elevation*(size.y-1.))/size;
    vec4 hit=textureLod(mirrored,uv,log2(1.+size.y*blur));
    vec3 land=hit.rgb/max(.001,hit.a);
    vec2 n=land.rg*2.-1.;
    float light=daylight.y*sqrt(max(0.,1.-dot(n,n)))+dot(n,daylight.xz);
    vec3 rock=mix(vec3(.043,.104,.18),vec3(.28,.38,.48),smoothstep(-.15,.7,light));
    vec3 snow=mix(vec3(.23,.39,.61),vec3(.96,.93,.87),smoothstep(.0,.48,light));
    return mix(sky,mix(rock,snow,land.b),hit.a*smoothstep(0.,.12,min(a,1.-a)));
  }

  ` +
  waterSurface

// One pool of ballistic beads, collapsing spray and entrained air. Each set
// follows its own clock, including in the case of a photo finish.
const sprayVertex =
  common +
  `
  uniform float pixels;
  attribute float slot;
  attribute float delay;
  varying float opacity;
  varying float bubble;
  varying vec2 streak;
  void main(){
    vec4 hit=impacts[int(slot)];
    float age=hit.z-delay;
    // Deflect the incoming sheet upwards where two rims meet. Use
    // launch-time energy so droplets already in flight never teleport.
    float lift=surge[int(slot)]*smoothstep(.04,.21,delay);
    hit.w*=1.+lift;
    bubble=step(position.y,0.);
    float vy=position.y*sqrt(hit.w);
    // Fast droplets lose lateral velocity to drag. Bubbles cluster in
    // the entry cavity then widen as the entrained air rises.
    float speed=exp(-max(0.,age)*.73);
    vec2 offset=position.xz*(.17+hit.w*(1.-speed)/.73);
    float y=age*(vy-4.905*age);
    if(bubble>.5){
      offset*=.26+.43*age;
      offset.y-=1.75*(1.-exp(-max(0.,age)*7.));
      y=age*(vy+age*2.4);
    }
    vec3 center=vec3(hit.x+offset.x,y,hit.y+offset.y);
    vec4 mv=viewMatrix*vec4(center,1.);
    float alive=step(0.,age)*step(.0,y*(1.-2.*bubble));
    gl_Position=projectionMatrix*mv;
    // Project velocity onto the image plane over a short shutter interval.
    // Elongation follows the camera even at the apex or during an orbit.
    vec3 v=mat3(viewMatrix)*vec3(position.x*hit.w*speed,vy-9.81*age,position.z*hit.w*speed);
    float size=.006+.033*pow(fract(delay*85.),2.);
    float depth=max(.18,-mv.z);
    streak=(v.xy+mv.xy*v.z/depth)*vec2(1.,-1.)*(1.-bubble)/120.;
    float span=min(length(streak),.094);
    streak=streak/max(.00001,length(streak))*(span/(size+span));
    gl_PointSize=clamp((size+span)*pixels/depth,1.,48.);
    opacity=alive*(1.-smoothstep(1.1,2.1,age));
  }`

const sprayFragment = `
  varying float opacity;
  varying float bubble;
  varying vec2 streak;
  void main(){
    vec2 q=gl_PointCoord*2.-1.;
    float extent=length(streak);
    q-=streak*clamp(dot(q,streak)/max(.00001,extent*extent),-1.,1.);
    q/=max(.06,1.-extent);
    float d=dot(q,q);
    if(d>1.||opacity<.01) discard;
    float rim=smoothstep(.15,.75,d);
    float highlight=1.-smoothstep(.0,.13,dot(q+.4,q+.4));
    vec3 color=mix(vec3(.31,.72,.89),vec3(.92,.98,1.),.6+rim*.4);
    gl_FragColor=vec4(color+highlight,(.94-.34*extent)*opacity*(1.-smoothstep(.46,1.,d))*
                     mix(1.,.23+highlight+rim,bubble));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`

// Thin, breaking sheet around the entry cavity. Inspired by glsl-studies
// liquids 01 (impact splash crown). One instanced strip, no fluid grid.
function crownPool(uniforms) {
  const geometry = new T.PlaneGeometry(1, 1, 80, 6)
  const material = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    vertexShader:
      common +
      `
      varying vec2 sheet;
      varying float fade;
      void main(){
        vec4 hit=impacts[gl_InstanceID];
        float t=clamp(hit.z/.69,.0,1.);
        hit.w*=1.+surge[gl_InstanceID]*smoothstep(.0,.45,t);
        float a=uv.x*6.2831853+hit.x*1.73;
        float crest=sin(11.*a+1.4*sin(3.*a))*.25+.21*cos(7.*a)+.1*sin(19.*a);
        float rim=uv.y;
        float radius=(.17+.96*sqrt(t)+.83*rim*rim*t+.16*crest)*sqrt(hit.w);
        vec2 pos=hit.xy+radius*vec2(cos(a),sin(a)*1.12)-vec2(0.,t*1.19);
        float lift=4.*t*(1.-t)*hit.w*(.64+crest*.76);
        float h=mix(-.15,lift,rim);
        sheet=vec2(a,rim);
        fade=(1.-smoothstep(.43,1.,t))*smoothstep(0.,.09,t);
        gl_Position=projectionMatrix*viewMatrix*vec4(pos.x,h,pos.y,1.);
      }`,
    fragmentShader:
      noise +
      `
      varying vec2 sheet;
      varying float fade;
      void main(){
        vec2 p=sheet*vec2(11.,6.);
        float lace=valueNoise(p)+.35*valueNoise(p*3.);
        float alpha=fade*smoothstep(.24,.61,lace-.28*sheet.y);
        float foam=smoothstep(.68,.99,sheet.y)+.35*lace;
        gl_FragColor=vec4(mix(vec3(.12,.38,.52),vec3(.88,.97,1.),foam),alpha*(.48+.34*foam));
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new T.InstancedMesh(geometry, material, maxRiders)
  mesh.frustumCulled = false
  return mesh
}

function sprayPool(uniforms) {
  const geometry = new T.BufferGeometry()
  const velocities = [],
    slots = [],
    delays = []
  let seed = 7331
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  for (let i = 0; i < maxRiders * drops; i++) {
    // Repeat the same plume in every slot so removing an older impact
    // cannot move any remaining droplets between frames.
    if (i % drops === 0) seed = 7331
    const a = random() * Math.PI * 2
    const crown = i % 2 !== 0
    const v = crown ? 1.5 + 0.35 * random() : 0.37 + random() * 2.9
    const vy =
      i % 4 === 0
        ? -1.6 - 2.3 * random()
        : crown
          ? 3.2 + 1.4 * random() + 0.65 * Math.cos(7 * a)
          : 1.85 + random() * 6.1
    velocities.push(v * Math.cos(a), vy, v * Math.sin(a) - 1.34)
    slots.push(Math.floor(i / drops))
    delays.push(random() * 0.25)
  }
  geometry.setAttribute('position', new T.Float32BufferAttribute(velocities, 3))
  geometry.setAttribute('slot', new T.Float32BufferAttribute(slots, 1))
  geometry.setAttribute('delay', new T.Float32BufferAttribute(delays, 1))
  const spray = new T.Points(
    geometry,
    new T.ShaderMaterial({
      uniforms,
      vertexShader: sprayVertex,
      fragmentShader: sprayFragment,
      transparent: true,
      depthWrite: false,
    }),
  )
  spray.frustumCulled = false
  const size = new T.Vector2()
  spray.onBeforeRender = (renderer, scene, camera) => {
    uniforms.pixels.value = renderer.getDrawingBufferSize(size).y * 0.5 * camera.projectionMatrix.elements[5]
  }
  return spray
}

export function createWater(scene, course, daylight) {
  let mirror
  scene.traverse((o) => {
    if (o.material?.uniforms?.mirrored) mirror = o.material.uniforms.mirrored.value
  })
  // Sample the same half-metre boundary as the collision mesh. A single
  // row of bytes is enough to locate the wash to about 7 cm.
  const rim = Uint8Array.from({ length: 401 }, (_, i) =>
    Math.round((course.iceEdge(i * 0.5 - 100) - course.length) * 7),
  )
  const edge = new T.DataTexture(rim, rim.length, 1, T.RedFormat)
  edge.magFilter = edge.minFilter = T.LinearFilter
  edge.needsUpdate = true
  const impacts = Array.from({ length: maxRiders }, () => new T.Vector4())
  const uniforms = {
    daylight,
    bands: { value: spectrum.map((b) => new T.Vector4(...b)) },
    iceRim: { value: edge },
    nearBank: { value: null },
    localWeight: { value: 0 },
    mirrorMatrix: { value: new T.Matrix4() },
    seconds: { value: 0 },
    count: { value: 0 },
    skimCount: { value: 0 },
    washout: { value: new Float32Array(maxRiders) },
    skims: { value: Array.from({ length: maxRiders }, () => new T.Vector4()) },
    impacts: { value: impacts },
    surge: { value: new Float32Array(maxRiders) },
    travel: { value: new Float32Array(maxRiders) },
    lip: { value: course.length },
    mirrored: { value: mirror ?? null },
    hasMirror: { value: !!mirror },
    pixels: { value: 0 },
  }

  // Concentrate tessellation in the landing zone, spreading the outermost
  // cells over kilometres of water below the static fjord backdrop.
  function grid(cols, rows) {
    const geo = new T.PlaneGeometry(2, 2, cols, rows)
    const p = geo.attributes.position
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        z = -p.getY(i)
      p.setXYZ(i, 92 * x + 5000 * x ** 35, 0, -course.length - 21 + 37 * z + (z > 0 ? 1100 : 5000) * z ** 21)
    }
    return geo
  }
  // Only the finish needs sub-metre tessellation for contact rings and
  // short swell. Both grids are static and switch beyond the wave fade.
  const farGrid = grid(176, 76)
  const nearGrid = matchMedia('(pointer:coarse)').matches ? grid(340, 128) : grid(476, 176)
  const sea = new T.Mesh(
    farGrid,
    new T.ShaderMaterial({ uniforms, vertexShader, fragmentShader, side: T.DoubleSide }),
  )
  sea.renderOrder = 5
  const spray = sprayPool(uniforms)
  const crowns = crownPool(uniforms)
  const tint = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      uniforms,
      vertexShader: `
        varying vec2 uv2d;
        varying vec3 ray;
        void main(){
          uv2d=uv;
          vec2 lens=(position.xy+projectionMatrix[2].xy)/vec2(projectionMatrix[0].x,projectionMatrix[1].y);
          ray=transpose(mat3(viewMatrix))*vec3(lens,-1.);
          gl_Position=vec4(position.xy,cameraPosition.y<0.?0.:2.,1.);
        }`,
      fragmentShader:
        noise +
        `
        uniform vec3 daylight;
        uniform float seconds;
        varying vec2 uv2d;
        varying vec3 ray;
        void main(){
          // Two samples of a projected light field approximate scattering
          // along the view ray. Restrict the effect to the underwater shot.
          vec3 v=normalize(ray);
          vec3 sun=-refract(-daylight,vec3(0.,1.,0.),1./1.333);
          vec2 origin=cameraPosition.xz-cameraPosition.y*sun.xz/sun.y;
          vec2 stepXZ=v.xz-v.y*sun.xz/sun.y;
          vec2 drift=seconds*vec2(-.14,.21);
          float rays=.57*fb3((origin+stepXZ*1.6)*2.7+drift)
                    +.43*fb3((origin+stepXZ*2.1)*2.7+drift);
          float shafts=smoothstep(.4,.87,rays)*smoothstep(-.2,.8,dot(v,sun));
          float vignette=length(uv2d-.5);
          vec3 col=mix(vec3(.003,.135,.256),vec3(.026,.45,.57),smoothstep(-.72,.65,v.y));
          gl_FragColor=vec4(col+vec3(.07,.23,.25)*shafts,.25+.41*vignette);
        }`,
    }),
  )
  tint.frustumCulled = false
  tint.renderOrder = 100
  // The mountain meshes stop at sea level. Add an underwater horizon
  // behind submerged riders so the sky never appears beneath the inlet.
  const deep = new T.Mesh(
    new T.SphereGeometry(8, 24, 16),
    new T.ShaderMaterial({
      side: T.BackSide,
      vertexShader: `varying float up; void main(){
      up=position.y/8.;
      gl_Position=cameraPosition.y>.16?vec4(2.,2.,2.,1.):projectionMatrix*viewMatrix*vec4(cameraPosition+position,1.);
    }`,
      fragmentShader: `varying float up; void main(){
      gl_FragColor=vec4(mix(vec3(.002,.026,.068),vec3(.006,.105,.137),smoothstep(-.68,.27,up)),1.);
      #include <colorspace_fragment>
    }`,
    }),
  )
  deep.frustumCulled = false
  const surfaces = [sea, spray, crowns, tint, deep]
  scene.add(...surfaces)
  // Render the actual dock, rocks and suits only in the last metres.
  // Mirroring the view (including any asymmetric crop) keeps the reflection
  // registered in portrait, on the podium and during a saved replay.
  let target
  const reflected = new T.PerspectiveCamera()
  const flip = new T.Vector3(-1, 1, 1)
  const clip = [new T.Plane(new T.Vector3(0, 1, 0), 0.025)]
  function reflectNear(renderer, camera) {
    const h = camera?.position.y
    uniforms.localWeight.value = h > 0 ? 1 - T.MathUtils.smoothstep(h, 7, 16) : 0
    if (!uniforms.localWeight.value) return
    const limit = matchMedia('(pointer:coarse)').matches ? 384 : 640
    const w = Math.round(limit * Math.min(1, camera.aspect)),
      hpx = Math.round(limit * Math.min(1, 1 / camera.aspect))
    target ??= new T.WebGLRenderTarget(w, hpx)
    target.setSize(w, hpx)
    camera.updateMatrixWorld()
    reflected.copy(camera)
    reflected.matrixAutoUpdate = false
    reflected.matrix.copy(camera.matrixWorld).scale(flip)
    for (const index of [1, 5, 9, 13]) reflected.matrix.elements[index] *= -1
    reflected.updateMatrixWorld(true)
    uniforms.mirrorMatrix.value.multiplyMatrices(reflected.projectionMatrix, reflected.matrixWorldInverse)
    uniforms.nearBank.value = target.texture
    const previous = renderer.getRenderTarget(),
      planes = renderer.clippingPlanes,
      update = renderer.shadowMap.autoUpdate
    for (const o of surfaces) o.visible = false
    renderer.clippingPlanes = clip
    renderer.shadowMap.autoUpdate = false
    renderer.setRenderTarget(target)
    try {
      renderer.render(scene, reflected)
    } finally {
      renderer.setRenderTarget(previous)
      renderer.clippingPlanes = planes
      renderer.shadowMap.autoUpdate = update
      for (const o of surfaces) o.visible = true
    }
  }
  return {
    update(riders, time, renderer, camera) {
      sea.geometry = camera?.position.y < 126 ? nearGrid : farGrid
      reflectNear(renderer, camera)
      uniforms.seconds.value = time
      let n = 0,
        skimming = 0
      for (const r of riders) {
        const age = time - r.finish / 1000
        // Keep the wake anchored to the splash as the detached skis sink.
        if ((r.skim || (r.wake && age >= 0 && age < 1.25)) && skimming < maxRiders) {
          const length = r.wake ?? Math.min(10, r.s - r.skim)
          uniforms.skims.value[skimming].set(r.x, -(r.finishS ?? r.s), Math.tan(r.yaw), length)
          uniforms.washout.value[skimming++] = r.skim ? 1 : 1 - age / 1.25
        }
        if (r.finish == null || n === maxRiders) continue
        if (age < 0 || age >= 6) continue

        // Only earlier, nearby entries can feed the new splash. The
        // underlying wave displacement stays identical to CPU buoyancy.
        let lift = 0
        if (age < 2.1) {
          for (const other of riders) {
            if (other === r || other.finish == null) continue
            const lag = r.finish - other.finish
            if (lag < 0 || lag > 850) continue
            const distance = Math.hypot(
              (r.finishX ?? r.x) - (other.finishX ?? other.x),
              (r.finishS ?? r.s) - (other.finishS ?? other.s),
            )
            lift += 0.54 * Math.max(0, 1 - distance / 7) * (1 - lag / 850)
          }
        }
        uniforms.surge.value[n] = Math.min(0.62, lift)
        uniforms.travel.value[n] = drift(r, age)
        impacts[n++].set(r.finishX ?? r.x, -(r.finishS ?? r.s), age, strength(r))
      }
      uniforms.skimCount.value = skimming
      uniforms.count.value = n
      spray.geometry.setDrawRange(0, n * drops)
      spray.visible = n > 0
      crowns.count = n
      crowns.visible = n > 0 && impacts.some((hit, i) => i < n && hit.z < 0.69)
    },
    dispose() {
      nearGrid.dispose()
      farGrid.dispose()
      crowns.dispose()
      edge.dispose()
      target?.dispose()
      for (const mesh of surfaces) {
        scene.remove(mesh)
        mesh.material.dispose()
        if (mesh !== sea) mesh.geometry.dispose()
      }
    },
  }
}
