import * as T from 'three'
import noise from '../noise.glsl?raw'

// Local coordinates travel with the rollers and reels. Filter fine fibres
// before they shrink to less than a pixel in either viewport.
export function latheFinish(mat) {
  mat.onBeforeCompile = (shader) => {
    const vary = 'varying vec3 lathe; varying vec2 scaleXY;\n'
    shader.vertexShader =
      vary +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      lathe=position;
      scaleXY=vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz));`,
      )
    shader.fragmentShader =
      noise +
      vary +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      float thread=lathe.y*6.+lathe.x*.57;
      float resolve=1.-smoothstep(.17,.78,fwidth(thread));
      if(scaleXY.x>1.1 && scaleXY.y<.22 && scaleXY.y>.14){
        float fibre=sin(6.283*thread+sin(7.*lathe.z)*.57);
        diffuseColor.rgb*=1.-.26*resolve*fibre*fibre;
      }else if(diffuseColor.r>.52 && diffuseColor.g>.21 && diffuseColor.b>.045){
        vec2 p=vec2(length(lathe.xz-vec2(.14,.05)),lathe.y)*scaleXY;
        p.x+=.045*valueNoise(lathe.xz*4.);
        float grain=valueNoise(p*vec2(47.,2.4));
        diffuseColor.rgb*=.8+.26*grain+.087*sin(p.x*123.)*resolve;
      }`,
      )
  }
}

// A narrow reflected spruce line separates the cold sky and bright snow.
// No extra environment capture or texture fetches on each metal part.
export function metalFinish(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader =
      noise +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      vec3 rayWorld=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);
      float edge=1.-saturate(dot(normal,geometryViewDir));
      float skyLine=rayWorld.y-.13*valueNoise(rayWorld.xz*17.);
      vec3 reflection=mix(vec3(.82,.88,1.),vec3(.04,.08,.12),smoothstep(-.32,.02,skyLine));
      reflection=mix(reflection,vec3(.48,.66,.94),smoothstep(.05,.36,skyLine));
      float steel=step(.24,diffuseColor.b);
      outgoingLight=mix(outgoingLight,reflection,.018+.19*steel+.38*pow4(edge));
      #include <opaque_fragment>`,
      )
  }
}

// Two translucent wisps share a billboard and a single simulation clock.
export function steam(root, course) {
  const mug = course.obstacles.find((o) => o.type === 'mug')
  if (!mug || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const { x, s, h } = mug
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { time: { value: 0 } },
    vertexShader: `varying vec2 coord;
      void main(){
        coord=uv;
        vec4 centre=modelViewMatrix*vec4(0.,0.,0.,1.);
        gl_Position=projectionMatrix*(centre+vec4(position.xy,0.,0.));
      }`,
    fragmentShader: `uniform float time; varying vec2 coord;
      void main(){
        float y=coord.y;
        float phase=9.*y-time*3.;
        float x=coord.x-.42-.17*y*y;
        float ribbon=x-.067*sin(phase);
        float veil=x+.14*cos(phase*.7);
        float mask=exp(-48.*veil*veil)+exp(-120.*ribbon*ribbon);
        float fade=smoothstep(0.,.11,y)*(1.-smoothstep(.16,1.,y));
        gl_FragColor=vec4(1.,.95,.89,.32*fade*mask);
        #include <colorspace_fragment>
      }`,
  })
  const plume = new T.Mesh(new T.PlaneGeometry(2.15, 2.56), mat)
  plume.position.set(x, course.height(x, s) + h + 1.26, -s)
  root.add(plume)
  return (focus, seconds) => {
    plume.visible = Math.abs(focus - s) < 47
    mat.uniforms.time.value = seconds
  }
}
