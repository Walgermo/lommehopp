// Multiple scattered light in powder. The glaze returns a much tighter
// reflected lobe. Suppress sun flashes in the shadow of the ski or trees.
vec3 V=normalize(cameraPosition-wp);
vec3 N=inverseTransformDirection(normal,viewMatrix);
float sunlit=smoothstep(.015,.27,reflectedLight.directDiffuse.g);
vec3 reflected=reflect(-V,N);
float glint=max(.0,dot(reflected,daylight));
float grazing=pow(1.-clamp(dot(N,V),0.,1.),3.);
outgoingLight+=vec3(.13,.237,.31)*swept*(grazing+faces*.16)*(1.-night*.72);
// The cut face takes a narrower highlight than the loose powder above it.
float burnished=compact*smoothstep(.01,.22,abs(wall))*(1.-swept);
float powder=clamp(fluff+rim,0.,1.)*(1.-compact)*(1.-swept);
float backlight=clamp(.5-.5*dot(V,daylight),0.,1.);
outgoingLight+=vec3(.11,.12,.14)*powder*backlight*backlight*sunlit*(1.-.85*night);
outgoingLight+=sunlit*vec3(1.,.91,.748)*(.08+.48*swept+.18*burnished)*pow(glint,26.+swept*63.+burnished*50.-powder*14.);
outgoingLight+=vec3(.038,.060,.112)*(1.-sunlit)*(.53+.52*wind);
if(night>.5)outgoingLight-=vec3(.038,.060,.112)*(1.-sunlit)*(.53+.52*wind)*.83;
vec3 high=max(outgoingLight-.69,vec3(0.));
outgoingLight=min(outgoingLight,vec3(.69))+.289*(1.-exp(-high/.32));
// Crystals are fixed to the bed. Individual facets brighten as the
// reflection direction changes, with an antialiased halo in closeup.
vec2 cell=R*p*54.;
float facet=hash12(cell);
vec2 spot=fract(cell)-.5;
float glitter=smoothstep(.934,.999,facet)*max(0.,1.-5.*dot(spot,spot));
glitter*=smoothstep(.4,1.,sin(facet*1023.+dot(V,vec3(29.,73.,46.))));
outgoingLight+=glitter*(.25+sunlit*.97)*(1.-night*.59)*fine*vec3(1.,.97,.87);
// Short-range diffusion in the porous bed, bluer through raised lips.
// Contact tint is modulated by actual ski pressure and the chosen rubber.
float spill=exp(-across*across*2.72-along*along*1.12)*contactPoint.w;
outgoingLight+=bounceTint*spill*(.034+.063*sunlit)*(1.-.78*night);
outgoingLight+=vec3(.042,.125,.22)*(bankLight+grazing*.25+rut*.09)*(1.-.8*night)*(1.-swept);
outgoingLight+=wet*sunlit*vec3(.73,.86,1.)*(.31*pow(glint,113.)+.08*grazing);
if(quality>1.5&&detail>.01){
  vec2 c=R*p*19.+vec2(.3,.8);
  float fleck=hash12(c);
  vec2 q=fract(c)-.5;
  float spark=smoothstep(.953,.998,fleck)*exp(-dot(q,q)*28.);
  spark*=pow(abs(sin(fleck*138.+dot(V,vec3(12.,23.,17.)))),16.);
  outgoingLight+=vec3(.85,.96,1.)*spark*detail*(.28+sunlit*1.7)*(1.-.48*night);
}

// Use the shadowed direct light so sun breaks follow the actual canopy.
outgoingLight*=mix(vec3(1.),mix(vec3(.85,.94,1.05),vec3(1.065,1.,.918),sunlit),isWild*(1.-night));
// The sunlit snow is almost white after the highlight rolloff. Apply the
// cavity shadow here so packed snow retains its relief even in full sun.
outgoingLight*=1.-vec3(.56,.42,.28)*compact-.48*wall*sunlit+.12*rim;
