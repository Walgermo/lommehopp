uniform sampler2D frame,history;
uniform float adapt,night;
void main(){
  // Log-average centre-weighted luminance. The previous 1x1 exposure stays on the GPU.
  float l=0.;
  for(int j=0;j<5;j++)for(int i=0;i<7;i++){
    vec2 uv=vec2(.14,.14)+vec2(float(i)*.12,float(j)*.18);
    l+=log(.024+dot(texture2D(frame,uv).rgb,vec3(.2126,.7152,.0722)));
  }
  float gain=clamp(pow(mix(.495,.113,night)/exp(l/35.),.27),.86,1.22);
  gl_FragColor=vec4(mix(texture2D(history,vec2(.5)).r,gain*.5,adapt),0.,0.,1.);
}
