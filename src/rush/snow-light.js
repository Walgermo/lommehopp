// Dielectric GGX and Schlick, following shader-skills/glsl/shading.glsl
// (gokayfem, MIT, see NOTICE.txt). Three's incident light needs the 1/pi.
// Use the linear Smith visibility approximation and roll off the peak to
// keep the relief legible on the direct-to-canvas path.
export const frozenLight = `
  float frozenGlint(vec3 n, vec3 v, vec3 l, float roughness) {
    vec3 sum = v + l;
    vec3 h = sum * inversesqrt(max(dot(sum, sum), 1e-6));
    float nl = saturate(dot(n,l));
    float nv = saturate(dot(n,v));
    float nh = saturate(dot(n,h));
    float m = 1. - saturate(dot(v,h));
    float fresnel = .018 + .982 * pow4(m) * m;
    float alpha = roughness * roughness;
    float a2 = alpha * alpha;
    float d = 1. + nh * nh * (a2 - 1.);
    float visibility = .5 / max(mix(2.*nl*nv, nl+nv, alpha), .001);
    float glint = nl * fresnel * RECIPROCAL_PI * a2 * visibility / (d*d);
    return glint / (1. + 5.*glint);
  }
`

// Fjordrush has a single directional sun. The Lambert light loop has
// already applied its shadow map to directLight.color, in view space.
export const pisteLight = `
  #if NUM_DIR_LIGHTS > 0
    vec3 l = directLight.direction;
    vec3 v = geometryViewDir;
    float loose = vColor.g * (1. - compressed) * (1. - ice);
    float back = saturate(.5 - .5 * dot(v,l));
    float wrap = saturate((dot(normal,l) + .38) / 1.38);
    // Broad forward scattering through loose grains at the sunward rim.
    vec3 scatter = diffuseColor.rgb * loose * wrap * back * back * .10;
    float rough = mix(.48, .85, vColor.g);
    rough = mix(rough, .32, compressed);
    rough = mix(rough, .24, ice) + .13 * (crust - .5);
    float glint = frozenGlint(normal, v, l, rough);

    // The reflected sky goes from a pale horizon to blue overhead.
    vec3 ray = reflect(-v, normal);
    float up = dot(ray, viewMatrix[1].xyz);
    vec3 sky = mix(vec3(.70,.86,1.),vec3(.12,.28,.59),smoothstep(.04,.86,up));
    float rim = 1. - saturate(dot(normal, v));
    float film = ice * (.09 + .75 * pow4(rim) * rim);
    // Reserve a fraction of the diffuse energy for the reflected light.
    outgoingLight *= 1. - (1. - rock) * (.06 + .07 * ice);
    outgoingLight = mix(outgoingLight, sky, film);
    outgoingLight += (1. - rock) * directLight.color * (scatter + glint);
  #endif
`
