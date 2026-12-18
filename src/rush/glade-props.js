import * as T from 'three'
import { rng } from '../alpine.js'

// A loop of Christmas lights tied to each pair of spruces. One point
// batch per grove carries both the soft lamp halos and the shed powder.
export function gladeProps(root, course, box, mobile) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const random = rng(course.seed + 217)
  const groves = course.glades.map((g) => {
    const vertices = [],
      seeds = []
    function dot(x, y, s, row, kind) {
      vertices.push(x, y, -s)
      seeds.push(row, kind, random(), random())
    }
    for (let row = 0; row < 4; row++) {
      const s = g.entry + 8 * row
      const a = course.height(g.x - g.halfWidth, s),
        b = course.height(g.x + g.halfWidth, s)
      const height = (t) => a + (b - a) * t + 4.3 - 3.8 * t * (1 - t)
      for (let i = 0; i < 12; i++) {
        const u = i / 12,
          v = (i + 1) / 12,
          x = g.x + (v + u - 1) * g.halfWidth
        const rise = height(v) - height(u),
          span = g.halfWidth / 6
        const y = (height(v) + height(u)) / 2
        box(0x143238, x, y, s, Math.hypot(span, rise) + 0.01, 0.044, 0.044, 0, 0, Math.atan2(rise, span))
        box(0x373128, x, y - 0.075, s, 0.09, 0.15, 0.09)
        dot(x, y - 0.2, s, row, i % 3 === 0 ? 1 : 0)
      }
      for (const dir of [-1, 1]) {
        const x = g.x + dir * g.halfWidth,
          y = dir < 0 ? a : b
        if (row === 0 || row === 3) {
          // Ribbon markers low on the trunk, visible under the low boughs.
          box(0x6d4534, x, y + 1.88, s - 0.6, 0.32, 0.39, 1.2)
          box(0x008890, x, y + 1.88, s - 1.2, 1.65, 1.68, 0.16)
          for (const side of [-1, 1])
            box(0xfff4da, x + side * 0.26, y + 1.94, s - 1.3, 0.86, 0.28, 0.04, 0, 0, -side * 0.75)
        }
        if (still) continue
        for (let i = 0; i < (mobile ? 20 : 44); i++)
          dot(x - dir * (1.45 + random() * 1.45), y + 2 + random() * 2.1, s + random() * 2 - 1, row, dir * 2)
      }
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
    geo.setAttribute('seed', new T.Float32BufferAttribute(seeds, 4))
    const ages = new Float32Array(4)
    const material = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ages: { value: ages }, clock: { value: 0 } },
      vertexShader: `
        attribute vec4 seed;
        uniform float ages[4], clock;
        varying vec4 tint;
        varying float lamp;
        void main() {
          float age = ages[int(seed.x)];
          vec3 p = position;
          float size;
          lamp = float(abs(seed.y) < 1.5);
          if (lamp > .5) {
            float wave = 1.-smoothstep(.02,.29,abs(age+.14));
            float glow = .87+.13*sin(clock*3.+seed.z*6.) + .8*wave;
            vec3 base = mix(vec3(1.,.52,.12),vec3(.08,.98,.88),seed.y);
            tint = vec4(mix(base,vec3(1.,.84,.37),wave)*glow,1.);
            size = 1.17*glow;
          } else {
            float t = age + .22 - seed.w*.17;
            float opacity = smoothstep(0.,.07,t)*(1.-smoothstep(.34,.76,t));
            p.x -= seed.y * t * (.5+seed.z);
            p.y += t*(1.8*seed.z-6.*t);
            p.z -= t*(1.+4.*seed.w);
            tint = vec4(vec3(.89,.96,1.), opacity*.82);
            size = (.044 + seed.z*seed.z*.19)*opacity;
          }
          gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.);
          gl_PointSize = clamp(500.*size/max(.5,gl_Position.w),1.,lamp>.5 ? 116. : 18.);
        }`,
      fragmentShader: `
        varying vec4 tint;
        varying float lamp;
        void main(){
          float d = length(gl_PointCoord-.5)*2.;
          if(d>1.) discard;
          float core = 1.-smoothstep(.12,.26,d);
          float halo = pow(1.-d,2.);
          float alpha = mix(1.-smoothstep(.25,1.,d),.64*halo+.8*core,lamp);
          gl_FragColor = vec4(tint.rgb + lamp*core*vec3(.78,.56,.28),min(1.,tint.a*alpha));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
    const lights = new T.Points(geo, material)
    root.add(lights)
    return { g, lights, ages }
  })
  return (s, seconds, riders) => {
    for (const { g, lights, ages } of groves) {
      lights.visible = s > g.start - 45 && s < g.exit + 42
      if (!lights.visible) continue
      lights.material.uniforms.clock.value = still ? 0 : seconds
      ages.fill(2)
      if (still) continue
      // Evaluate directly from race positions so spectator views, replays
      // and both halves of split screen can draw in any order.
      for (const r of riders) {
        if (r.dnf || r.fall || r.v < 8 || Math.abs(r.x - g.x) > 5) continue
        for (let i = 0; i < 4; i++) {
          const elapsed = (r.s - g.entry - 8 * i) / r.v
          if (Math.abs(elapsed) < Math.abs(ages[i])) ages[i] = elapsed
        }
      }
    }
  }
}
