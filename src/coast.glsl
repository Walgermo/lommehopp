// Alpine Valley / Glacial Trough (glsl-studies), with footprint filtering
// adapted from shader-skills noise.glsl. MIT, see NOTICE.txt.
varying vec3 p;
varying vec3 nv;
varying vec2 relief;
uniform float seconds;
uniform float layer;

void main() {
  vec3 view = normalize(p);
  vec3 normal = normalize(nv) * sign(nv.y);
  // Fractures follow steep diagonal planes. Suppress sub-pixel breakup
  // instead of turning distant outcrops into horizontal bands.
  vec2 uv = vec2(dot(p,vec3(.90,.29,.43)),dot(p,vec3(-.26,.65,.54)));
  vec2 fold = uv * vec2(.034,.013) + 6.1*layer;
  float warp = fb3(fold*.32);
  fold += vec2(2.3,-1.4)*(warp-.5);
  float width = max(length(dFdx(fold)),length(dFdy(fold)));
  vec3 seam = valueNoiseD(fold);
  float fine = mix(.5,fb3(R*fold*3.2),1.-smoothstep(.04,.32,width));
  // Split granite ledges cross the main thrust at an oblique angle.
  vec2 joint = vec2(.061*p.x-.042*p.z,.122*p.y+.054*p.x+.027*p.z);
  vec3 crack = valueNoiseD(joint + 2.9*fine + warp);
  float resolve = 1.-smoothstep(.1,.36,width);
  float crag = mix(.5,crack.x,resolve);
  float grit = .25*seam.x + .43*fine + .32*crag;
  float basin = relief.x-.5;
  float height = p.y + 394.;
  float line = smoothstep(8.,298.,height + 118.*basin + 158.*(warp-.52));
  float hold = .71*normal.y + .39*line + .34*basin + .85*(grit-.5)+.09*normal.x;
  float snow = smoothstep(.59,.69,hold) * smoothstep(3.,83.,height+32.*basin);
  // Wind-packed crest and shadowed ice lip (terrain 28). Only the
  // exposed high divide carries a continuous cap, never the shoreline.
  float cap = (1.-smoothstep(.008,.054,relief.y+.019*(warp-.5)))*smoothstep(195.,370.,height);
  snow = max(snow,cap);
  vec3 facets = vec3(seam.y,-.35*seam.x,seam.z) * (.29-.22*snow);
  facets += vec3(crack.y,crack.z,-.4*crack.y)*(.29-.19*snow)*resolve;
  vec3 n = normalize(normal + facets);
  float sun = smoothstep(-.08,.44,dot(n,daylight)-.52*basin+.12*(fine-.5));
  float face = clamp(.50+.43*n.y-.37*basin+.39*(grit-.5),.15,1.);
  vec3 shade = mix(vec3(.088,.154,.222),vec3(.29,.37,.46),face);
  vec3 stone = mix(shade,vec3(.59,.55,.52),sun*.59)*(.73+.5*grit);
  vec3 frost = mix(vec3(.40,.57,.78)*(.81+.33*face),vec3(1.09,1.035,.96),sun);
  frost += vec3(-.035,.05,.09)*cap*(1.-sun);
  // Patchy boreal belt below the snowline, scaled to the distant spurs.
  float tree = smoothstep(.57,.82,normal.y+.27*grit) * (1.-line);
  tree *= smoothstep(.32,.63,warp+.29*(fine-.5)+.35*(crag-.5))*smoothstep(1.,13.,height);
  stone = mix(stone,vec3(.044,.097,.111)*(.54+.9*crag),tree);
  vec3 col = mix(stone,frost,snow)*(.86+.18*face);
  float ledge = valueNoise(uv*.186+warp*3.);
  col *= 1.+(.25+.40*(1.-snow))*(ledge-.5)*(1.-smoothstep(.08,.26,width));
  col *= .69+.31*smoothstep(0.,18.,height);
  col *= mix(vec3(1.),vec3(1.26,.79,.66),max(weather.y,0.)*sun);
  if(night>.5) col *= mix(vec3(.12,.19,.34),vec3(.36,.51,.75),sun);
  // Light over the fjord gets progressively cooler through each layer.
  float fog = heightFog(view,length(p),.00015,.0036);
  col = mix(col,airColor(view),min(.94,fog + .029*(2.-layer)));
  col = valleyMist(col,p,seconds);
  col = mix(col,vec3(.771,.829,.895),weather.x*(.49+.46*weather.z));
  col *= mix(vec3(1.),vec3(.56,.55,.8),max(-weather.y,0.));
  gl_FragColor = sRGBTransferEOTF(vec4(col,1.));
  #include <colorspace_fragment>
}
