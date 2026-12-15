// Single scattering along the view ray, after shader-skills volume.glsl.
// Integrate only to the first visible surface. Sample the actual shadow
// frustum so both tree silhouettes and the lamp's occluders affect the beam.
varying vec2 tex;
uniform sampler2D frame,deviceDepth,hollows;
uniform highp sampler2DShadow shadowDepth;
uniform mat4 inverseVP, shadowVP;
uniform vec3 origin,source,axis,weather,sunTint;
uniform vec2 resolution;
uniform float night,quality,windTime;
uniform vec3 bedCentre;
float phase(float mu,float g){
  float x=max(.001,1.+g*g-2.*g*mu);
  return (1.-g*g)*inversesqrt(x)/(12.56637*x);
}
void main(){
  float depth=texture2D(deviceDepth,tex).x;
  vec4 hit=inverseVP*vec4(tex*2.-1.,depth*2.-1.,1.);
  vec3 ray=hit.xyz/hit.w-origin;
  float farD=min(length(ray),night>.5?21.:38.);
  ray=normalize(ray);
  float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  int count=quality>1.5?18:9;
  float stride=farD/float(count);
  vec3 fog=vec3(0.);
  float tr=1.;
  float scatter=.0024+.002*weather.x;
  float alignment=phase(dot(ray,axis),.71);
  for(int i=0;i<18;i++){
    if(i==count)break;
    vec3 p=origin+ray*(float(i)+jitter)*stride;
    vec4 v=shadowVP*vec4(p,1.);
    vec3 uv=v.xyz/v.w;
    float lit=night>.5?0.:.68;
    if(v.w>.056&&all(lessThan(abs(uv-.5),vec3(.5))))lit=texture(shadowDepth,vec3(uv.xy,uv.z-.00005));
    float extinction=scatter;
    vec3 light=sunTint*(.32+3.7*alignment)*lit;
    if(night>.5){
      vec3 beamRay=p-source;
      float d2=max(.055,dot(beamRay,beamRay));
      beamRay*=inversesqrt(d2);
      float cone=smoothstep(.834,.988,dot(beamRay,axis));
      float mu=-dot(ray,beamRay);
      float hg=mix(phase(mu,-.44),phase(mu,.66),.73);
      light=vec3(1.,.902,.716)*min(8.,lit*cone*100.*hg/d2);
      extinction=.014;
    }
    // Wind advects two scales at different heights. Terrain hollows
    // hold dense cold air and turbulence strips powder off convex lips.
    vec4 bed=texture2D(hollows,(vec2(p.x,-p.z)-bedCentre.xz)/128.+.5);
    float gap=max(0.,p.y-(bedCentre.y+dot(bed.rg,vec2(256.,1.))-128.));
    vec2 adv=p.xz+windTime*vec2(2.6,-.77);
    float bank=valueNoise(.064*adv+.01*gap);
    float gust=.5+.5*sin(.82*windTime+dot(p.xz,vec2(.036,-.013)));
    float wisps=valueNoise(.21*adv+vec2(.32*windTime,.34*gap));
    float density=smoothstep(.37,.76,.71*bank+.29*wisps);
    float pool=(.12+.88*bed.b)*exp(-gap*.46)*(.016+.037*weather.x)*density;
    pool+=bed.a*exp(-gap*1.4)*gust*wisps*.023;
    pool+=.003*density*weather.x;
    vec3 fill=mix(vec3(.51,.68,.91),vec3(.038,.08,.17),max(night,-weather.y*.63));
    light=(light*extinction+pool*fill*(.74+.36*lit))/(extinction+pool);
    extinction+=pool;
    float stepT=exp(-stride*extinction);
    fog+=tr*(1.-stepT)*light;
    tr*=stepT;
  }
  vec3 bloom=vec3(0.);
  vec2 a=vec2(1.,0.);
  for(int i=0;i<10;i++){
    a=mat2(-.737,.676,-.676,-.737)*a;
    vec3 v=texture2D(frame,tex+a*(1.8+float(i)*1.37)/resolution).rgb;
    bloom+=min(vec3(2.),max(v-.81,vec3(0.)))*.018;
  }
  gl_FragColor=vec4(fog+bloom,tr);
}
