uniform vec3 weather;
uniform float windClock,pixel,shutter;
uniform vec3 driftCentre,observerVelocity;
varying vec4 grain;
varying vec4 trail;
varying vec3 radiance;
void main(){
  // Periodic world field, smoothly faded out before it wraps. Individual
  // snowflakes descend under terminal drag with crosswind and flutter.
  float seed=position.x*73.5+position.z*192.;
  float size=fract(seed*9.781);
  float t=windClock;
  float a=seed+t*(2.1+position.y*3.1);
  vec3 velocity=vec3(.68+.27*position.z,-1.18-1.54*size,.34);
  vec3 travel=velocity*t+vec3(.117*sin(a),.054*sin(a*1.43),.089*cos(a));
  vec3 span=vec3(18.,13.,22.);
  vec3 cell=fract(position+(travel-driftCentre)/span)-.5;
  vec3 p=driftCentre+cell*span;
  vec3 eye=p-cameraPosition;
  float d=max(.001,length(eye));
  vec4 mv=viewMatrix*vec4(p,1.);
  gl_Position=projectionMatrix*mv;
  float rim=max(abs(cell.x),max(abs(cell.y),abs(cell.z)));
  float fade=(1.-smoothstep(.395,.5,rim))*smoothstep(.8,2.8,d);
  if(mv.z>-.3||fade<.001){gl_PointSize=1.;gl_Position=vec4(2.,2.,2.,1.);return;}
  vec3 viewRay=eye/d;
  float light=weather.z>.5?0.:scattered(p,viewRay);
  // A rotating crystal presents a different facet as either ray changes.
  float rot=sin(a*1.64+dot(viewRay,vec3(6.,11.,5.)));
  float facet=pow(abs(rot),18.);
  float shine=light*(.74+2.6*facet);
  float lit=1.-exp(-shine*2.25);
  float moon=(.019+.095*facet)*(.4+.6*size);
  float brightness=moon+lit*(.5+.39*size);
  brightness+=weather.z*(.48+.29*facet);
  if(brightness*fade<.014){gl_PointSize=1.;gl_Position=vec4(2.,2.,2.,1.);return;}
  radiance=mix(vec3(.35,.53,.84),tint,lit)+tint*min(1.7,shine)*.58;
  radiance=mix(radiance,vec3(.97,1.,1.),weather.z);
  float scale=pixel*.5*projectionMatrix[1][1]/-mv.z;
  float dia=(.009+.044*size*size)*scale;
  // Circle of confusion for close or distant flakes; preserve coverage.
  float defocus=min(.012*pixel,.009*pixel*abs(1./d-1./6.));
  float diameter=sqrt(dia*dia+defocus*defocus+1.1);
  float cover=min(1.,(dia*dia+.5)/(diameter*diameter));
  vec3 relative=mat3(viewMatrix)*(velocity-observerVelocity);
  vec2 motion=(relative.xy-mv.xy*relative.z/mv.z)*vec2(1.,-1.)*scale*shutter;
  float len=min(length(motion),min(pixel*.014,2.*diameter));
  vec2 dir=length(motion)>.001?normalize(motion):vec2(1.,0.);
  float radius=diameter*.5;
  gl_PointSize=ceil(diameter*2.55+len);
  trail=vec4(dir,len*.5,radius);
  grain=vec4(brightness*fade*cover*diameter/(diameter+.55*len),lit,gl_PointSize,a);
}
