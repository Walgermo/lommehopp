// Height-bounded inversion after glsl-studies terrain 51 (MIT).
// Intersect a thin layer along the sightline, truncating the column at
// the visible surface. Identical coordinates keep mist continuous over water.
vec3 valleyMist(vec3 color, vec3 p, float time) {
  if (p.y > -118.) return color;
  float t = min(1., -211./p.y);
  vec2 point = p.xz*t;
  vec2 q = point + vec2(-1.3,.25)*time;
  float shear = valueNoise(q*.004);
  q.y += 144.*(shear-.5) + .18*q.x;
  float bank = fb3(q*vec2(.0048,.0026));
  float ripple = fb3(q*vec2(.024,.015));
  float lid = -209. + 100.*(bank-.5) + 32.*(ripple-.5);
  float contact = smoothstep(-33.,54.,lid-p.y);
  float pooling = smoothstep(490.,1480.,length(point));
  float coverage = smoothstep(.38,.86,bank+.21*(ripple-.5)+weather.x*.12);
  float alpha = contact*coverage*pooling*(.42+.31*weather.x);
  vec3 light = mix(vec3(.76,.85,.96),vec3(.15,.22,.36),night);
  light += vec3(.19,.058,-.03)*max(weather.y,0.);
  return mix(color,light*(.92+.16*ripple),alpha);
}
