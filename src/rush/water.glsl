// Adapted from gokayfem/shader-skills glsl/water.glsl (MIT, see NOTICE.txt).
// Exact unpolarized Fresnel, reversing the media below the surface.
float dielectric(float ci) {
  float eta = gl_FrontFacing ? 1./1.333 : 1.333;
  float ct = sqrt(max(0.,1.-eta*eta*(1.-ci*ci)));
  if (ct==0.) return 1.;
  float rs=(eta*ci-ct)/(eta*ci+ct);
  float rp=(ci-eta*ct)/(ci+eta*ct);
  return .5*(rs*rs+rp*rp);
}
uniform mat4 mirrorMatrix;
uniform sampler2D nearBank;
uniform sampler2D iceRim;
uniform float localWeight;
varying vec2 waveSlope;

void main(){
  vec3 view=normalize(cameraPosition-wp);
  float dist=length(cameraPosition-wp);
  vec2 p=wp.xz;
  float foot=max(length(dFdx(p)),length(dFdy(p)));
  float fine=1.-smoothstep(.018,.12,foot);
  // Filter each band before it aliases. Wind patches keep their shape
  // across the fjord even when individual crests are smaller than a pixel.
  vec2 wind=R*p;
  float gust=fb3(wind*vec2(.008,.019)+seconds*vec2(-.021,.047));
  float wide=1.-smoothstep(2.,19.,foot);
  vec3 streak=valueNoiseD(wind*vec2(.031,.081)+vec2(gust,seconds*.078));
  vec2 slope=waveSlope*(1.-smoothstep(.3,1.8,foot));
  slope+=streak.yz*vec2(.006,.009)*wide;
  float shore=abs(p.y+lip);
  // The subpixel portion of each ripple band broadens reflected light.
  // Keep these gradients outside divergent control flow.
  float variance=.00065+.0025*gust*gust+.002*(1.-fine)+.006*smoothstep(.09,1.,foot);
  float foam=0.;
  float crest=smoothstep(.016,.138,wp.y);
  float bank=shore;
  vec2 texturePoint=wind+vec2(gust,streak.x)*.4;
  if(foot<1.){
    vec3 chop=valueNoiseD(texturePoint*vec2(.59,1.62)+vec2(.27,-.8)*seconds);
    vec3 detail=valueNoiseD((R*texturePoint)*vec2(3.27,6.8)+vec2(-.6,1.8)*seconds+chop.x);
    // Cross-wind normals are gradients in two different rotated bases.
    // Roughen exposed crests while leaving the troughs more reflective.
    vec2 ripples=transpose(R)*(chop.yz*vec2(.016,.038)*(1.-smoothstep(.12,1.,foot))
                +transpose(R)*(detail.yz*vec2(.014,.029)*fine));
    slope+=ripples*(.43+.92*gust+.36*crest);
    texturePoint+=.09*vec2(detail.x,chop.x);
    if(shore<48. && abs(p.x)<100.){
      float offset=textureLod(iceRim,vec2((p.x*2.+200.5)/401.,.5),0.).r*(255./7.);
      bank=abs(p.y+lip+offset);
      // A narrow, intermittent wash where incoming waves touch the ice.
      float wash=(1.-smoothstep(.03,.42+.95*crest,bank))*(.38+.42*chop.x+.5*crest);
      foam=wash*(1.-smoothstep(.09,.6,foot));
    }
  }
  if(shore<84.){
    // Two narrow fans of disturbed water, clipped to the actual glide.
    for(int i=0;i<skimCount;i++){
      vec4 ski=skims[i];
      vec2 trail=p-ski.xy;
      if(ski.w<=0. || trail.y<0. || trail.y>ski.w) continue;
      float across=trail.x+ski.z*trail.y;
      float wing=abs(across)-.16-.28*trail.y;
      float wake=(1.-smoothstep(.0,.21+.058*trail.y,abs(wing)))*
                 (1.-smoothstep(0.,ski.w,trail.y))*(1.-smoothstep(.09,.6,foot));
      wake*=washout[i]*(.75+.35*streak.x);
      foam+=wake;
      slope+=vec2(sign(across),-.28)*wake*.15;
    }
    for(int i=0;i<count;i++){
      vec4 hit=impacts[i];
      vec2 delta=p-hit.xy;
      if(dot(delta,delta)>196.) continue;
      float radius=length(delta), age=hit.z;
      // Gravity wave packet with a finer capillary tail and broken foam.
      float width=.62+.24*age;
      float f=(radius-1.45*age)/width;
      float env=exp(-f*f-.65*age)*hit.w;
      // Differentiate the height packet used for buoyancy, including its
      // envelope. The fine ripples are shading only.
      float phase=4.5*radius-6.65*age;
      float tilt=.14*min(1.,age*8.)*(4.5*cos(phase)-2.*f/width*sin(phase));
      slope+=delta/max(radius,.08)*env*(tilt+.10*fine*sin(18.*radius-13.4*age));
      // The impact ring spreads independently of the aerated wake.
      float front=travel[i];
      float along=clamp(-delta.y/max(.001,front),0.,1.);
      vec2 wake=delta+vec2(0.,front*along);
      float trail=length(wake)/(.29+.40*age+.15*(1.-along));
      // Return spray replenishes the collapsing rim in an elongated fan.
      // Evaluate from age so replay seeks need no foam history buffer.
      float ring=length((delta+vec2(0.,min(1.45,age*1.4)))*vec2(1.,.82));
      float rim=(ring-.5-.98*age)/(.18+.35*age);
      float returned=smoothstep(.28,.91,age)*exp(-rim*rim-1.05*age);
      foam+=env*.57+(.81*returned+(.52+.73*along)*exp(-trail*trail-.56*age))*hit.w;
    }
  }
  variance+=.006*min(1.,foam);
  vec3 normal=normalize(vec3(-slope.x,1.,-slope.y));
  vec3 r=reflect(-view,normal);
  float facing=clamp(abs(dot(view,normal)),.001,1.);
  float F=dielectric(facing);
  vec3 sun=normalize(vec3(-.71,.56,-.35));
  vec3 color;
  if(gl_FrontFacing){
    float blur=.52*sqrt(variance)+.024*smoothstep(.18,1.3,foot);
    vec3 reflected=reflectFjord(r,blur);
    if(localWeight>0. && dist<110.){
      vec4 proj=mirrorMatrix*vec4(wp.x,0.,wp.z,1.);
      vec2 uv=proj.xy/proj.w*.5+.5;
      uv+=vec2(slope.x,slope.y*1.7)*.18+vec2(.0,wp.y*.025);
      vec2 edge=min(uv,1.-uv);
      float visible=smoothstep(.0,.055,min(edge.x,edge.y))*(1.-smoothstep(42.,110.,dist));
      reflected=mix(reflected,texture2D(nearBank,uv).rgb,visible*localWeight);
    }
    // Beer-Lambert attenuation of light returning from the rocky shelf.
    float depth=1.3+.19*shore+.21*bank+1.4*streak.x;
    float path=depth*(1.+inversesqrt(.437+.563*facing*facing));
    vec3 transmission=exp(-vec3(.49,.155,.12)*path);
    vec3 deep=vec3(.005,.058,.091)*(.68+.55*gust+.16*wide*streak.x);
    color=mix(deep,vec3(.042,.205,.24),transmission);
    // Forward scattering through the thinner sunlit tops of the waves.
    float backlight=max(0.,dot(-view,sun));
    color+=vec3(.006,.097,.085)*crest*(.35+backlight*backlight);
    color=mix(color,reflected,F);
    // GGX solar glint with height-correlated Smith masking. The broadened
    // sun disc avoids single-pixel flashes where short waves disappear.
    vec3 halfRay=normalize(view+sun);
    float nH=max(0.,dot(normal,halfRay)), nL=max(0.,dot(normal,sun));
    float q=1.-nH*nH*(1.-variance);
    float D=variance/(3.14159*q*q);
    float smith=.5/max(.001,nL*sqrt(variance+(1.-variance)*facing*facing)
                        +facing*sqrt(variance+(1.-variance)*nL*nL));
    color+=vec3(1.,.90,.74)*1.8*D*smith*nL*dielectric(max(.001,dot(view,halfRay)));
    color=mix(color,vec3(.48,.64,.85),.84*smoothstep(160.,3900.,dist));
  }else{
    // Looking up through a moving Snell window. Beyond the critical
    // angle the underside reflects the deep fjord instead of the sky.
    vec3 transmitted=refract(-view,-normal,1.333);
    vec3 sky=reflectFjord(transmitted,.018);
    float shaft=max(0.,dot(transmitted,sun));
    vec3 light=sky*vec3(.61,.96,1.19)+vec3(.54,.87,.94)*pow(shaft,45.);
    vec3 dark=vec3(.004,.066,.098)*(.95+.36*r.y+.12*streak.x);
    color=mix(light,dark,F);
    vec3 clear=exp(-dist*vec3(.38,.133,.082));
    color=mix(vec3(.004,.101,.166),color,clear);
  }
  if(foam>.02){
    vec2 eddy=texturePoint+vec2(.07,-.28)*seconds+waveSlope*.85;
    float lace=fb3(eddy*vec2(4.,7.)+streak.xx*.36);
    float bubbles=mix(.5,valueNoise(eddy*52.),1.-smoothstep(.005,.027,foot));
    float froth=smoothstep(.28,.88,foam+lace-.52+.28*(bubbles-.5));
    color=mix(color,vec3(.62,.84,.9)*(.65+.5*bubbles),froth);
  }
  gl_FragColor=vec4(color,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
