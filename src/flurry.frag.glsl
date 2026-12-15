varying vec4 grain;
varying vec4 trail;
varying vec3 radiance;
void main(){
  vec2 p=(gl_PointCoord-.5)*grain.z;
  p-=trail.xy*clamp(dot(p,trail.xy),-trail.z,trail.z);
  p/=trail.w;
  float d=dot(p,p);
  if(d>6.25)discard;
  float edge=sin(p.x*3.+grain.w)*sin(p.y*4.-grain.w);
  float core=1.-smoothstep(.03,1.12,d*(1.+.3*edge));
  float halo=.16*grain.y*exp(-d*.82);
  gl_FragColor=vec4(radiance,min(1.,grain.x*(core+halo)));
  #include <colorspace_fragment>
}
