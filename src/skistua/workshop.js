import * as T from 'three'

// Match the shift-free Blender camera, including its landscape sensor fit.
const aspect = 2760 / 1227,
  fov = (2 * Math.atan(18 / 34.7 / aspect) * 180) / Math.PI
const pi = Math.PI
const stageZ = 0.271

function surface(w, h) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d'),
    map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  return { ctx, map }
}
function material(color, roughness, metalness) {
  return new T.MeshStandardMaterial({ color, roughness, metalness })
}
function place(parent, geometry, mat, x, y, z) {
  const obj = new T.Mesh(geometry, mat)
  obj.position.set(x, y, z)
  parent.add(obj)
  return obj
}
function lathe(parent, profile, mat) {
  const points = profile.map(([r, y]) => new T.Vector2(r, y))
  return place(parent, new T.LatheGeometry(points, 96), mat, 0, 0, 0)
}
function brassPlate(scene, root) {
  const brass = material(0xe5a24a, 0.34, 0.79),
    rim = material(0x24303b, 0.3, 0.58)
  const { ctx: c, map } = surface(1024, 1024)
  c.fillStyle = '#263442'
  c.fillRect(0, 0, 1024, 1024)
  let n = 9982
  for (let i = 0; i < 45000; i++) {
    n = (n * 16807) % 2147483647
    c.fillStyle = i % 2 ? '#02051136' : '#cbc4ae15'
    c.fillRect(n % 1024, (n >> 11) % 1024, 1.8, 1)
  }
  c.translate(512, 512)
  c.strokeStyle = '#e1b369'
  c.lineWidth = 2
  c.beginPath()
  c.arc(0, 0, 488, 0, pi * 2)
  c.stroke()
  for (let i = 0; i < 120; i++) {
    c.fillStyle = i % 5 ? '#ae9472' : '#fbc977'
    c.fillRect(-1, 493, 2, i % 5 ? 6 : 13)
    c.rotate(pi / 60)
  }
  map.anisotropy = 4
  const plate = place(
    root,
    new T.CircleGeometry(0.262, 144),
    new T.MeshStandardMaterial({ map, roughness: 0.73, metalness: 0.15 }),
    0,
    0.03294,
    0,
  )
  plate.rotation.x = -pi / 2
  plate.receiveShadow = true
  lathe(
    scene,
    [
      [0.261, 0.021],
      [0.266, 0.025],
      [0.266, 0.028],
      [0.263, 0.032],
      [0.261, 0.0326],
    ],
    brass,
  )
  // Fixed tilted bezel sits in front of the revolving dial, clear of both ski tips.
  const frame = new T.Group()
  frame.position.set(0, 0.019, stageZ)
  frame.rotation.x = 1.03
  scene.add(frame)
  const base = lathe(
    frame,
    [
      [0.03, -0.029],
      [0.036, -0.012],
      [0.036, -0.003],
      [0.034, 0],
      [0, 0],
    ],
    rim,
  )
  base.castShadow = true
  lathe(
    frame,
    [
      [0.034, -0.004],
      [0.035, -0.003],
      [0.035, 0],
      [0.033, 0.002],
      [0.03, 0.002],
      [0.028, 0],
      [0.028, -0.003],
    ],
    brass,
  )
  const key = new T.Group()
  frame.add(key)
  const button = material(0xc72d0d, 0.25, 0.32)
  lathe(
    key,
    [
      [0.026, -0.007],
      [0.026, 0.002],
      [0.025, 0.004],
      [0.023, 0.005],
      [0, 0.005],
    ],
    button,
  )
  const ink = new T.MeshBasicMaterial({ color: 0xfff8dc, toneMapped: false })
  const bars = [-0.006, 0.006].map((x) =>
    place(key, new T.BoxGeometry(0.005, 0.001, 0.02), ink, x, 0.0054, 0),
  )
  const play = new T.Shape()
  play.moveTo(-0.007, -0.011)
  play.lineTo(0.012, 0)
  play.lineTo(-0.007, 0.011)
  const triangle = place(key, new T.ShapeGeometry(play), ink, 0, 0.0055, 0)
  triangle.rotation.x = -pi / 2
  const led = place(
    frame,
    new T.SphereGeometry(0.0022, 12, 8),
    new T.MeshBasicMaterial({ color: 0xffc45b, toneMapped: false }),
    0,
    0.002,
    -0.031,
  )
  const contact = surface(128, 128)
  const shadow = contact.ctx.createRadialGradient(64, 64, 2, 64, 64, 64)
  shadow.addColorStop(0, '#160700d0')
  shadow.addColorStop(1, '#16070000')
  contact.ctx.fillStyle = shadow
  contact.ctx.fillRect(0, 0, 128, 128)
  const foot = place(
    scene,
    new T.PlaneGeometry(0.139, 0.11),
    new T.MeshBasicMaterial({ map: contact.map, transparent: true, depthWrite: false }),
    0,
    -0.026,
    0.235,
  )
  foot.rotation.x = -0.26
  return {
    frame,
    update(spin, pressed, dt) {
      key.position.y = T.MathUtils.damp(key.position.y, pressed ? -0.0045 : 0.001, 40, dt)
      bars.forEach((b) => (b.visible = spin))
      triangle.visible = !spin
      button.color.set(spin ? 0xd83412 : 0x146755)
      led.material.color.set(spin ? 0xffcc61 : 0x8df3c5)
    },
  }
}
function atmosphere(scene, time, light, canvas) {
  const loader = new T.TextureLoader()
  const layer = (name) => {
    const t = loader.load(canvas.dataset[name])
    t.colorSpace = T.SRGBColorSpace
    return { value: t }
  }
  const wall = place(
    scene,
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms: {
        warm: layer('warm'),
        cool: layer('cool'),
        light,
        scale: { value: new T.Vector2(1, 1) },
        shift: { value: new T.Vector2() },
      },
      depthTest: false,
      depthWrite: false,
      vertexShader: `varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader: `varying vec2 v;uniform sampler2D warm,cool;uniform float light;uniform vec2 shift,scale;
    void main(){
     vec2 p=(v-shift)*scale+.5;
     vec3 col=mix(texture2D(cool,p).rgb,texture2D(warm,p).rgb,light);
     col*=1.-smoothstep(.47,.64,abs(p.x-.5));
     gl_FragColor=vec4(col,1.);
     #include <colorspace_fragment>
    }`,
    }),
    0,
    0,
    0,
  )
  wall.renderOrder = -100
  wall.frustumCulled = false
  // Animate flakes in the glass plane, clipped against the timber mullions.
  const vert = `varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`
  const effect = (width, height, x, y, z, shader) =>
    place(
      scene,
      new T.PlaneGeometry(width, height),
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { time, light },
        vertexShader: vert,
        fragmentShader:
          `
    uniform float time,light;varying vec2 v;
    float hash(vec2 p){vec3 q=fract(p.xyx*vec3(.1031,.11369,.13787));q+=dot(q,q.yzx+19.19);return fract((q.x+q.y)*q.z);}
    ` + shader,
      }),
      x,
      y,
      z,
    )
  effect(
    1.1,
    0.95,
    -0.38,
    0.475,
    -0.962,
    `
 float layer(vec2 p,float scale,float speed){
   p.y+=speed*time;
   p.x+=.02*sin(time*.51+p.y*4.)+speed*.17*time;
   vec2 g=p*scale,cell=floor(g);
   float seed=hash(cell);
   vec2 f=fract(g)-vec2(.18+.64*seed,.2+.6*hash(cell+16.));
   f.x+=.095*sin(time*.64+25.*seed);
   return (1.-smoothstep(.005,.046+.065*seed,length(f)))*(.21+.64*seed);
 }
 void main(){
   vec2 p=v*vec2(1.10,.95);

   float mask=smoothstep(.018,.032,min(min(abs(p.y-.42),abs(p.y-.86)),min(abs(p.x-.34),abs(p.x-.726))));
   mask*=smoothstep(.038,.065,min(p.x,1.1-p.x))*smoothstep(.01,.07,p.y);
   float a=layer(p,22.,.042)*.65+layer(p+2.,14.,.066)*.8+layer(p+3.,8.,.105);
   gl_FragColor=vec4(.94,.97,1.,min(a*mask,.95));
 }`,
  )
  // GLSL Studies, volumes 02: expanding column and entrained filaments.
  // Fold the advected field into two thin sheets rather than marching a volume.
  effect(
    0.2,
    0.225,
    -0.312,
    0.201,
    -0.16,
    `
 float noise(vec2 p){
   vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
   return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
 }
 float wisp(vec2 p,float phase){
   float h=p.y;
   vec2 q=vec2(p.x*4.+phase,h*3.-time*.7);
   float roll=noise(q+phase)-.5;
   float warp=noise(q*2.+roll*1.7)-.5;
   float x=p.x+(.028+.22*h)*sin(h*8.-time*1.12+phase)+(.08+.33*h)*(roll+.45*warp);
   float width=.034+.16*h;
   float plume=exp(-x*x/(width*width));
   float ribbon=1.-smoothstep(.005,.05+.09*h,abs(x+.065*warp));
   return (.48*plume+.52*ribbon)*(.34+noise(q*3.+warp));
 }
 void main(){
   vec2 p=v-vec2(.5,0.);
   float a=wisp(p-vec2(.057,0.),.44)+.72*wisp(p+vec2(.07,0.),4.52);
   a*=smoothstep(0.,.072,v.y)*(1.-smoothstep(.08,.98,v.y))*(1.-smoothstep(.3,.49,abs(p.x)));
   gl_FragColor=vec4(1.,.964,.917,a*(.43+.1*light));
 }`,
  )
  return wall.material.uniforms
}
export function workshop(canvas, control) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false })
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.04
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(fov, 1, 0.06, 7)
  camera.position.set(0, 0.515, 1.48)
  camera.lookAt(0, 0.125, 0)
  camera.updateMatrixWorld()
  const root = new T.Group(),
    rig = new T.Group()
  root.add(rig)
  scene.add(root)
  rig.scale.setScalar(0.176)
  rig.position.set(0, 0.033, 0.0466)
  const time = { value: 0 },
    light = { value: 1 }
  const scope = canvas.getRootNode()
  const bg = atmosphere(scene, time, light, scope.getElementById('studioMaps')),
    switcher = brassPlate(scene, root)
  const { ctx, map } = surface(1024, 512)
  ctx.fillStyle = '#473526'
  ctx.fillRect(0, 0, 1024, 512)
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = ['#c1e1ff', '#ffe3bf', '#9ccfff', '#ffd0aa'][i]
    ctx.fillRect(58 + i * 256, 94, 122, 151)
    ctx.clearRect(115 + i * 256, 94, 6, 151)
    ctx.clearRect(58 + i * 256, 159, 122, 7)
  }
  map.mapping = T.EquirectangularReflectionMapping
  scene.environment = map
  scene.environmentIntensity = 0.72
  const lamp = new T.DirectionalLight(0xffc480, 2.7),
    sky = new T.DirectionalLight(0xc7deff, 2.25)
  lamp.position.set(0.34, 0.54, -0.27)
  sky.position.set(-0.51, 0.67, -0.53)
  scene.add(new T.HemisphereLight(0xfff4ed, 0xebae7d, 1.52), lamp, sky)
  const fill = new T.DirectionalLight(0xfff6ef, 1.1)
  fill.position.set(-1, 1, 3)
  scene.add(fill)
  lamp.castShadow = true
  Object.assign(lamp.shadow.camera, {
    near: 0.12,
    far: 1.32,
    left: -0.37,
    right: 0.37,
    bottom: -0.37,
    top: 0.37,
  })
  lamp.shadow.mapSize.set(1024, 1024)
  lamp.shadow.normalBias = 0.00055
  lamp.shadow.bias = -0.00015
  lamp.shadow.radius = 3
  const contact = surface(128, 512)
  contact.ctx.translate(64, 256)
  contact.ctx.scale(47, 252)
  const g = contact.ctx.createRadialGradient(0, 0, 0.25, 0, 0, 1)
  g.addColorStop(0, '#100905b5')
  g.addColorStop(1, '#10090500')
  contact.ctx.fillStyle = g
  contact.ctx.fillRect(-1, -1, 2, 2)
  const shade = place(
    root,
    new T.PlaneGeometry(0.155, 0.535),
    new T.MeshBasicMaterial({ transparent: true, map: contact.map, depthWrite: false }),
    0,
    0.03305,
    0.014,
  )
  shade.rotation.x = -pi / 2
  let view,
    magnification = 1
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    const cx = scope.querySelector('.spin').offsetLeft
    const scale = Math.max(1, (0.365 * h) / cx)
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.8, Math.sqrt(2900000 / (w * h))))
    renderer.setSize(w, h, false)
    view = { w, h, cx, scale }
    project(magnification)
  }
  function project(requested) {
    magnification = requested
    const { w, h, cx, scale } = view
    // Short touch viewports have controls above and below the skier.
    // Reframe the helmet and boots together as the camera moves closer.
    const zoom = 1 + (requested - 1) * T.MathUtils.clamp((h - 145) / 300, 0.38, 1)
    const cy = 0.5 + (requested - 1) * 0.075
    camera.zoom = zoom
    camera.setViewOffset(w * scale, h * scale, (w * scale) / 2 - cx, h * (scale / 2 - cy), w, h)
    bg.shift.value.set(cx / w, 1 - cy)
    bg.scale.value.set(((w / (h * aspect)) * scale) / zoom, scale / zoom)
    const key = switcher.frame.position.clone().project(camera)
    const top = (1 - key.y) * h * 0.5
    const size = Math.max(44, (h * 0.09 * zoom) / scale)
    // When the physical button leaves the frame, keep rotation accessible.
    const floating = top + size / 2 > h * 0.95 - 44 && zoom > 1.01
    control.toggleAttribute('data-floating', floating)
    if (floating) {
      control.removeAttribute('style')
      return
    }
    control.style.left = cx + 'px'
    control.style.top = top + 'px'
    control.style.width = control.style.height = size + 'px'
  }
  new ResizeObserver(resize).observe(canvas)
  resize()
  let oldAngle
  function render(dt, angle, spin, pressed, lit, clock, dirty, zoom) {
    if (view && magnification !== zoom) project(zoom)
    time.value = clock
    const glow = 0.977 + 0.013 * Math.sin(clock * 0.72) + 0.01 * Math.sin(clock * 1.32)
    light.value = T.MathUtils.damp(light.value, lit ? glow : 0, 6, dt)
    lamp.intensity = 0.12 + light.value * 2.62
    sky.intensity = 3.65 - 1.56 * light.value
    root.rotation.y = angle
    switcher.update(spin, pressed, dt)
    shade.material.opacity = Math.max(0.08, 1 - Math.abs(rig.children[0]?.position.y || 0) * 6)
    lamp.shadow.autoUpdate = false
    lamp.shadow.needsUpdate = dirty || angle !== oldAngle
    oldAngle = angle
    renderer.render(scene, camera)
  }
  return { rig, render, renderer }
}
