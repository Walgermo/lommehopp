// Air/water Fresnel and footprint filtering after shader-skills glsl/water.
// Two moving slope fields after glsl-studies example-alpine-valley (MIT).
varying vec3 p;
uniform float seconds;
uniform sampler2D mirrored;

float waterReflectance(float ci) {
  const float eta = 1.333;
  float ct = sqrt(1. - (1. - ci*ci)/(eta*eta));
  float rs = (ci - eta*ct)/(ci + eta*ct);
  float rp = (eta*ci - ct)/(eta*ci + ct);
  return .5*(rs*rs + rp*rp);
}

void main() {
  vec3 ray = normalize(p);
  vec2 footprint = max(abs(dFdx(p.xz)),abs(dFdy(p.xz)));
  vec2 chop = vec2(.022,.105), swell = vec2(.009,.031);
  vec2 tilt = .022*valueNoiseD(p.xz*chop + seconds*vec2(.18,-.29)).yz
                * (1.-smoothstep(.16,.56,length(footprint*chop)));
  tilt += .012*valueNoiseD(p.xz*swell + seconds*vec2(-.078,.056)).yz
                * (1.-smoothstep(.16,.56,length(footprint*swell)));
  vec3 normal = normalize(vec3(tilt.x,1.,tilt.y));
  vec3 r = reflect(ray,normal);

  // Polar horizon map, sampled between texel centres. The three bands share
  // the exact same folded terrain and azimuth as the visible mountain meshes.
  float count = float(textureSize(mirrored,0).x);
  float az = atan(r.x,-r.z)/3.6 + .5;
  vec2 uv = vec2((az*(count-1.)+.5)/count,.5);
  float slope = r.y/max(.001,length(r.xz));
  float spread = .028 + fwidth(slope);
  vec3 land = vec3(0.);
  for(int i=-2; i<=2; i++){
    vec3 heights = texture2D(mirrored,uv+vec2(.0028*float(i),0.)).rgb*(255./160.);
    land += .2*smoothstep(vec3(slope-spread),vec3(slope+spread),heights);
  }
  vec3 sky = airColor(r);
  vec3 reflection = sky*(1.-dot(land,vec3(.11,.19,.41)));
  float sun = pow(max(dot(r,daylight),0.),380.);
  reflection += vec3(1.,.86,.63)*sun*(1.-weather.x)*(1.-max(land.x,max(land.y,land.z)));
  vec3 deep = mix(vec3(.055,.29,.35),vec3(.014,.066,.105),night);
  float f = waterReflectance(clamp(-dot(ray,normal),0.,1.));
  vec3 col = sqrt(mix(deep*deep,reflection*reflection,f));
  float wind = valueNoise(p.xz*vec2(.008,.049) - vec2(.061,.11)*seconds);
  col *= 1. + (wind-.5)*.096*(1.-smoothstep(.26,.85,length(footprint*swell)));
  float fog = heightFog(ray,length(p),.00018,.0043);
  col = mix(col,airColor(ray),fog);
  col = mix(col,skyGrade(col,ray,weather.x),.54);
  col = mix(col,vec3(.771,.829,.895),.84*weather.x*weather.z);
  gl_FragColor = sRGBTransferEOTF(vec4(col,1.));
  #include <colorspace_fragment>
}
