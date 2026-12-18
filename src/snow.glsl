// Wind crust, microrelief and scattered ice, in world coordinates. Filter
// slope details when a pixel covers several grains so motion stays quiet.
vec2 p=wp.xz; float dist=length(cameraPosition-wp);
float glass=vColor.r,fluff=vColor.g;
float footprint=max(length(dFdx(p)),length(dFdy(p)));
float wind=fb3(p*vec2(1.4,3.8)+vec2(.25,.6)*valueNoise(p*.7));
float drift=fb3(p*vec2(1.3,3.7)+wind*.81);
float detail=1.-smoothstep(.01,.085,footprint);
vec2 warped=p*vec2(.79,1.72)+.14*wind;
vec3 ripples=valueNoiseD(warped*vec2(1.6,5.3));
vec3 lumps=valueNoiseD(R*p*16.+wind);
vec3 grain=valueNoiseD(R*p*50.);
float fine=1.-smoothstep(.006,.024,footprint);
float blades=fb3(p*vec2(5.,.38));
float rough=1.-.76*glass;
vec2 gradient=(.032*ripples.yz+.054*lumps.yz*detail+.117*grain.yz*fine)*rough;
float dust=1.002-.16*wind-.095*blades+.108*(drift-.5)+
  detail*(.065*(lumps.x-.5)+.078*(ripples.x-.5))+.207*(grain.x-.5)*fine;
float swept=smoothstep(.28,.81,glass+(.46-drift)*.47);
float faces=valueNoise(R*p*vec2(22.,.94)+2.73*wind);
vec3 iceBed=mix(vec3(.402,.685,.851),vec3(.721,.85,.955),.32*faces+.68*blades);
vec3 albedo=mix(vec3(.94,.976,1.),iceBed,swept);
albedo*=1.-fluff*.15;
float rut=max(0.,vColor.b);
albedo*=1.-vColor.b*vec3(.88,.716,.54);
vec2 ski=p-contactPoint.xy;
float across=dot(ski,vec2(cos(contactPoint.z),sin(contactPoint.z)));
float along=dot(ski,vec2(-sin(contactPoint.z),cos(contactPoint.z)));
float occlusion=1.-.42*exp(-across*across*18.-along*along*1.9)*contactPoint.w;
dust*=occlusion;

if(isWild>.5 && swept<.95){
  vec2 old=oldTracks(p,footprint,drift)*(1.-swept)*(1.-.78*fluff);
  albedo*=1.-vec3(.28,.21,.13)*old.x;
  gradient.x+=old.y;
}
float compact=0.,rim=0.,wall=0.;
if(bedOrigin.z>0.){
  vec2 h=imprintAt(p);
  vec2 e=vec2(.046875,0.);
  vec2 gradientBed=vec2(bedRise(p+e.xy)-bedRise(p-e.xy),bedRise(p+e.yx)-bedRise(p-e.yx))/(2.*e.x);
  compact=1.-exp(-58.*h.x);
  rim=1.-exp(-78.*h.y);
  wall=clamp(dot(gradientBed,daylight.xz),-.5,.5);
  gradient=gradient*(1.-.68*compact+.67*rim)+gradientBed*1.3;
  albedo*=1.-vec3(.27,.20,.15)*compact+.15*rim;
  dust*=1.+.29*rim*(grain.x-.5);
}

// Sastrugi: wind packs the gentle face, leaving a steeper lee lip.
// Resolve the slopes only while the ripples span several pixels.
float crust=smoothstep(.28,.71,.45*blades+.37*wind+.45*glass-.15*fluff);
float wet=smoothstep(.46,.86,swept*.63+crust*.39+rut*.74)*(.47+.53*faces);
float bankLight=0.;
if(quality>.5 && footprint<.16){
  vec2 q=vec2(p.x*.38,p.y*1.7)+vec2(.1,.82)*wind+vec2(0.,.29*blades);
  vec3 wave=valueNoiseD(q);
  float edge=smoothstep(.51,.95,wave.x);
  float nearMask=(1.-smoothstep(.038,.16,footprint))*(1.-swept);
  vec2 tilt=wave.yz*vec2(.023,.056)*(.43+1.62*edge);
  gradient+=nearMask*tilt;
  bankLight=nearMask*length(tilt);
  dust*=1.+nearMask*(.115*(edge-.36)-.049*wave.z);
  // Rounded granules in the frost and the shattered lip of a crust.
  vec2 id=R*p*24.;
  vec2 chip=fract(id)-.5;
  float depth=hash12(id);
  float r2=dot(chip,chip);
  float pearl=fine*smoothstep(.41,.93,depth)*(1.-smoothstep(.015,.205,r2));
  gradient+=chip*pearl*(.86+.74*crust);
  dust+=pearl*(.24-.74*r2);
  // Paired hare prints crossing the lower slope, with offset hind paws.
  vec2 trail=vec2(p.x,p.y+.31*p.x);
  float row=floor((trail.y+75.5)/79.);
  trail.y-=row*79.-36.;
  if(abs(trail.y)<1.8 && abs(p.x)<11. && isWild>.5){
    float hop=floor((trail.x+.31)/3.26);
    vec2 pair=vec2(mod(trail.x+.31,3.26)-1.15,trail.y-.59*sin(hop+row));
    vec2 pad=vec2(pair.x,abs(pair.y)-.29);
    vec2 toe=vec2(pair.x+.76+.22*sign(pair.y),abs(pair.y)-.126);
    vec2 uv=length(pad)<length(toe)?pad*vec2(2.8,6.8):toe*vec2(5.8,8.);
    float rad=length(uv)+.14*(wind-.5);
    float foot=1.-smoothstep(.51,1.1,rad);
    float rim=exp(-33.*(rad-1.13)*(rad-1.13));
    gradient+=.41*uv*vec2(1.,sign(pair.y))*(foot-.3*rim);
    albedo*=1.-vec3(.46,.33,.23)*foot+.14*rim;
  }
}
albedo*=1.-wet*vec3(.12,.076,.047);
