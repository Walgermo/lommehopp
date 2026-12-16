uniform vec3 bedOrigin;
uniform highp sampler2D bedMap;
vec2 imprintAt(vec2 xz){
  vec2 uv=(xz-bedOrigin.xy)*bedOrigin.z+vec2(.5/512.);
  // A scrolled edge can contain marks. Never stretch its final texel
  // across the rest of the slope through clamp-to-edge sampling.
  float border=min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y));
  if(border<=0.) return vec2(0.);
  return texture2D(bedMap,uv).rg*(.1275*smoothstep(0.,.025,border));
}
float bedRise(vec2 p){
  vec2 h=imprintAt(p);
  return h.y-h.x;
}
