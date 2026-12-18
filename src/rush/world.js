import * as T from 'three/webgpu'
import { horizon } from '../alpine.js'
import { makeSky } from '../sky.js'
import oldTracks from '../old-tracks.glsl?raw'
import noise from '../noise.glsl?raw'
import { createPicnic } from './picnic.js'
import { createClementines } from './clementines.js'
import { duration, pyramid, rollFruit, settleTicks } from './spill.js'
import { populate } from './world-props.js'
import { frozenLight, pisteLight } from './snow-light.js'
import { snowBed, closeSnow, relief, fruitTracks } from './snow-bed.js'

const light = new T.Vector3(-0.84, 0.48, -0.62).normalize()

// Keep the surface stationary in world space as strips change resolution.
// Vertex colour carries ice, soft snow and bedrock coverage respectively.
function snow(bed, tier, { sections, glades }) {
  const mat = new T.MeshLambertMaterial({ vertexColors: true })
  if (tier) mat.defines = { PISTE_LIGHT: 1 }
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.glades = { value: glades.map(g => new T.Vector4(g.startX, g.start, g.x, g.entry)) }
    shader.uniforms.tracks = { value: bed.map }
    shader.uniforms.trackFocus = bed.focus
    shader.uniforms.patchOrigin = { value: bed.patch.origin }
    shader.uniforms.sections = { value: sections.map((o) =>
      new T.Vector4(o.x, o.s, o.width, o.kind === 'gate' ? 1 : o.kind === 'spinner' ? 2 : 3)) }
    const library = 'varying vec4 raceMark; varying float paint;\n' + relief + '\nuniform vec2 patchOrigin; varying vec3 point;\n'
    shader.vertexShader =
      `uniform vec4 sections[${sections.length}];\n` + library +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      point=position;
      raceMark=vec4(0.); paint=0.;
      for(int i=0;i<${sections.length};i++){
        if(abs(position.z+sections[i].y)<24.){raceMark=sections[i]; paint=1.;}
      }
      if(color.b<-.5){
        vec2 edge=vec2(position.x,-position.z)-patchOrigin;
        edge=min(edge,vec2(10.,14.)-edge);
        transformed.y+=heightOffset(snowUV(point.xz))*(1.-color.r)*smoothstep(.24,.82,min(edge.x,edge.y));
      }`,
      )
    shader.fragmentShader =
      'uniform vec4 glades[2];\n' + noise + oldTracks +
      library +
      shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + frozenLight)
        .replace(
          '#include <color_fragment>',
          `
      vec2 p=point.xz;
      vec2 patchOffset=vec2(p.x,-p.y)-patchOrigin;
      if(vColor.b>=0. && all(greaterThan(patchOffset,vec2(.22))) && all(lessThan(patchOffset,vec2(9.78,13.78))))discard;
      float broad=fb3(p*vec2(.19,.34));
      vec3 crustField=valueNoiseD(p*vec2(1.7,4.1)+broad);
      float crust=crustField.x;
      float footprint=max(length(dFdx(p)),length(dFdy(p)));
      float dust=1.-smoothstep(.014,.08,footprint);
      vec3 grains=valueNoiseD(R*p*26.+crustField.x);
      float grit=grains.x;
      float ice=smoothstep(.14,.81,vColor.r+.25*(broad-.5));
      float bank=vColor.g*(.75+.5*crust);
      float shade=.62+.18*broad+.155*crust+.39*(grit-.5)*dust;
      vec3 snow=mix(vec3(.91,.961,1.),vec3(.70,.82,1.),bank);
      vec3 glass=mix(vec3(.38,.63,.83),vec3(.70,.88,.99),.43*broad+.37*crust);
      vec3 cliff=mix(vec3(.05,.08,.13),vec3(.38,.48,.57),broad);
      vec3 albedo=mix(snow,glass,ice);
      float rock=smoothstep(.25,.74,vColor.b+.42*(broad-.5));
      albedo=mix(albedo,cliff,rock);

      // Dye in the snow, aligned with all of the two-metre starting slots.
      if(abs(p.x)<22. && abs(p.y)<3.){
        vec2 q=vec2(abs(fract(p.x*.5+.5)-.5)*2.,-p.y);
        float stripe=1.-smoothstep(.065,.11,abs(q.y-1.6));
        float dash=1.-smoothstep(.035,.065,abs(q.y-1.24));
        float slot=smoothstep(.92,.97,q.x)*smoothstep(-1.4,-1.1,q.y)*(1.-smoothstep(.80,.9,q.y));
        albedo=mix(albedo,vec3(.04,.18,.48),(.43+.25*crust)*max(slot,dash));
        albedo=mix(albedo,vec3(.94,.06,.018),(.62+.25*crust)*stripe);
      }
      // Cyan dye follows the fork right across the snow/ice boundary.
      vec4 fork = p.y > -400. ? glades[0] : glades[1];
      float station = -p.y - fork.w;
      if(-p.y > fork.y && station < 24.){
        float bend = smoothstep(fork.y, fork.w - 8., -p.y);
        float crossTrack = abs(p.x - mix(fork.x, fork.z, bend));
        float wear = .12*(crust-.5)+.13*(grit-.5);
        float dash = abs(mod(station + .7*crossTrack + wear + 4.,8.)-4.);
        float arrow = (1.-smoothstep(.39,.62,dash))*(1.-smoothstep(1.5,1.8,crossTrack));
        float edge = 1.-smoothstep(.08,.27,abs(crossTrack-3.85+wear));
        float dye = max(arrow, edge*bend*.72)*smoothstep(.02,.24,bend);
        albedo=mix(albedo,vec3(.001,.43,.46),dye*(.67+.3*crust));
      }
      // Mask all paint well inside the flat part of the interpolated
      // section attribute. Use the same dye on the moving snow patch.
      if(paint>.9999 && abs(p.y+raceMark.y)<16.){
        vec2 q=vec2(abs(p.x-raceMark.x),-p.y-raceMark.y);
        float w=raceMark.z;
        float fade=.66+.24*crust+.10*grit;
        q.y+=.15*(grit-.5)+.18*(crust-.5);
        if(raceMark.w<1.5 && q.x<w && q.y<.4 && q.y>-13.){
          float line=abs(mod(q.y+.65*q.x+2.,4.)-2.);
          float arrow=(1.-smoothstep(.58,.72,line))*(1.-smoothstep(w-.9,w-.6,q.x));
          vec3 dye=mix(albedo,vec3(1.,.49,.004),max(arrow,.45*smoothstep(w-.24,w-.15,q.x)));
          albedo=mix(albedo,dye,fade);
        }else if(raceMark.w>1.5){
          float dist=raceMark.w<2.5?abs(length(q)-w):abs(q.y);
          if(q.x<w+3.6)albedo=mix(albedo,vec3(.88,.044,.008),fade*(1.-smoothstep(.10,.18,dist)));
        }
      }
      vec3 grooveNormal=vec3(0.);
      float compressed=0.;
      float visibility=1.-smoothstep(43.,62.,abs(p.y+trackFocus));
      if(visibility>0. && abs(p.x)<67. && ice<.99){
        vec2 uv=snowUV(p);
        float level=heightOffset(uv);
        float dx=heightOffset(uv+vec2(spacing.x,0.))-heightOffset(uv-vec2(spacing.x,0.));
        float ds=heightOffset(uv+vec2(0.,spacing.y))-heightOffset(uv-vec2(0.,spacing.y));
        float influence=visibility*(1.-ice);
        grooveNormal=vec3(-dx*7.5,0.,ds*4.)*influence;
        // Only the cut side of a steep track wall is burnished. Raised
        // powder on its outside stays loose even at the same gradient.
        compressed=smoothstep(.001,.014,-level)*smoothstep(.001,.035,dot(grooveNormal,grooveNormal));
        albedo=mix(albedo,vec3(.19,.36,.60),min(.81,max(0.,-level)*19.)*influence);
        shade+=min(.20,max(0.,level)*5.6)*influence;
      }
      vec2 old=oldTracks(p,footprint,broad)*(1.-ice)*(1.-rock)*(1.-compressed)*max(0.,1.-bank);
      albedo*=1.-vec3(.28,.21,.13)*old.x;
      grooveNormal.x-=old.y;
      // Transverse boards seen through a thin, polished layer of ice.
      float span=abs(p.x-glades[1].z);
      float along=-p.y-glades[1].w;
      float cover=(1.-smoothstep(4.8,5.8,span))*(1.-smoothstep(11.9,13.,abs(along-12.)));
      if(cover>0.){
        float seam=(1.-smoothstep(.015,.052+footprint,abs(fract(along*.5+.5)-.5)))*(1.-smoothstep(.09,.35,footprint));
        float grain=valueNoise(p*vec2(.61,13.));
        vec3 plank=vec3(.39,.212,.109)*(.57+.23*crust+.32*grain+.28*broad-.64*seam);
        albedo=mix(albedo,plank,cover*(.50+.29*smoothstep(3.,4.,span)));
      }
      diffuseColor.rgb=albedo*shade;
      `,
        )
        .replace(
          '#include <normal_fragment_begin>',
          `
          #include <normal_fragment_begin>
          #ifdef PISTE_LIGHT
            // The same crust noise supplies filtered, world-anchored facets.
            float fresh=(1.-rock)*(1.-ice)*(1.-compressed);
            grooveNormal.xz-=(crustField.yz*vec2(.10,.135)+grains.yz*.064)*dust*fresh;
          #endif
          normal=normalize(normal+mat3(viewMatrix)*grooveNormal);`,
        )
        .replace(
          '#include <opaque_fragment>',
          `
      #ifdef PISTE_LIGHT
        ${pisteLight}
        #if NUM_DIR_LIGHTS > 0
          float sparkle=smoothstep(.88,.99,grit)*smoothstep(.57,.84,crust);
          outgoingLight+=directLight.color*sparkle*fresh*dust*.45;
        #endif
      #else
        outgoingLight+=vec3(.23,.30,.43)*(ice*.32+max(0.,grit-.84)*dust);
      #endif
      float canopy=max(1.-smoothstep(25.,65.,abs(p.y+glades[0].w)),1.-smoothstep(98.,155.,abs(along)));
      float sunPatch=smoothstep(.015,.27,reflectedLight.directDiffuse.g);
      outgoingLight*=mix(vec3(1.),mix(vec3(.82,.93,1.06),vec3(1.08,1.,.9),sunPatch),canopy);
      if(cover>0.){
        float pools=pow(.5+.5*cos(along*.785398),3.);
        outgoingLight=outgoingLight*(1.-.32*cover)+vec3(.21,.104,.029)*cover*pools;
      }
      #include <opaque_fragment>`,
        )
  }
  return mat
}

// Below the last jump the finish camera faces back toward the shore.
// Follow the exact snow edge, then break into fractured granite at the tide line.
function shoreline(xs, end, positions, docks) {
  const cols = xs.length
  const depth = [0, 0.18, 0.42, 0.56, 0.9, 1.45, 1.9, 2.6, 3.15, 3.6, 4, 4.5, 13]
  const geo = new T.PlaneGeometry(1, 1, cols - 1, depth.length - 1)
  const points = geo.attributes.position
  for (let row = 0; row < depth.length; row++) {
    const d = depth[row]
    for (let i = 0; i < cols; i++) {
      const x = xs[i]
      const y = positions.getY(positions.count - cols + i)
      const block = Math.sin(x * 1.6 + d * 0.4) + 0.6 * Math.cos(x * 3 + d)
      const cracks = Math.sin(x * 13 + d * 19)
      const t = Math.min(1, d / 1.6)
      const ledge = d < 0.55 ? d * 0.36 : 0.05 + t * (0.47 + block * 0.39 + cracks * 0.18)
      const inset = docks.some((dock) => Math.abs(x - dock.x) <= dock.w / 2 + 1) ? 1.22 * t : 0
      points.setXYZ(row * cols + i, x, y - d + t * cracks * 0.13, -end - ledge + inset)
    }
  }
  geo.computeVertexNormals()
  const mat = new T.MeshLambertMaterial({ side: T.DoubleSide })
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 bank;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nbank=position;')
    shader.fragmentShader =
      noise +
      '\nvarying vec3 bank;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      vec2 uvRock=bank.xy+vec2(.37,-.18)*bank.yx;
      float seam=fb3(uvRock*vec2(1.4,4.));
      float fleck=fb3(uvRock*19.);
      float bed=fb(uvRock*vec2(.91,1.27)+seam*.48);
      float lichen=smoothstep(.56,.76,.64*bed+.36*fleck);
      vec3 granite=mix(vec3(.037,.05,.068),vec3(.28,.30,.32),smoothstep(.27,.70,bed));
      granite*=.46+.42*seam+.64*fleck;
      granite+=vec3(.15,.11,.05)*lichen;
      granite*=.4+.6*smoothstep(.06,.62,bank.y+seam*.45);
      float crust=smoothstep(3.68,3.76,bank.y+.39*seam+.17*fleck);
      diffuseColor.rgb=mix(granite,vec3(.84,.92,.99)*(.79+.17*fleck),crust);`,
      )
  }
  const mesh = new T.Mesh(geo, mat)
  mesh.receiveShadow = true
  return mesh
}

function slopes(root, course, mobile, tier) {
  const strips = []
  // Extend the ridges into broad coastal shoulders beyond the playable area.
  function elevation(x, s) {
    const side = Math.max(0, Math.abs(x) - 67)
    const sample = Math.sign(x) * (67 + Math.min(44, side))
    const bed = course.height(side ? sample : x, s)
    const hill =
      side * (0.26 + 0.09 * Math.cos(0.016 * x + 0.014 * s) + 0.024 * Math.cos(0.073 * x - 0.028 * s))
    const lip = Math.max(0, Math.min(1, (course.length - s - 2) / 110))
    return bed + hill * lip
  }
  const xs = []
  for (let i = -92; i <= 92; i++) xs.push(i + Math.sign(i) * Math.max(0, Math.abs(i) - 68) ** 2 * 0.53)
  const cols = xs.length
  const end = course.length
  const start = -30
  const n = (end - start + 1) * cols
  const pos = new T.BufferAttribute(new Float32Array(n * 3), 3)
  const tint = new T.BufferAttribute(new Float32Array(n * 3), 3)
  for (let j = start; j <= end; j++)
    for (let i = 0; i < cols; i++) {
      const x = xs[i],
        k = (j - start) * cols + i
      const side = Math.max(0, Math.abs(x) - 67)
      const type = side ? 'snow' : course.surface(x, j)
      pos.setXYZ(k, x, elevation(x, j), -j)
      tint.setXYZ(
        k,
        +(type === 'ice'),
        +(type === 'powder'),
        Math.min(1, side / 92) * (0.68 + 0.32 * Math.sin(x * 0.04 + j * 0.015)),
      )
    }
  // A shallow socket for each cheese plane. The near snow patch samples
  // this same grid, so its edge stays seated as the camera approaches.
  for (const { x, s, rail, levels, length } of course.decks) {
    if (rail) continue
    for (let t = -4; t <= length; t++) {
      const radius = t < 0 ? 1.25 : 2.25
      for (let u = Math.ceil(x - radius); u <= x + radius; u++) {
        const k = (s + t - start) * cols + u + (cols - 1) / 2
        const snow = pos.getY(k)
        // Trim the uphill shoulder on cross-slopes, leave the low side alone.
        const inset = t < 0 ? (t === -4 ? 0.035 : 0.096) : Math.max(0, snow - levels[t] + 0.065)
        pos.setY(k, snow - inset * Math.min(1, (radius - Math.abs(x - u)) * 2))
      }
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', pos)
  geo.setAttribute('color', tint)
  const indices = []
  function face(a, stepX, stepZ, arr) {
    const b = a + stepX,
      c = a + stepZ * cols,
      d = c + stepX
    arr.push(a, b, d, a, d, c)
  }
  for (let j = 0; j < end - start; j++) for (let i = 0; i < cols - 1; i++) face(j * cols + i, 1, 1, indices)
  geo.setIndex(indices)
  geo.computeVertexNormals()
  // Each viewport needs its own moving footprint texture and fine mesh.
  // Switching between distant skiers must not clear tracks or rebuild the grid.
  const beds = []
  function addBed() {
    const bed = snowBed(course)
    bed.material = snow(bed, tier, course)
    bed.patch = closeSnow(root, bed.material, geo, cols, start, mobile)
    beds.push(bed)
    return bed
  }
  const { material } = addBed()
  // Near and distant indices share normals, positions and edge rows.
  for (let s = start; s < end; s += 60) {
    const first = (s - start) * cols
    const fine = indices.slice((first / cols) * (cols - 1) * 6, (s + 60 - start) * (cols - 1) * 6)
    const far = []
    for (let j = 0; j < 60; j += 4) {
      const k = first + j * cols
      for (let i = 0; i < cols - 1; i += 4) {
        const a = k + i,
          b = a + 4,
          c = a + 4 * cols,
          d = c + 4
        if (!j) {
          for (let u = a; u < b; u++) far.push(u, u + 1, d)
          far.push(a, d, c)
        } else if (j === 56) {
          far.push(a, b, d)
          for (let u = d; u > c; u--) far.push(a, u, u - 1)
        } else face(a, 4, 4, far)
      }
    }
    // The shared vertex attributes span the entire hill. Bound each strip by
    // its own rows instead of scanning the full mountain on every LOD swap.
    const bounds = new T.Box3()
    const v = new T.Vector3()
    for (let i = first; i < first + 61 * cols; i++) bounds.expandByPoint(v.fromBufferAttribute(pos, i))
    function make(list) {
      const g = new T.BufferGeometry()
      g.setIndex(list)
      g.boundingSphere = bounds.getBoundingSphere(new T.Sphere())
      for (const [key, a] of Object.entries(geo.attributes)) g.setAttribute(key, a)
      const mesh = new T.Mesh(g, material)
      mesh.receiveShadow = true
      root.add(mesh)
      return mesh
    }
    strips.push({ s, near: make(fine), far: make(far) })
  }
  root.add(shoreline(xs, end, pos, course.docks))
  return {
    elevation,
    dispose: () => beds.forEach((bed) => bed.map.dispose()),
    show(s, time, x, riders, index, trail) {
      const bed = beds[index] ?? addBed()
      for (const other of beds) if (bed !== other) other.patch.mesh.visible = false
      bed.update(s, time, riders, trail)
      bed.patch.update(x, s)
      for (const strip of strips) {
        strip.near.material = strip.far.material = bed.material
        const d = strip.s - s
        strip.near.visible = d > (strip.s + 60 === end ? -140 : -88) && d < (mobile ? 70 : 108)
        strip.far.visible = !strip.near.visible
      }
    },
  }
}

export function createWorld(scene, course, renderer, tier) {
  const mobile = matchMedia('(pointer:coarse)').matches || innerWidth < 740
  const root = new T.Group()
  const previousFog = scene.fog
  scene.add(root)
  scene.fog = new T.FogExp2(0xc1d3e8, 0.00146)
  const sun = new T.DirectionalLight(0xffc68c, 5.42)
  sun.castShadow = true
  sun.shadow.mapSize.setScalar([1024, mobile ? 1536 : 2048, mobile ? 2048 : 3072][tier])
  Object.assign(sun.shadow.camera, {
    left: -30,
    right: 30,
    top: 30,
    bottom: -30,
    near: 3,
    far: 245,
  })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.bias = -0.00023
  sun.shadow.normalBias = 0.023
  sun.shadow.radius = 2
  root.add(sun, sun.target, new T.HemisphereLight(0xb4c8ff, 0xf3d8db, 1.69))
  const { uniforms } = makeSky(renderer)
  uniforms.quality.value = tier
  uniforms.daylight.value.copy(light)
  uniforms.solar.value.copy(light)
  uniforms.weather.value.set(0.04, 0.11, 0)
  const backdrop = horizon(root, mobile, uniforms, true)
  // Reuse solo's fjord relief in a fixed reference frame at sea level.
  // Water is rendered separately to meet the ski jump and receive splashes.
  backdrop.position.set(0, 394, -1000)
  backdrop.children.find((mesh) => mesh.material.uniforms.mirrored).visible = false
  // Fill only the pixels still visible beyond terrain, riders and water.
  backdrop.children.find((mesh) => mesh.geometry.type === 'SphereGeometry').renderOrder = 6
  const terrain = slopes(root, course, mobile, tier)
  const props = populate(root, course, mobile, terrain.elevation, uniforms.toySky)
  const picnic = new T.Group()
  root.add(picnic)
  const react = createPicnic(picnic, course.picnic)
  const oranges = createClementines(picnic, course)
  let fruit, tracks, tick = 0, start, applied = 0
  function update(s, time, x = 0, y, riders = [], index = 0, spill) {
    const at = spill?.at
    const age = spill ? time - at / 60 : -2
    const target = Math.min(duration, Math.max(0, Math.floor(age * 60 + 1e-6)))
    picnic.visible = s > course.picnic.s - 175 && s < course.picnic.s + 220
    if (picnic.visible) {
      react(age)
      if (age * 60 >= duration + settleTicks) oranges([], age)
      else {
        // Seek on replay, new race or a late collision from the room.
        if (!fruit || start !== at || tick > target || (spill && spill.kicks[applied]?.[0] < tick)) {
          fruit = pyramid(course.picnic)
          tracks = fruitTracks(course)
          tick = applied = 0
          start = at
        }
        while (tick < target) rollFruit(fruit, course, tick++, spill.kicks, tracks.trace)
        while (spill && spill.kicks[applied]?.[0] < tick) applied++
        oranges(fruit, age)
      }
    }
    terrain.show(s, time, x, riders, index, spill && start === at ? tracks : null)
    props(s, time, x, y, riders)
    backdrop.userData.seconds.value = time
    const focus = Math.min(s + 8, course.length)
    sun.target.position.set(x, course.height(x, focus), -focus)
    sun.position.copy(sun.target.position).addScaledVector(light, 126)
  }
  update(0, 0)
  return {
    update,
    sun,
    sky: uniforms,
    dispose() {
      scene.remove(root)
      scene.fog = previousFog
      const resources = new Set()
      root.traverse((o) => {
        if (o.geometry) resources.add(o.geometry)
        if (o.isInstancedMesh) resources.add(o)
        if (o.customDepthMaterial) resources.add(o.customDepthMaterial)
        if (o.material) {
          resources.add(o.material)
          if (o.material.normalMap) resources.add(o.material.normalMap)
          if (o.material.map) resources.add(o.material.map)
          for (const u of Object.values(o.material.uniforms ?? {}))
            if (u.value?.isTexture) resources.add(u.value.renderTarget ?? u.value)
        }
      })
      terrain.dispose()
      sun.shadow.dispose()
      for (const resource of resources) resource.dispose()
    },
  }
}
