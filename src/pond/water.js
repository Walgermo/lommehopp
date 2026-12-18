import * as T from 'three'
import { ENTRY, EXIT, HALF_WIDTH, GATES, HZ } from './physics.js'

const width = 2 * (HALF_WIDTH + 0.16)
const length = EXIT - ENTRY

// Swash's separation of moving water, foam density and optical detail works
// here on a much smaller, fixed bed. Linearized shallow water with constant
// depth reduces to h'' = g d ∇²h. Store two height fields, not a flow solver.
// The outer row is a fixed waterline. Waves travel at 6 units/sec, so even
// the finest grid has a Courant number of 0.5 (< 1/sqrt(2)).
function waveField(resolution) {
  const cols = Math.round(width * resolution) + 1
  const rows = length * resolution + 1
  const size = cols * rows
  let h = new Float32Array(size)
  let previous = new Float32Array(size)
  const foam = new Float32Array(size)
  const bytes = new Uint8Array(4 * size)
  const map = new T.DataTexture(bytes, cols, rows)
  map.magFilter = map.minFilter = T.LinearFilter
  const dt = 1 / 60
  const k = (6 * dt * resolution) ** 2
  const dx = (cols - 1) / width
  // A moving depression surrounded by a displaced rim launches two
  // intersecting wave trains. Use the same input for stationary impacts.
  function disturb(x, s, radius, force, froth) {
    const u = (x + width / 2) * dx
    const v = (s - ENTRY) * resolution
    const r = radius * resolution
    const x0 = Math.max(1, Math.floor(u - r))
    const x1 = Math.min(cols - 2, Math.ceil(u + r))
    const y0 = Math.max(1, Math.floor(v - r))
    const y1 = Math.min(rows - 2, Math.ceil(v + r))
    for (let y = y0; y <= y1; y++) {
      for (let i = x0; i <= x1; i++) {
        const q = ((i - u) ** 2 + (y - v) ** 2) / (r * r)
        if (q >= 1) continue
        const j = y * cols + i
        previous[j] += force * (1 - 4 * q) * (1 - q) ** 2
        foam[j] = Math.min(1.3, foam[j] + froth * (1 - q) ** 2)
      }
    }
  }
  function step() {
    for (let y = 1; y < rows - 1; y++) {
      const end = (y + 1) * cols - 1
      for (let i = y * cols + 1; i < end; i++) {
        const z = h[i]
        const bend = h[i - 1] + h[i + 1] + h[i - cols] + h[i + cols] - 4 * z
        previous[i] = z + (z - previous[i]) * 0.958 + k * bend
        foam[i] = Math.max(foam[i] * 0.982, Math.min(1, (z - 0.023) * 11))
      }
    }
    const old = previous
    previous = h
    h = old
  }
  function upload() {
    for (let i = cols; i < size - cols; i++) {
      // The shader works in x,z. Increasing row number means decreasing z.
      bytes[4 * i] = Math.min(255, Math.max(0, 128.5 + h[i] * 320))
      bytes[4 * i + 1] = Math.min(255, Math.max(0, 128.5 + (h[i + 1] - h[i - 1]) * 85 * dx))
      bytes[4 * i + 2] = Math.min(255, Math.max(0, 128.5 + (h[i - cols] - h[i + cols]) * 85 * resolution))
      bytes[4 * i + 3] = Math.min(255, foam[i] * 220)
    }
    map.needsUpdate = true
  }
  function reset() {
    h.fill(0)
    previous.fill(0)
    foam.fill(0)
    bytes.fill(128)
    for (let i = 3; i < bytes.length; i += 4) bytes[i] = 0
    map.needsUpdate = true
  }
  reset()
  return { map, cols, rows, disturb, step, upload, reset }
}

// A seamless tile. RG is a smooth, multiscale normal perturbation. BA store
// distance from a cell wall and light on rounded stones. Mips filter out
// subpixel detail for the lengthwise view over the pond.
function detailMap() {
  const n = 256,
    cells = 12
  let seed = 3728
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const points = Array.from({ length: cells ** 2 }, () => [0.1 + rand() * 0.8, 0.1 + rand() * 0.8, rand()])
  const data = new Uint8ClampedArray(n * n * 4)
  const phases = Array.from({ length: n }, (_, i) => Math.sin((i * 2 * Math.PI) / n))
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = (x * cells) / n,
        v = (y * cells) / n
      let first = 10,
        second = 10,
        shade = 0
      for (let b = Math.floor(v) - 1; b <= Math.floor(v) + 1; b++) {
        for (let a = Math.floor(u) - 1; a <= Math.floor(u) + 1; a++) {
          const p = points[((b + cells) % cells) * cells + ((a + cells) % cells)]
          const dx = u - a - p[0],
            dy = v - b - p[1],
            d = dx * dx + dy * dy
          if (d < first) {
            second = first
            first = d
            shade = 0.36 + 0.42 * p[2] + 0.29 * (dx - dy) - 0.22 * d
          } else second = Math.min(second, d)
        }
      }
      const edge = Math.sqrt(second) - Math.sqrt(first)
      const i = 4 * (x + y * n)
      // Periodic gradient spectrum with non-parallel wave vectors.
      const a = phases[(3 * x + 5 * y) & 255],
        b = phases[(7 * x - 4 * y) & 255]
      const c = phases[(x + 9 * y) & 255],
        d = phases[(4 * x - 2 * y) & 255]
      const e = phases[(13 * x + 8 * y) & 255],
        f = phases[(5 * x - 17 * y) & 255]
      data[i] = 128 + 25 * a + 44 * b + 5 * c + 40 * d + 21 * e + 7 * f
      data[i + 1] = 128 + 41 * a - 25 * b + 45 * c - 20 * d + 13 * e - 24 * f
      data[i + 2] = edge * 255
      data[i + 3] = 255 * shade * (0.48 + 0.52 * Math.min(1, edge * 13))
    }
  }
  const map = new T.DataTexture(new Uint8Array(data.buffer), n, n)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}

const common = `
  uniform sampler2D field;
  uniform float time;
  uniform vec2 size;
  varying vec3 point;
  varying vec2 fieldUV;
  varying vec2 swell;
`

const vertexShader =
  common +
  `
  void main(){
    point=position;
    fieldUV=(uv*(size-1.)+.5)/size;
    float h=(texture2D(field,fieldUV).r*255.-128.)/320.;
    vec2 a=vec2(1.24,2.13), b=vec2(-2.63,1.17);
    float p=dot(a,point.xz)-time*2.7;
    float q=dot(b,point.xz)-time*3.5;
    swell=.009*a*cos(p)+.006*b*cos(q);
    point.y=h+(.009*sin(p)+.006*sin(q))*smoothstep(0.,.006,min(uv.y,1.-uv.y));
    gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
  }
`

const fragmentShader =
  common +
  `
  uniform sampler2D detail;
  uniform vec3 sun;
  uniform vec3 gates[${GATES.length}];
  uniform vec4 ski;
  uniform sampler2D peaks;
  uniform sampler2D reflected;
  uniform mat4 projection;
  uniform float weight;

  vec2 ripples(vec2 uv){return texture2D(detail,uv).rg-.5;}
  float web(vec2 uv){return 1.-smoothstep(.0,.136,texture2D(detail,uv).b);}

  void main(){
    vec2 p=point.xz;
    vec3 eye=cameraPosition-point;
    float distanceToEye=length(eye);
    vec3 view=eye/distanceToEye;
    vec4 wake=texture2D(field,fieldUV);
    vec2 slope=(wake.gb*255.-128.)/170.;
    vec2 wind=vec2(-.062,.037)*time;
    vec2 swellUV=p*vec2(.084,.143);
    vec2 wave=ripples(swellUV+wind*.45);
    vec2 chop=ripples(p*vec2(.29,.49)-wind+wave*.075);
    vec2 fine=ripples(p*vec2(.82,1.18)+wind*1.47+chop*.052);
    vec2 rough=.172*wave+.135*chop+.102*fine;

    // Nearest pair. Each float casts a shadow and launches small rings.
    float d=1.e5;
    vec2 buoy=vec2(1.);
    for(int i=0;i<${GATES.length};i++){
      vec2 delta=p-gates[i].xy;
      delta.x-=sign(delta.x)*gates[i].z;
      float r2=dot(delta,delta);
      if(r2<d){d=r2;buoy=delta;}
    }
    d=sqrt(d);
    float radius=d+.047*wave.x;
    float ring=sin(radius*17.-time*5.7);
    float ripple=1.-smoothstep(.48,1.68,radius);
    slope+=buoy/max(.25,d)*(.054*ring*ripple);
    slope+=swell+rough*(1.+1.35*wake.a);
    vec3 normal=normalize(vec3(-slope.x,1.,-slope.y));
    float facing=clamp(dot(normal,view),.0,1.);
    vec3 ray=reflect(-view,normal);
    vec3 transmitted=refract(-view,normal,.75);

    // Refraction to the gravel bed. A pale meltwater shelf at each end
    // gives way to deeper blue in the middle and cool occluded banks.
    float bank=${HALF_WIDTH.toFixed(2)}-abs(p.x);
    float lip=min(-p.y-${ENTRY.toFixed(2)},${EXIT.toFixed(2)}+p.y);
    float edge=max(0.,min(bank,lip));
    float depth=.67+1.95*smoothstep(0.,5.,min(lip,bank*1.75));
    vec2 floorXZ=p+transmitted.xz*(depth/max(.45,-transmitted.y));
    vec2 jitter=ripples(floorXZ*.097+wind*.45);
    vec2 caustic=floorXZ*.102+jitter*.084;
    float light=web(caustic+wind*.27)+.62*web(caustic.yx*1.22-wind*.38);
    float pebbles=texture2D(detail,floorXZ*.251).a;
    float pools=texture2D(detail,floorXZ*.024).a;
    vec3 bed=mix(vec3(.36,.57,.55),vec3(.86,.95,.82),pebbles);
    bed*=.53+.76*pools;
    bed+=vec3(.92,.89,.67)*light*light;
    float path=depth*(.83+1./max(.45,-transmitted.y));
    vec3 transmission=exp(-vec3(.94,.255,.29)*path);
    vec3 deep=vec3(.001,.152,.227)*(.39+.99*pools);
    vec3 water=mix(deep,bed,transmission);
    water*=.53+.47*smoothstep(0.,1.25,bank);
    water*=.36+.64*smoothstep(.3,1.08,length(buoy+sun.xz*.38));
    water*=1.-.7*ski.z*(1.-smoothstep(.16,.83,length((p-ski.xy+sun.xz*.43)*vec2(1.,.48))));

    // Reproject the last mirror image and perturb it with the moving
    // surface. Off-screen rays gradually pick up the sky instead.
    vec3 sky=mix(vec3(.47,.71,.95),vec3(.063,.27,.64),smoothstep(.0,.78,ray.y));
    vec3 reflection=sky;
    if(weight>0.){
      vec4 mirror=projection*vec4(p.x,0.,p.y,1.);
      vec2 uv=.5+.5*mirror.xy/max(.05,mirror.w);
      uv+=clamp(vec2(dot(projection[0].xy,slope)*.044,slope.y*.21+point.y*.045),vec2(-.08),vec2(.08));
      vec2 margin=min(uv,1.-uv);
      float visible=smoothstep(.0,.046,min(margin.x,margin.y));
      reflection=mix(sky,texture2D(reflected,uv).rgb,visible*weight);
    }else{
      // The alpine dome already bakes an atlas of the surrounding peaks.
      // Correct its elevation as in Fjordrush, then intersect a tapered
      // buoy. No additional scene draw is needed on the lowest tier.
      float u=.5+atan(ray.x,-ray.z)/3.6;
      if(u>0. && u<1.){
        vec2 size=vec2(textureSize(peaks,0));
        vec2 coast=textureLod(peaks,vec2(u,.5/size.y),0.).rg;
        float range=max(50.,dot(coast,vec2(256.,1.))*(255./16.));
        float elevation=atan(max(0.,ray.y)+394./range,length(ray.xz));
        vec4 atlas=textureLod(peaks,vec2(u,elevation),1.85);
        vec3 land=mix(vec3(.026,.082,.17),vec3(.62,.79,.96),atlas.b);
        sky=mix(sky,land,atlas.a*smoothstep(0.,.12,min(u,1.-u)));
      }
      float along=max(0.,dot(-buoy,ray.xz));
      float h=along*max(.09,ray.y);
      float dist=length(buoy+ray.xz*along)+h*.44;
      vec3 paint=mix(vec3(.79,.044,.003),vec3(.89,.46,.01),smoothstep(.045,.21,h));
      reflection=mix(sky,paint,(1.-smoothstep(.37,.58,dist))*(1.-smoothstep(3.,6.,d)));
    }
    float fresnel=.092+.86*pow(1.-facing,3.8);
    vec3 col=mix(water,reflection,fresnel);
    // The low, broad solar path breaks into narrow pinpoints on resolved
    // wavelets. Mip filtering the normal map also softens it in the distance.
    vec3 sunPath=normalize(sun*vec3(1.,.62,1.));
    float glint=clamp(dot(sunPath,ray),0.,1.);
    col+=vec3(1.,.89,.68)*(5.8*pow(glint,2380.)+.138*pow(glint,74.));
    col+=vec3(.015,.098,.095)*max(0.,point.y*4.);

    // Persistent entrained air. Break the wake into irregular open cells
    // as the foam thins, leaving white cores and lace along the rim.
    float shore=1.-smoothstep(.0,.19+wave.x*.25,edge);
    float density=wake.a+.51*shore+ripple*(.08+.35*(1.-smoothstep(.48,.62,radius)));
    vec2 drift=p*.37+.06*wave+.019*chop+wind*.24;
    float holes=texture2D(detail,drift).b;
    float bubbles=texture2D(detail,drift*2.64+wind*.47).b;
    float crest=max(point.y,0.)*3.8;
    density+=crest+.24*max(0.,ring)*ripple;
    float froth=smoothstep(.12,.42,density-.65*holes-.44*bubbles+.39*fine.x+.24*chop.y);
    col=mix(col,vec3(.79,.92,.99)*(.91+.29*fine.y-.24*bubbles),froth);
    col=mix(col,vec3(.46,.65,.81),1.-exp(-.000025*distanceToEye*distanceToEye));
    // Leave submerged toy parts visible after a tumble.
    float clear=ski.w*(1.-smoothstep(.93,1.94,length(p-ski.xy)));
    gl_FragColor=vec4(col,mix(.83-.54*clear,1.,max(fresnel*.65,froth)));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

// Match Fjordrush's reflected camera, including any asymmetric view crop.
// The reflected view-projection is retained between captures on mobile.
function mirrorPass(scene, surface, uniforms, renderer, camera, tier) {
  const target = new T.WebGLRenderTarget(1, 1)
  const mirror = new T.PerspectiveCamera()
  const flip = new T.Vector3(-1, 1, 1)
  const clip = [new T.Plane(new T.Vector3(0, 1, 0), 0.025)]
  let captured = -Infinity
  let spray
  function update(time) {
    const h = camera.position.y
    uniforms.weight.value = tier > 0 && h > 0 ? 1 - T.MathUtils.smoothstep(h, 11, 21) : 0
    if (!uniforms.weight.value) return
    if (time > captured && time - captured < (tier === 2 ? 0.012 : 0.046)) return
    spray ??= scene.getObjectByName('pondSpray')
    const limit = tier === 2 ? 544 : 320
    target.setSize(
      Math.round(limit * Math.min(camera.aspect, 1)),
      Math.round(limit * Math.min(1 / camera.aspect, 1)),
    )
    camera.updateMatrixWorld()
    mirror.copy(camera)
    mirror.matrixAutoUpdate = false
    mirror.matrix.copy(camera.matrixWorld).scale(flip)
    for (const i of [1, 5, 9, 13]) mirror.matrix.elements[i] *= -1
    mirror.updateMatrixWorld(true)
    uniforms.projection.value.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse)
    uniforms.reflected.value = target.texture
    const prev = renderer.getRenderTarget(),
      planes = renderer.clippingPlanes,
      shadows = renderer.shadowMap.autoUpdate
    const visible = spray?.visible
    try {
      surface.visible = false
      if (spray) spray.visible = false
      renderer.clippingPlanes = clip
      renderer.shadowMap.autoUpdate = false
      renderer.setRenderTarget(target)
      renderer.render(scene, mirror)
      captured = time
    } finally {
      renderer.setRenderTarget(prev)
      renderer.shadowMap.autoUpdate = shadows
      renderer.clippingPlanes = planes
      if (spray) spray.visible = visible
      surface.visible = true
    }
  }
  return {
    update,
    reset() {
      captured = -Infinity
    },
    dispose() {
      target.dispose()
    },
  }
}

export function createWater(scene, { renderer, camera, sky, sun, tier = 1 }) {
  const field = waveField([3, 4, 5][tier])
  const detail = detailMap()
  const uniforms = {
    time: { value: 0 },
    field: { value: field.map },
    size: { value: new T.Vector2(field.cols, field.rows) },
    detail: { value: detail },
    sun: { value: new T.Vector3() },
    gates: { value: GATES.map((g) => new T.Vector3(g.x, -g.s, g.half)) },
    ski: { value: new T.Vector4() },
    peaks: sky?.horizon?.children.find((o) => o.material?.uniforms?.mirrored)?.material.uniforms.mirrored ?? {
      value: null,
    },
    reflected: { value: null },
    projection: { value: new T.Matrix4() },
    weight: { value: 0 },
  }
  const geometry = new T.PlaneGeometry(width, length, field.cols - 1, field.rows - 1)
  geometry.rotateX(-Math.PI / 2)
  geometry.translate(0, 0, -(ENTRY + EXIT) / 2)
  const surface = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms,
      transparent: true,
      depthWrite: true,
    }),
  )
  surface.name = 'pondWater'
  surface.renderOrder = -5
  scene.add(surface)
  const mirror = mirrorPass(scene, surface, uniforms, renderer, camera, tier)

  let lastTick = 0,
    lastX = 0,
    lastS = 0
  const stride = HZ / 60
  function reset() {
    field.reset()
    mirror.reset()
    lastTick = lastX = lastS = 0
  }
  function update(r, time) {
    if (r.tick < lastTick) reset()
    uniforms.time.value = time
    uniforms.sun.value.subVectors(sun.position, sun.target.position).normalize()
    uniforms.ski.value.set(
      r.x,
      -r.s,
      r.phase === 'water' || r.crash ? 1 : 0,
      r.crash ? T.MathUtils.smoothstep((r.tick - r.crashAt) / HZ, 0.1, 0.5) : 0,
    )
    const tick = Math.floor(r.tick / stride) * stride
    if (tick > lastTick) {
      if (r.entryAt) {
        // Sweep the path between draws. Bound catch-up on resumed tabs.
        const start = Math.max(lastTick, tick - HZ * 0.25)
        for (let t = start + stride; t <= tick; t += stride) {
          const fraction = (t - lastTick) / (tick - lastTick)
          const x = lastX + (r.x - lastX) * fraction
          const s = lastS + (r.s - lastS) * fraction
          if (r.crashAt && t >= r.crashAt) {
            const age = (t - r.crashAt) / HZ
            if (age < 0.22) field.disturb(x, s, 1.3 + age * 2, 0.12 * Math.exp(-age * 16), 0.71)
          } else if (t >= r.entryAt && (!r.exitAt || t <= r.exitAt)) {
            const strength = Math.min(1, r.v / 19) * (0.093 + 0.056 * r.danger)
            field.disturb(x - 0.28 * Math.sin(r.yaw), s - 0.28, 0.81, strength, 0.23)
          }
          field.step()
        }
        field.upload()
      }
      lastTick = tick
      lastX = r.x
      lastS = r.s
    }
    mirror.update(time)
  }
  function dispose() {
    scene.remove(surface)
    geometry.dispose()
    surface.material.dispose()
    field.map.dispose()
    detail.dispose()
    mirror.dispose()
  }
  return { update, reset, dispose }
}
