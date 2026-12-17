// Project the reflected world direction onto the rotated upper octahedron.
// Use the final roughness, including wear, frost and sub-pixel normal variation.
vec3 toyEye = normalize(vViewPosition);
vec3 ray = inverseTransformDirection(reflect(-toyEye,normal),viewMatrix);
float spread = material.roughness;
vec2 oct = ray.xz / (abs(ray.x)+max(0.,ray.y)+abs(ray.z)+.00001);
vec2 skyUV = .5+.5*vec2(oct.x+oct.y,oct.x-oct.y);
vec3 skyLight = textureLod(toySky,skyUV,spread*6.).rgb;

// Diffuse snow lit by the scene's current sky fill and key light. The
// hemisphere's ground colour gives the blue bias of shaded snow.
vec3 snowLight = vec3(0.);
#if NUM_HEMI_LIGHTS > 0
  snowLight = mix(hemisphereLights[0].skyColor,hemisphereLights[0].groundColor,.45);
#endif
#if NUM_DIR_LIGHTS > 0
  vec3 sun = inverseTransformDirection(directionalLights[0].direction,viewMatrix);
  snowLight += directionalLights[0].color * max(0.,dot(sun,snowNormal));
#endif
snowLight *= vec3(.94,.976,1.) * RECIPROCAL_PI;
float width = .035+.54*spread*spread;
vec3 landscape = mix(snowLight,skyLight,smoothstep(-width,width,dot(ray,snowNormal)));
#ifdef TOY_TREES
  float forest=0.;
  vec2 azimuth=ray.xz/max(length(ray.xz),.0001);
  for(int i=0;i<6;i++){
    vec3 tree=trees[i];
    float a=length(azimuth-tree.xy);
    forest=max(forest,1.-smoothstep(.012,tree.z+width,a));
  }
  landscape*=1.-.74*forest*smoothstep(-.28,.1,ray.y)*(1.-smoothstep(.55,.92,ray.y))*(1.-spread);
#endif
vec3 response=EnvironmentBRDF(normal,toyEye,material.specularColorBlended,material.specularF90,spread);
outgoingLight += landscape * response * (1.-.8*spread);
#include <opaque_fragment>
