// Old paired grooves drift in and out of windblown snow. Qualify by
// screen footprint before sampling to avoid a flickering line at speed.
vec2 oldTracks(vec2 p, float footprint, float drift) {
  if (footprint >= .12) return vec2(0.);
  float sweep = 2.7*sin(p.y*.091) + 1.45*sin(p.y*.157+1.8);
  float lane = floor((p.x-sweep)/8. + .5);
  float x = p.x - sweep - 8.*lane - 1.64*sin(lane*2.6+p.y*.074);
  float d = abs(x) - .226;
  if (abs(d) > .23) return vec2(0.);
  float fade = (1.-smoothstep(.035,.12,footprint))*smoothstep(8.,24.,-p.y);
  float exposed = smoothstep(.29,.75,valueNoise(p*vec2(.39,.18))+.35*(drift-.5));
  float cut = 1.-smoothstep(.034,.102+footprint,abs(d));
  float lip = 1.-smoothstep(.0,.07+footprint,abs(abs(d)-.117));
  return fade*exposed*vec2(cut-.42*lip, sign(x*d)*cut*(1.-cut)*.9);
}
