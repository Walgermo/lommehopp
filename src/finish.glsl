// Mould parting lines, directional steel scuffs and their raised lips.
// Adapted from glsl-studies wear/01_directional_scuff_scratches.
vec2 planeUV=vec2(mould.x+.16*mould.z,mould.z*.72+mould.y);
float grit=valueNoise(planeUV*154.);
float relief=fb3(planeUV*38.);
float seam=1.-smoothstep(.001,.0055,abs(mould.x));
float channel=planeUV.x+.005*sin(7.*planeUV.y);
float row=floor(channel*84.);
float dx=fract(channel*84.)-hash12(vec2(row,33.));
float score=exp(-dx*dx*89.)-.44*exp(-pow(abs(abs(dx)-.169),2.)*121.);
float groove=score*smoothstep(.38,.67,valueNoise(vec2(row,planeUV.y*3.)));
float scuff=smoothstep(.6,.84,.73*relief+.27*grit)*wear;
float metal=max(step(.5,vPbr.y),max(-vPbr.z,0.));
float nick=groove*metal;
float skin=max(vPbr.z,0.);
diffuseColor.rgb*=1.-nick*.46+skin*(.13*seam+.09*(grit-.5));
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.65,.56,.41),scuff*.21*skin);
float upness=clamp(inverseTransformDirection(normalize(vNormal),viewMatrix).y,0.,1.);
float load=smoothstep(.25,.91,relief*.76+grit*.24)*max(crust,frostLoad)*(.31+.87*upness+.32*metal);
float frozen=smoothstep(.23,.57,load);
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.79,.89,.98)*(.8+.26*grit),frozen);
