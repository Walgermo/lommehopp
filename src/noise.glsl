// shader-skills by gokayfem, MIT. See NOTICE.txt
uint pcgHash(uint v) {
    uint state = v * 747796405u + 2891336453u;
    uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
    return (word >> 22u) ^ word;
}
float uintToUnit(uint h) { return float(h >> 8u) * (1.0 / 16777216.0); }
float hash12(vec2 p) {
    uvec2 q = uvec2(ivec2(floor(p)));
    return uintToUnit(pcgHash(q.x + pcgHash(q.y)));
}
vec2 quinticFade(vec2 f) { return f * f * f * (f * (f * 6.0 - 15.0) + 10.0); }
vec2 quinticFadeDeriv(vec2 f) { return 30.0 * f * f * (f * (f - 2.0) + 1.0); }
vec3 valueNoiseD(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = quinticFade(f), du = quinticFadeDeriv(f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    float k1 = b - a, k2 = c - a, k3 = a - b - c + d;
    return vec3(a + k1 * u.x + k2 * u.y + k3 * u.x * u.y,
                du * vec2(k1 + k3 * u.y, k2 + k3 * u.x));
}
float valueNoise(vec2 p) { return valueNoiseD(p).x; }
// Adapted from glsl-studies terrain/lib/01_glacial_trough.glsl (MIT)
const mat2 R = mat2(.8, .6, -.6, .8);
float fb(vec2 p) {
  return .54 * valueNoise(p) + .27 * valueNoise(R * p * 2.03 + 17.) + .13 * valueNoise(p * 4.19 - 8.) +
         .06 * valueNoise(R * p * 8.37);
}
float fb3(vec2 p) {
  return .58 * valueNoise(p) + .28 * valueNoise(R * p * 2.05 + 13.) + .14 * valueNoise(p * 4.13 - 7.);
}
float ridge(vec2 p) { return 1. - abs(2. * fb(p) - 1.); }
