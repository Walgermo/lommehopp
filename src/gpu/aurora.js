import { Loop, int, float, vec2, vec3, atan, sin, cos, smoothstep, exp, max, mix } from 'three/tsl'
import { valueNoise } from './noise.js'

// The dome animates the two folded sheets. The 128² reflection map
// captures their shape just once at time zero, even on the direct path.
export function aurora(d, seconds, wisps, baked = false) {
  const curtain = vec3(0).toVar()
  const ax = atan(d.x, d.z.negate())
  Loop({ start: int(0), end: int(2), type: 'int', condition: '<' }, ({ i }) => {
    const a = ax.mul(2.7).add(float(i).mul(0.54))
    const bend = float(0.48)
      .mul(sin(a.mul(2.9).add(float(0.52).mul(sin(seconds.mul(0.36))))))
      .add(float(0.18).mul(sin(a.mul(6).sub(seconds.mul(0.2)))))
    const h = d.y
      .sub(0.131)
      .sub(bend.mul(0.068))
      .sub(float(i).mul(0.046))
      .mul(float(7).add(float(1.6).mul(sin(a))))
    // The baked hemisphere cannot resolve individual streaks. Use a
    // softer edge and a dim, constant intensity instead of aliasing them.
    let intensity = float(0.36)
    if (!baked) {
      const striae = float(0.5).add(
        float(0.5).mul(
          sin(
            a
              .mul(54)
              .add(float(3.4).mul(valueNoise(vec2(a.mul(9), seconds.mul(0.22).add(h.mul(0.55))))))
              .add(float(5).mul(sin(a.mul(6.3))))
              .add(seconds),
          ),
        ),
      )
      intensity = float(0.27).add(float(0.73).mul(striae).mul(striae))
    }
    const edge = baked ? smoothstep(-0.17, 0.14, h) : smoothstep(-0.05, 0.08, h)
    const band = edge.mul(exp(float(-3.4).mul(max(h, 0))))
    curtain.addAssign(
      mix(vec3(0.018, 0.29, 0.19), vec3(0.216, 0.055, 0.22), smoothstep(0.26, 0.8, h))
        .mul(band)
        .mul(intensity)
        .mul(float(1).sub(float(i).mul(0.53)))
        .mul(float(0.6).add(float(0.4).mul(cos(a.mul(3))))),
    )
  })
  return curtain.mul(float(1).sub(wisps.mul(0.7)))
}
