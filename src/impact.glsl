uniform vec3 bedOrigin;
uniform highp sampler2D bedMap;
vec2 imprintAt(vec2 xz){
  vec2 uv=(xz-bedOrigin.xy)*bedOrigin.z+vec2(.5/512.);
  return texture2D(bedMap,uv).rg*.1275;
}
float bedRise(vec2 p){
  vec2 h=imprintAt(p);
  return h.y-h.x;
}
