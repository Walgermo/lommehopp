varying vec3 p;
uniform float seconds;
uniform vec3 solar,lunar;
uniform vec2 radii;
uniform sampler2D scatterMap;
#ifdef TOY_SKY
uniform mat3 domeRotation;
#endif
void main(){
 #ifdef TOY_SKY
   vec2 oct=.5*vec2(p.x+p.y,p.x-p.y);
   vec3 d=domeRotation*normalize(vec3(oct.x,1.-abs(oct.x)-abs(oct.y),oct.y));
 #else
   vec3 d=normalize(p);
 #endif
 float px=max(length(dFdx(d)),length(dFdy(d)));
 float theta=acos(clamp(dot(normalize(d.xz),normalize(daylight.xz)),-1.,1.));
 float mu=clamp(dot(d,daylight),-1.,1.);
 vec2 point=vec2(theta/3.14159265,sqrt(max(0.,d.y)));
 vec3 enc=texture2D(scatterMap,point).rgb;
 vec3 energy=enc*enc/max(vec3(.001),1.-enc*enc);
 vec2 uv=d.xz/max(d.y+.145,.01)+vec2(-.0031*seconds,0.);
 float f=fb(uv*vec2(1.19,3.63)+fb3(uv*2.11)*.67);
 float wisps=smoothstep(.5,.86,f)*smoothstep(-.04,.13,d.y);
 vec3 c;
 if(night<.5){
   vec3 exposed=energy*vec3(.74,1.01,1.66)+vec3(.008,.036,.085);
   c=exposed/(1.+exposed);
   c=mix(c,vec3(.945,.832,.72),.44*(1.-smoothstep(-.02,.19,d.y)));
   c=mix(c,vec3(1.,.959,.929),wisps*.73);
   c=skyGrade(c,d,f);
   c+=(1.-weather.x)*vec3(1.,.758,.41)*(.005*phaseHG(mu,.8)+.00043*phaseHG(mu,.955)+.00018*phaseHG(mu,.985));
   c+=pow(1.-weather.x,3.)*vec3(25.,22.,18.)*sunDisk(d,solar,radii.x,px)*(1.-.82*wisps);
 }else{
   // Moonlight illuminates the same aerosol column. Camera exposure is
   // raised for playability. The sky is dark outside the lunar aureole.
   c=vec3(.0018,.004,.014)+vec3(.024,.073,.194)*(1.-exp(-energy*.61));
   c+=vec3(.008,.023,.042)*exp(-max(0.,d.y)*8.);
   vec2 sp=d.xz/(1.+d.y)*310.;
   float star=hash12(sp);
   float blur=max(.1,px*146.);
   vec2 q=fract(sp)-.5;
   c+=smoothstep(.971,.999,star)*exp(-dot(q,q)/(blur*blur*.39))*(1.-wisps)*smoothstep(.02,.19,d.y)
       *vec3(.63,.78,1.)*min(1.,.185/blur);
   c=mix(c,vec3(.057,.102,.192),wisps*.47);
   c+=curtain(d,seconds)*(1.-.7*wisps);
   float dist=length(d-lunar);
   vec3 u=normalize(cross(lunar,vec3(0.,1.,0.))),v=cross(u,lunar);
   vec2 xy=vec2(dot(d,u),dot(d,v))/radii.y;
   vec3 incident=vec3(dot(solar,u),dot(solar,v),-dot(solar,lunar));
   float disk=1.-smoothstep(radii.y-px*.69,radii.y+px*.69,dist);
   float phase=lunarDiskLight(xy/max(1.,length(xy)),incident);
   float rock=.79+.47*fb3(xy*3.7);
   c+=vec3(.49,.68,1.)*(.37*exp(-dist*95.)+.104*exp(-dist*17.));
   c=mix(c,vec3(.056,.072,.11)+vec3(2.96,2.87,2.6)*sqrt(phase)*rock,disk*(1.-.56*wisps));
 }
 gl_FragColor=vec4(c,1.);
 #include <colorspace_fragment>
}
