// Particle illumination in world space. Optical axis, shadow projection,
// penumbra and inverse-square falloff match the spotlight on the terrain.
uniform vec3 source, axis, tint;
uniform vec4 beam; // cos(outer), cos(inner), inverse range, intensity
uniform mat4 projector;
uniform highp sampler2DShadow beamDepth;
float visibilityAt(vec3 p){
  vec4 h=projector*vec4(p,1.);
  if(h.w<=.056) return 0.;
  vec3 uv=h.xyz/h.w;
  return texture(beamDepth,vec3(uv.xy,uv.z-.000035));
}
// Dual-lobe Henyey-Greenstein, adapted from shader-skills volume.glsl
// (MIT, see NOTICE.txt). Includes backscatter towards the chase camera.
float phaseHG(float mu,float g){
  float d=max(1.+g*g-2.*g*mu,.0001);
  return (1.-g*g)*inversesqrt(d)/(12.56637*d);
}
float scattered(vec3 p,vec3 eyeRay){
  vec3 ray=p-source;
  float d2=max(dot(ray,ray),.01);
  ray*=inversesqrt(d2);
  float cone=smoothstep(beam.x,beam.y,dot(axis,ray));
  if(cone<=0.) return 0.;
  float q=d2*beam.z*beam.z;
  float edge=max(0.,1.-q*q);
  float mu=dot(-eyeRay,ray);
  float phase=mix(phaseHG(mu,-.44),phaseHG(mu,.66),.73);
  return phase*beam.w*edge*edge*cone*visibilityAt(p)/d2;
}
#ifdef SPRAY
uniform vec4 patchLight[5];
uniform vec3 patchNormal[5];
// Each patch represents a diffuse area on the snow lit by the lamp.
// Its solid angle decreases with separation and vanishes below the tangent.
float bounceLight(vec3 p){
  float sum=0.;
  for(int i=0;i<5;i++){
    vec4 spot=patchLight[i];
    if(spot.w<=0.) continue;
    vec3 delta=p-spot.xyz;
    float d2=dot(delta,delta)+.24;
    float facing=max(0.,dot(delta,patchNormal[i]))*inversesqrt(d2);
    sum+=spot.w*facing*visibilityAt(spot.xyz)/d2;
  }
  return sum;
}
#endif
