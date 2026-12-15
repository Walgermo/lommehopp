// shader-skills, MIT. See NOTICE.txt
vec3 sunDisk(vec3 rd, vec3 sunDir, float angularRadius, float pixelAngle) {
    float ang = acos(clamp(dot(rd, sunDir), -1.0, 1.0));
    float edge = 1.0 - smoothstep(angularRadius - pixelAngle, angularRadius + pixelAngle, ang);
    float r = clamp(ang / angularRadius, 0.0, 1.0);
    float muLimb = sqrt(max(1.0 - r * r, 0.0));
    vec3 limb = pow(vec3(muLimb), vec3(0.397, 0.503, 0.652));
    return edge * limb;
}
float lunarDiskLight(vec2 xy, vec3 lightDirection) {
    float r2 = dot(xy, xy);
    if (r2 > 1.0) return 0.0;
    vec3 normal = vec3(xy, sqrt(max(1.0-r2, 0.0)));
    return max(dot(normal, lightDirection), 0.0);
}
