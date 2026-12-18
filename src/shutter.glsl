// Thin lens and cos^4 falloff adapted from shader-skills camera/post.
// View reprojection after GPU Gems 3 ch.27, with a separate subject velocity.
uniform sampler2D frame,deviceDepth,mist,gain;
uniform mat4 backProject;
uniform vec2 resolution,subject,movement;
uniform vec3 sunUV,weather;
uniform vec4 edgeSpray;
uniform float exposure,tunnel,aspect,quality,aperture,focal,focusDepth,splash,clock,night;
uniform bool fjordFilm;
varying vec2 tex;
float linearDepth(float z){return .08/(1.-z*(1.-.08/5700.));}
float getD(vec2 uv){return linearDepth(texture2D(deviceDepth,uv).x);}
float hash(vec2 p){return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));}
// Two depths of airborne grains, rising from the lower corners and
// fanning out past the lens. Only evaluate inside an active edge burst.
float snowGrains(vec2 p,float scale,float offset){
  vec2 grid=p*scale+offset;
  vec2 id=floor(grid);
  float seed=hash(id);
  vec2 q=fract(grid)-.5-.56*(fract(vec2(seed*7.3,seed*19.7))-.5);
  q.x-=q.y*.33;
  q.y*=.66;
  float radius=.055+.063*fract(seed*31.);
  return smoothstep(.58,.86,seed)*(1.-smoothstep(radius*.32,radius*1.5,length(q)));
}
float aoPair(vec2 uv,vec2 delta,float d,float r){
  vec2 h=d-vec2(getD(uv+delta),getD(uv-delta));
  vec2 w=1.-smoothstep(vec2(r*.72),vec2(r*2.2),abs(h));
  // Opposing taps cancel a continuous slope, retaining concave edges.
  float curvature=dot(w,h)-.08*r;
  return smoothstep(.0,r*.67,curvature);
}
void main(){
  vec2 clip=tex*2.-1.,ratio=vec2(aspect,1.);
  vec3 col=texture2D(frame,tex).rgb;
  float z=texture2D(deviceDepth,tex).x;
  float d=linearDepth(z);
  float seed=hash(gl_FragCoord.xy);
  float a=6.28318*seed;
  vec2 disk=vec2(cos(a),sin(a));
  const mat2 spin=mat2(-.737369,.67549,-.67549,-.737369);
  vec4 then=backProject*vec4(clip,z*2.-1.,1.);
  vec2 travel=(then.xy/max(then.w,.001)-clip)*.5;
  vec2 dist=(tex-subject)*ratio;
  float mask=(1.-smoothstep(.052,.153,length(dist*vec2(1.44,.61))))*
             (1.-smoothstep(.57,1.76,abs(d-focusDepth)));
  float feather=smoothstep(.07,1.,length(clip));
  vec2 path=mix(travel*feather,movement*.57,mask)*resolution*exposure;
  // Very short radial streaks on passing terrain. Reuse the depth-tested
  // shutter taps and leave the centre, the skier and the skyline alone.
  float edge=tunnel*smoothstep(.58,1.12,length(clip))*(1.-mask)*(1.-smoothstep(10.,48.,d));
  float stretch=edge*min(4.,resolution.y*.0037);
  path-=clip*ratio*(stretch/max(.5,length(clip*ratio)));
  float pixels=length(path);
  // CoC radius = projected lens radius * disparity, simulation units.
  float coc=min(.009*resolution.y,aperture*focal*resolution.y*abs(1./d-1./focusDepth));
  coc*=1.-mask*.72;
  if(pixels>.46||coc>.47){
    int count=quality>1.5?14:(aperture>0.?8:4);
    vec2 motion=path*min(1.,(min(15.,resolution.y*.016)+stretch)/max(.01,pixels));
    float total=1.;
    for(int i=1;i<=14;i++){
      if(i>count)break;
      float u=float(i)/float(count);
      disk=spin*disk;
      vec2 p=tex+(disk*(sqrt(u)*coc)+motion*(mod(float(i),2.)==0.?-.82:1.)*u)/resolution;
      float sampleD=getD(p);
      float reject=mix(abs(d-sampleD),max(0.,d-sampleD),smoothstep(.5,1.5,coc));
      float w=(1.-.29*u)*(1.-smoothstep(.04,.28,reject/d));
      vec3 tap=texture2D(frame,p).rgb;
      w*=1.+.75*smoothstep(.76,1.,tap.g)*smoothstep(1.,4.,coc);
      col+=tap*w;
      total+=w;
    }
    col/=total;
  }
  if(quality>.5){
    if(d<36.){
      float ao=0.;
      int n=quality>1.5?6:3;
      for(int i=0;i<6;i++){
        if(i>=n)break;
        float radius=.047+.37*(float(i)+seed)/float(n);
        disk=spin*disk;
        ao+=aoPair(tex,disk*radius*focal/ratio/d,d,radius);
      }
      col*=1.-vec3(.31,.285,.23)*(ao/float(n))*(1.-smoothstep(17.,36.,d));
    }
    vec2 e=1./vec2(textureSize(mist,0));
    vec4 air=.4*texture2D(mist,tex);
    air+=.15*(texture2D(mist,tex+e.xy)+texture2D(mist,tex-e.xy)+
      texture2D(mist,tex+vec2(-e.x,e.y))+texture2D(mist,tex+vec2(e.x,-e.y)));
    col=col*air.a+air.rgb;
    if(night<.5&&sunUV.z<1.&&all(lessThan(abs(sunUV.xy-.5),vec2(.5)))){
      float sun=step(.999998,texture2D(deviceDepth,sunUV.xy).x)*(1.-weather.x);
      vec2 xy=(tex-sunUV.xy)*ratio;
      vec2 ghost=(tex-.5+.64*(sunUV.xy-.5))*ratio;
      col+=sun*(vec3(.33,.213,.09)*exp(-19.*length(xy))+vec3(.014,.052,.042)*exp(-310.*dot(ghost,ghost)));
    }
    col*=texture2D(gain,vec2(.5)).r*2.;
    float spray=tex.x<.5?edgeSpray.x:edgeSpray.y;
    if(spray>.005 && abs(clip.x)>.6 && tex.y<.62){
      float t=edgeSpray.z;
      float lift=t*(.75-.47*t);
      float fan=smoothstep(.60,.97,abs(clip.x))*(1.-smoothstep(.04+lift,.32+lift,tex.y));
      vec2 p=vec2(abs(clip.x)*.5*aspect,tex.y);
      float offset=edgeSpray.w+sign(clip.x)*73.;
      float grains=snowGrains(p-vec2(.12*t,lift),23.,offset)
                  +.71*snowGrains(p-vec2(.21*t,1.39*lift),41.,offset+19.);
      vec3 ice=mix(vec3(.94,.98,1.),vec3(.34,.46,.63),night);
      col=mix(col,ice,spray*fan*min(1.,grains));
    }
    if(splash>.005 && length(clip)>.68){
      vec2 uv=tex*ratio*13.;
      vec2 id=floor(uv);
      float rand=hash(id);
      vec2 q=fract(uv)-.5;
      q.y+=.07*sin(clock*1.2+rand*36.);
      float bead=1.-smoothstep(.024,.165,length(q)*(.89+.16*sin(q.x*24.)));
      float alpha=smoothstep(.82,.998,rand)*bead*splash*smoothstep(.68,1.18,length(clip));
      col=mix(col,texture2D(frame,tex-q*.044).rgb+.27*(1.-q.y*4.),alpha);
    }
    col=min(col,.84)+.16*(1.-exp(-max(vec3(0.),col-.84)*6.25));
  }
  float k=5.4/(5.4+dot(clip,clip));
  col*=mix(1.,k*k,.21);
  if(fjordFilm){
    // Linear light, after exposure. A graduated sky and a luminance curve
    // preserve hue in saturated suits and leave detail in sunlit snow.
    float light=dot(col,vec3(.2126,.7152,.0722));
    col*=1.-.13*smoothstep(.58,1.,tex.y)*smoothstep(.22,.86,light);
    col*=1.+.33*(light-.42)*(1.-light);
    col+=vec3(.002,.004,.007)*(1.-smoothstep(.0,.3,light));
    col*=mix(vec3(.964,1.,1.025),vec3(1.009,.998,.978),smoothstep(.15,.84,light));
  }
  gl_FragColor=vec4(col,1.);
  #include <colorspace_fragment>
}
