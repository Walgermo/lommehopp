import * as T from 'three/webgpu'
import { reflectToy } from '../toy-reflection.js'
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

// The rider already captures the sky. Reuse it on fixed scenery, with the
// world's snow normal rather than the one following each player's skis.
export function metalFinish(mat, sky, grade) {
  const slope = grade == null ? null : new T.Vector3(0, 1, grade).normalize()
  if (slope) mat.defines.SLICER = 1
  mat.onBeforeCompile = (shader) => {
    reflectToy(shader, sky)
    if (slope) shader.uniforms.snowNormal = { value: slope }
    const vary = 'varying vec2 brushing; varying float bare;\n'
    shader.vertexShader =
      vary +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         // Only the cool silver parts are bare. Preserve enamel and rail paint
         // in the same batches as the steel, including the cream coffee mug.
         #ifdef SLICER
           // The Blender mesh carries steel and oiled wood in one draw.
           bare=step(color.r,color.b);
           brushing=position.xz;
         #else
           bare=step(.22,instanceColor.b)*step(instanceColor.r,instanceColor.b);
           vec3 p=(instanceMatrix*vec4(position,1.)).xyz;
           brushing=vec2(p.x+p.y*.26,p.z);
         #endif`,
      )
    shader.fragmentShader =
      vary +
      noise +
      shader.fragmentShader.replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
         vec2 grain=brushing*vec2(96.,2.);
         float visibleGrain=1.-smoothstep(.22,.95,fwidth(grain.x));
         float streak=(valueNoise(grain)-.5)*visibleGrain;
         #ifdef SLICER
           // Longer fibres in the turned handle, finer lines in the blade.
           vec2 fibre=brushing*vec2(43.,1.9);
           fibre.x+=2.7*valueNoise(fibre*vec2(.12,.57));
           float grainWood=valueNoise(fibre)-.5;
           diffuseColor.rgb*=1.+(1.-bare)*.55*grainWood*(1.-smoothstep(.25,1.,fwidth(fibre.x)));
           diffuseColor.rgb*=1.+bare*.2*streak;
           roughnessFactor=mix(roughnessFactor,.24+.2*streak,bare);
           metalnessFactor=.9*bare;
         #else
           roughnessFactor=mix(roughnessFactor,.32+.19*streak,bare);
           metalnessFactor=mix(metalnessFactor,.77,bare);
         #endif`,
      )
  }
}

export function cabinGlass(sky) {
  const mat = new T.MeshStandardMaterial({
    color: 0x51617a,
    emissive: 0xff923e,
    emissiveIntensity: 0.47,
    roughness: 0.14,
  })
  mat.onBeforeCompile = (shader) => {
    reflectToy(shader, sky)
    const vary = 'varying vec2 pane;\n'
    shader.vertexShader =
      vary +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\npane=uv;')
    shader.fragmentShader =
      vary +
      noise +
      shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         vec2 edge=min(pane,1.-pane);
         float frost=1.-smoothstep(.01,.16,min(edge.x,edge.y)+.075*(valueNoise(pane*15.)-.5));
         frost*=1.-smoothstep(.07,.25,fwidth(pane.y));
         diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.62,.75,.87),.71*frost);
         roughnessFactor+=.58*frost;
         totalEmissiveRadiance*=1.-.72*frost;`,
      )
  }
  return mat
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
