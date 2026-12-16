// Air/water Fresnel and wave filtering after shader-skills glsl/water.
// Moving slope fields after glsl-studies example-alpine-valley (MIT).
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

float azimuth(vec3 ray,float width) {
  float a = atan(ray.x,-ray.z)/3.6 + .5;
  return (a*(width-1.)+.5)/width;
}

void main() {
  vec3 ray = normalize(p);
  vec2 size = vec2(textureSize(mirrored,0));
  vec2 coast = texture2D(mirrored,vec2(azimuth(ray,size.x),.5/size.y)).rg;
  float shore = dot(coast,vec2(256.,1.))*(255./16.) - length(p.xz);
  float openWater = shore < 0. ? 1. : smoothstep(0.,77.,shore);
  vec2 footprint = max(abs(dFdx(p.xz)),abs(dFdy(p.xz)));
  // Long gusts crossing the inlet break up the two scales of capillary waves.
  float gust = valueNoise(p.xz*vec2(.007,.016) - seconds*vec2(.023,.034));
  vec2 chop = vec2(.036,.167), swell = vec2(.014,.049);
  vec2 tilt = vec2(.006,.014)*valueNoiseD(p.xz*chop + seconds*vec2(.13,-.27) + gust).yz
                * (1.-smoothstep(.18,.65,length(footprint*chop)));
  tilt += vec2(.005,.008)*valueNoiseD(p.xz*swell + seconds*vec2(-.058,.086)).yz
                * (1.-smoothstep(.14,.59,length(footprint*swell)));
  tilt *= (.6+.95*gust)*(.45+.55*openWater);
  vec3 normal = normalize(vec3(tilt.x,1.,tilt.y));
  vec3 r = reflect(ray,normal);

  // Only the reflected direction moves. The preprojected faces receive
  // the same sun or moon as the actual ridges without a second render.
  float elevation = asin(clamp(r.y,0.,1.));
  vec2 uv = vec2(azimuth(r,size.x), (max(1.,elevation*(size.y-1.)+1.)+.5)/size.y);
  vec4 hit = texture2D(mirrored,uv);
  vec2 side = vec2(.58/size.x,1.4/size.y);
  hit = .5*hit+.25*(texture2D(mirrored,uv-side)+texture2D(mirrored,uv+side));
  vec3 terrain = hit.rgb/max(hit.a,.001);
  vec2 xz = terrain.rg*2.-1.;
  vec3 face = vec3(xz.x,sqrt(max(0.,1.-dot(xz,xz))),xz.y);
  float light = smoothstep(-.08,.44,dot(face,daylight));
  vec3 rock = mix(vec3(.12,.19,.25),vec3(.46,.46,.45),light);
  vec3 snow = mix(vec3(.42,.54,.74),vec3(1.,.97,.92),light);
  vec3 land = mix(rock,snow,terrain.b)*mix(vec3(1.),vec3(.24,.35,.54),night);
  land *= mix(vec3(1.),vec3(1.26,.79,.66),max(weather.y,0.)*light);
  vec3 sky = skyGrade(airColor(r),r,weather.x);
  vec3 reflection = mix(sky,land,hit.a);
  float sun = pow(max(dot(r,daylight),0.),690.);
  reflection += mix(vec3(1.,.86,.63),vec3(.24,.34,.52),night)*sun*(1.-weather.x)*(1.-hit.a);
  vec3 deep = mix(vec3(.028,.215,.286),vec3(.012,.054,.092),night);
  deep *= (.66+.34*openWater)*(.91+.18*gust);
  float f = waterReflectance(clamp(-dot(ray,normal),0.,1.));
  vec3 col = sqrt(mix(deep*deep,reflection*reflection,f));
  // Winter shoreline only. Broken teal ice and a dusty windward lip
  // after glsl-studies terrain 29 Spruce Ice Lake and 30 Pressure Ice.
  float cold = max(night,weather.x);
  if (cold > 0. && shore >= 0. && shore < 72.) {
    vec2 iceUV = R*p.xz*.036;
    float raft = fb3(iceUV*.55);
    float rime = valueNoise(iceUV*2.7);
    float rim = 1.-smoothstep(.12,.62,shore/66. + .39 - raft);
    float frost = smoothstep(.49,.72,.7*raft+.3*rime);
    vec3 ice = mix(vec3(.17,.40,.49),vec3(.80,.88,.95),frost);
    ice *= mix(vec3(1.),vec3(.16,.25,.38),night);
    col = mix(col,ice,.8*rim*cold);
  }
  float fog = heightFog(ray,length(p),.00015,.0036);
  col = mix(col,airColor(ray),min(.94,fog));
  col = valleyMist(col,p,seconds);
  col = mix(col,vec3(.771,.829,.895),weather.x*(.49+.46*weather.z));
  col *= mix(vec3(1.),vec3(.56,.55,.8),max(-weather.y,0.));
  gl_FragColor = sRGBTransferEOTF(vec4(col,1.));
  #include <colorspace_fragment>
}
