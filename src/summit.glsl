varying vec3 p;
varying vec3 nv;
uniform float layer;
uniform float seconds;
void main(){
  vec3 view=normalize(p);
  vec3 face=normalize(cross(dFdx(p),dFdy(p)));
  vec3 normal=normalize(mix(face*sign(face.y),nv*sign(nv.y),.76));
  vec2 uv=(p.xz+vec2(.41,1.1)*p.y)*.064;
  // Alpine Valley's folded sedimentary bedding, exposed on steeper faces.
  float grit=fb(uv*vec2(.86,.36));
  float cut=ridge(uv*.4+grit*.5);
  float bedding=p.y+.22*p.x+.11*p.z+grit*6.;
  vec2 planes=vec2(.10*(p.x+p.z),bedding*.58);
  vec3 n=valueNoiseD(R*planes+cut);
  float seams=smoothstep(.22,.73,n.x*.71+valueNoise(uv*5.)*.29);
  float slope=normal.y+(grit-.5)*.58+(cut-.69)*.34+seams*.17;
  float snow=smoothstep(.48,.67,slope+clamp(p.y*.00051,-.19,.09));
  normal=normalize(normal+(.22-.13*snow)*vec3(n.y,n.z,-.45*n.y));
  float beam=dot(normal,daylight);
  float side=smoothstep(-.18,.35,beam+grit*.36-.16);
  float sky=clamp(.39+.55*normal.y+.68*(grit-.47),.21,1.);
  vec3 stone=mix(vec3(.06,.126,.211),vec3(.572,.51,.46),.11+side*.63+seams*.26);
  vec3 frost=mix(vec3(.39,.542,.746)+grit*.12,vec3(1.08,1.006,.91),side);
  vec3 col=mix(stone,frost,snow)*(.78+.22*sky);
  if(layer>1.5)col=mix(vec3(.037,.113,.177)*(.66+grit),frost*.83,smoothstep(.67,.99,slope)*.77+grit*.19);
  if(night>.5)col*=mix(vec3(.125,.186,.305),vec3(.348,.499,.708),.74*side);
  float fog=heightFog(view,length(p),.000122,.0061);
  float inversion=smoothstep(.03,.29,-view.y+(.54-fb3(vec2(uv.x*.15-seconds*.024,p.y*.036)))*.17);
  #ifdef FJORD
    float mist = heightFog(view,length(p),.00018,.0043);
    float coast = smoothstep(230.,394.,-p.y);
    // Dark wet bedrock, streaks of snow in gullies and a patchy snowline.
    float snowline = smoothstep(-335.,-125.,p.y+83.*(grit-.54));
    col = mix(stone*(.51+.29*grit),col,snowline+.08*(1.-snowline)*seams);
    if(night>.5) col *= mix(vec3(.13,.22,.36),vec3(1.),snowline);
    col *= 1.-coast*.16;
    col=mix(col,airColor(view),min(.95,mist+.15*inversion*(1.-coast)));
  #else
    col=mix(col,airColor(view),min(.93,fog+.36*inversion));
  #endif
  col*=mix(vec3(1.),vec3(1.25,.87,.81),max(weather.y,0.)*side);
  col=mix(col,vec3(.771,.829,.895),weather.x*(.49+.46*weather.z));
  col*=mix(vec3(1.),vec3(.56,.55,.8),max(-weather.y,0.));
  gl_FragColor=vec4(col,1.);
 gl_FragColor=sRGBTransferEOTF(gl_FragColor);
 #include <colorspace_fragment>

}
