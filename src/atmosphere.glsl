// Scattering phase and integrated height fog adapted from shader-skills
// volume.glsl, MIT. Sun direction is shared by the sky and alpine rock faces.
uniform vec3 daylight;
uniform float night;
float phaseHG(float mu,float g){
 float g2=g*g;
 return (1.-g2)/(12.5663706*pow(max(1.+g2-2.*g*mu,1e-6),1.5));
}
float heightFog(vec3 rd,float t,float a,float b){
 float rise=t*rd.y*b,x=abs(rise);
 float mean=x<.01?1.-x*(.5-x/6.):(1.-exp(-x))/x;
 return 1.-exp(-a*exp(-min(rise,0.))*t*mean);
}
vec3 airColor(vec3 rd){
 float mu=dot(rd,daylight);
 if(night>.5)return vec3(.166,.269,.452)+vec3(.062,.113,.157)*min(1.,phaseHG(mu,.72));
 return vec3(.70,.829,.97)+vec3(.34,.181,.046)*min(1.5,1.62*phaseHG(mu,.61));
}
// cloud optical cover, twilight (+1 sunrise, -1 dusk), snowfall
uniform vec3 weather;
vec3 skyGrade(vec3 c,vec3 d,float cloud){
  float edge=exp(-max(d.y,0.)*5.);
  vec3 pink=mix(vec3(.23,.37,.74),vec3(1.,.47,.28),edge);
  vec3 blue=mix(vec3(.026,.053,.214),vec3(.66,.30,.32),edge*edge);
  vec3 grey=mix(vec3(.31,.388,.492),vec3(.737,.801,.86),edge*.58+cloud*.54);
  vec3 base=mix(c,pink,.6*max(0.,weather.y));
  base=mix(base,grey,weather.x);
  return mix(base,blue*(.85+.35*cloud),max(0.,-weather.y));
}
// Folded emitting sheets after glsl-studies volumes/13_auroral_curtain.
// Project two folds at different angular depths and feather the lower rim.
vec3 curtain(vec3 d,float t){
  vec3 sum=vec3(0.);
  float x=atan(d.x,-d.z);
  for(int i=0;i<2;i++){
    float a=x*2.7+float(i)*.54;
    float bend=.48*sin(2.9*a+.52*sin(.36*t))+.18*sin(6.*a-.2*t);
    float h=(d.y-.131-.068*bend-.046*float(i))*(7.+1.6*sin(a));
    float striae=.5+.5*sin(54.*a+3.4*valueNoise(vec2(9.*a,.22*t+.55*h))+5.*sin(6.3*a)+t);
    float band=smoothstep(-.05,.08,h)*exp(-3.4*max(h,0.));
    sum+=mix(vec3(.018,.29,.19),vec3(.216,.055,.22),smoothstep(.26,.8,h))
         *band*(.27+.73*striae*striae)*(1.-.53*float(i))*(.6+.4*cos(3.*a));
  }
  return sum;
}
