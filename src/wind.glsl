// Rest-anchored deformation and damped harmonics adapted from shader-skills
// foliage.glsl and glsl-studies common/wind.glsl (MIT). Model units = 8 cm.
attribute vec3 shootCenter;
attribute vec2 shootFlex;
uniform float pineTime;
float spring(float phase,float n){
 float ratio=n/3.35;
 float elastic=1.-ratio*ratio,loss=.48*ratio;
 return (elastic*cos(n*phase)+loss*sin(n*phase))/(elastic*elastic+loss*loss);
}
vec3 windBough(vec3 p,out float tint){
 vec3 base=instanceMatrix[3].xyz;
 float h=length(instanceMatrix[1].xyz);
 float breadth=length(instanceMatrix[0].xyz);
 float crown=clamp(shootCenter.y,0.,1.);
 float t=shootFlex.x;
 float variety=dot(base.xz,vec2(.81,.34));
 float branch=variety+dot(shootCenter,vec3(14.,25.,6.));
 float broad=1.+.15*cos(branch)+.085*sin(variety);
 // A wind-pruned spruce has shorter, stiffer laterals on its exposed side.
 vec2 side=normalize((instanceMatrix*vec4(shootCenter.x,0.,shootCenter.z,0.)).xz);
 p.xz*=broad*(1.+.24*smoothstep(1.35,2.2,h/breadth)-.105*side.x);
 p.y+=.015*sin(branch)*t;
 tint=.95+.09*sin(variety)+.09*cos(branch);
 // A spatially coherent pulse moving in -X. The tip lags the base.
 float phase=.82*pineTime+dot(base.xz,vec2(.036,-.013))-.21*t-.28*crown;
 float gust=(35.-56.*spring(phase,1.)+28.*spring(phase,2.)-8.*spring(phase,3.)+spring(phase,4.))/128.;
 gust*=.69+.24*sin(.32*pineTime+.13*variety);
 float load=.12+gust;
 float flex=t*t*shootFlex.y;
 float ripple=sin(3.1*pineTime+branch-1.2*t)*(.10+.12*gust);
 float reach=length(shootCenter.xz)*breadth;
 // Limit deflection in world space, even for tall, narrow instances.
 float tip=min(.28,.075*reach)*flex;
 p.y+=tip*(load*side.x+.26*gust+.3*ripple)/h;
 vec2 wind=vec2(-.94,.34);
 vec2 disp=wind*(min(.002*h,.145)*crown*crown*gust+tip*(load+ripple));
 p.x+=dot(disp,instanceMatrix[0].xz)/(breadth*breadth);
 p.z+=dot(disp,instanceMatrix[2].xz)/(breadth*breadth);
 return p;
}
