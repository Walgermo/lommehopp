// Alpine Valley / Glacial Trough (glsl-studies), with footprint filtering
// adapted from shader-skills noise.glsl. MIT, see NOTICE.txt.
varying vec3 p;
varying vec3 nv;
varying vec2 relief;
uniform float seconds;
uniform sampler2D strata;

void main() {
  vec3 view = normalize(p);
  vec3 normal = normalize(nv) * sign(nv.y);
  // The ridges are fixed to the sky. Parameterize their faces by azimuth
  // and elevation so even near-vertical walls retain both texture axes.
  vec2 wall = vec2(atan(p.x,-p.z),atan(p.y,length(p.xz))) + 2.7;
  vec2 fold = wall * vec2(22.,13.);
  float warp = fb3(fold*.39);
  fold += vec2(1.5,-.9)*(warp-.5);
  float seam = valueNoise(fold);
  vec2 fault = wall + vec2(.014,.007)*(warp-.5)+vec2(.003,-.002)*(seam-.5);
  vec4 shelf = texture2D(strata,mat2(2.7,-3.6,1.1,7.4)*fault);
  vec4 cleft = texture2D(strata,mat2(8.,2.4,-3.,4.)*fault);
  // Broken strata cut across the folds. Tilt their strike between massifs.
  vec2 strataUV = mat2(6.,-3.,1.1,11.) * fault;
  strataUV.y += .24 * sin(7. * wall.x) + .025 * (shelf.x-.5) + .056*(seam-.5);
  vec4 beds = texture2D(strata,strataUV);
  float fine = shelf.x;
  float crag = cleft.x;
  float grit = .17*seam + .32*fine + .29*crag + .22*beds.x;
  float basin = relief.x-.5;
  float height = p.y + 394.;
  float line = smoothstep(8.,298.,height + 118.*basin + 158.*(warp-.52));
  float hold = .69*normal.y + .38*line + .36*basin + .72*(grit-.48)+.08*normal.x-.19*(shelf.z-.5)-.26*(beds.z-.5);
  // Keep fractured faces on the flanks below the smoother summit caps.
  float chute = texture2D(strata,mat2(4.6,1.5,-.73,1.5)*fault).x;
  hold -= smoothstep(110.,245.,height) * (1.-smoothstep(330.,470.,height))
          * (.067+.16*smoothstep(.4,.69,chute));
  float snow = smoothstep(.61,.685,hold) * smoothstep(26.,134.,height+52.*basin+145.*(grit-.48));
  // Wind-packed crest and shadowed ice lip (terrain 28). Only the
  // exposed high divide carries a continuous cap, never the shoreline.
  float cap = (1.-smoothstep(.008,.054,relief.y+.019*(warp-.5)))*smoothstep(195.,370.,height);
  snow = max(snow,cap);
  vec2 reliefSlope = shelf.yz + cleft.yz + .8*beds.yz - 1.4;
  vec3 tangent = normalize(vec3(-view.z,0.,view.x));
  vec3 facets = (tangent*reliefSlope.x+vec3(0.,reliefSlope.y,0.))*(1.48-1.07*snow);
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
  float ledge = .34*crag+.24*fine+.26*beds.x+.16*shelf.w;
  float occlusion = smoothstep(.14,.50,beds.x+.23*(shelf.x-.5));
  col *= mix(.77+.23*occlusion,1.,snow*.9);
  col *= 1.+(1.04-.68*snow)*(ledge-.48);
  col *= .69+.31*smoothstep(0.,18.,height);
  col *= mix(vec3(1.),vec3(1.26,.79,.66),max(weather.y,0.)*sun);
  if(night>.5) col *= mix(vec3(.12,.19,.34),vec3(.36,.51,.75),sun);
  // Light over the fjord gets progressively cooler through each layer.
  float fog = heightFog(view,length(p),.000149,.0028);
  col = mix(col,airColor(view),min(.94,fog + .014));
  col = valleyMist(col,p,seconds);
  col = mix(col,vec3(.771,.829,.895),weather.x*(.49+.46*weather.z));
  col *= mix(vec3(1.),vec3(.56,.55,.8),max(-weather.y,0.));
  gl_FragColor = sRGBTransferEOTF(vec4(col,1.));
  #include <colorspace_fragment>
}
