/**
 * Per-pixel ski track in TSL, evaluated from the track records
 * (src/track-rows.js) the way AAA snow deformation shades its height map:
 * the mesh carries the silhouette, and the shader the true profile. Because
 * the profile is analytic there is no texture resolution to run out of when
 * the photo camera sits right behind the ski.
 *
 * Across the track, u is the distance from the centre line:
 *   packed floor | steel edge cut | broken wall | thrown-up crumbs | bed
 */
import {
  Fn,
  If,
  abs,
  clamp,
  cos,
  dFdx,
  dFdy,
  dot,
  exp,
  float,
  floor,
  int,
  ivec2,
  max,
  min,
  mix,
  select,
  smoothstep,
  sqrt,
  struct,
  textureLoad,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { ROWS } from '../track-rows.js'
import { valueNoise, valueNoiseD } from './noise.js'

const Track = struct({
  // height gradient in world X and Z, packed snow 0..1, loose crumbs 0..1
  relief: 'vec4',
  // u, half width, wall height, 1 inside the groove
  profile: 'vec4',
  // unit vector across the track in X and Z, sky openness, polish of the floor
  frame: 'vec4',
})

/**
 * @param {ReturnType<import('../track-rows.js').trackRows>} rows
 * @returns {(p: object, footprint: object, clumps: (p: object) => object) => object} p is world XZ;
 *   clumps samples the snow tile (slope.xy, openness, height)
 */
export function skiTrack(rows) {
  const { map, spacing } = rows
  const head = uniform(rows.head.value)
  head.onFrameUpdate(() => rows.head.value)
  const record = (k, line) => textureLoad(map, ivec2(int(k.mod(ROWS)), int(line)))

  return (point, footprint, clumps) =>
    Fn(() => {
      // Mipmapped reads need uniform control flow, so take this one up front.
      const lumps = clumps(point.mul(0.62).add(vec2(0.37, 0.71))).toVar()
      // Resolve the steel edges across the track. Downhill foreshortening
      // can cover many rows in a pixel while the ski still spans 20 pixels.
      const dx = dFdx(point).toVar()
      const dy = dFdy(point).toVar()
      const relief = vec4(0).toVar()
      const profile = vec4(0, 1, 0, 0).toVar()
      const frame = vec4(1, 0, 1, 0).toVar()
      const s = point.y.negate().toVar()
      const f = s.div(spacing).toVar()
      const k = max(floor(f), 0).toVar()
      const t = f.sub(k).toVar()
      const a = record(k, 0).toVar()
      const b = record(k.add(1), 0).toVar()
      const hasA = abs(a.w.sub(k.add(1))).lessThan(0.5)
      const hasB = abs(b.w.sub(k.add(2))).lessThan(0.5)
      If(hasA.or(hasB).and(s.greaterThan(0)), () => {
        // At either end of a track one record is missing: run on straight.
        const p0 = select(hasA, a.xyz, vec3(b.x.sub(b.y.mul(spacing)), b.y, b.z)).toVar()
        const p1 = select(hasB, b.xyz, vec3(a.x.add(a.y.mul(spacing)), a.y, a.z)).toVar()
        // Cubic Hermite through both centres with the recorded headings.
        const t2 = t.mul(t)
        const t3 = t2.mul(t)
        const h01 = t2.mul(3).sub(t3.mul(2))
        const centre = p0.x
          .mul(float(1).sub(h01))
          .add(p1.x.mul(h01))
          .add(p0.y.mul(t3.sub(t2.mul(2)).add(t)).mul(spacing))
          .add(p1.y.mul(t3.sub(t2)).mul(spacing))
        const heading = mix(p0.y, p1.y, t).toVar()
        const across = vec2(1, heading)
          .div(sqrt(heading.mul(heading).add(1)))
          .toVar()
        const pixel = max(abs(dot(dx, across)), abs(dot(dy, across))).toVar()
        const u = point.x.sub(centre).mul(across.x).toVar()
        const half = mix(p0.z, p1.z, t).toVar()
        const reach = abs(u).sub(half).toVar()
        If(reach.lessThan(0.7), () => {
          const wa = select(hasA, float(1).sub(t), float(0))
          const wb = select(hasB, t, float(0))
          const load = record(k, 1)
            .mul(wa)
            .add(record(k.add(1), 1).mul(wb))
            .toVar()
          const kind = record(k, 2)
            .mul(wa)
            .add(record(k.add(1), 2).mul(wb))
            .toVar()
          const present = wa.add(wb).toVar()
          // The shovel presses the track down over its last hand's width.
          const live = float(1)
            .sub(smoothstep(head.sub(0.3), head, s))
            .mul(smoothstep(0, 0.5, present))
            .toVar()
          const side = select(u.lessThan(0), float(-1), float(1)).toVar()
          const thrown = select(u.lessThan(0), load.z, load.w).mul(live).toVar()
          const tilt = load.y.div(max(half, 0.1).mul(2))
          const depth = max(0, load.x.mul(1.25).add(tilt.mul(clamp(u, half.negate(), half))))
            .mul(live)
            .toVar()
          const hard = kind.x
          const skid = kind.z.toVar()

          // Fresh snow breaks off in lumps, a firm bed is cut clean.
          const ragged = lumps.w.sub(0.5).mul(clamp(depth.mul(1.6).add(0.006), 0, 0.105))
          const e = reach.add(ragged).toVar()
          const wall = depth.mul(0.34).add(0.012).toVar()
          // Never sharper than a pixel, so distant walls do not crawl.
          const soft = max(wall, pixel.mul(0.85)).toVar()
          const q = clamp(e.div(soft).mul(0.5).add(0.5), 0, 1).toVar()
          const inside = float(1)
            .sub(q.mul(q).mul(float(3).sub(q.mul(2))))
            .toVar()
          const wallSlope = depth.mul(q).mul(float(1).sub(q)).mul(3).div(soft)

          // Steel edges leave a thin cut even on ice, deepest on the loaded side.
          const fine = float(1)
            .sub(smoothstep(0.004, 0.016, footprint))
            .toVar()
          const cut = abs(u).sub(half.sub(0.016)).div(0.009)
          const bite = clamp(load.y.mul(side).mul(10).add(0.55), 0.2, 1.4)
          const cutSlope = cut
            .mul(exp(cut.mul(cut).negate()))
            .mul(0.62)
            .mul(bite)
            .mul(fine)
            .mul(live)

          // Fine scratches drawn along the floor by the running base, and
          // ploughed ridges where a braking ski shudders sideways.
          const scratch = valueNoiseD(vec2(u.mul(88), s.mul(0.7))).y.mul(0.1)
          const waver = valueNoise(vec2(u.mul(3.1), s.mul(1.9)))
          const phase = s.mul(21).add(waver.mul(5))
          const chatter = cos(phase)
            .mul(skid)
            .mul(0.42)
            .mul(float(1).sub(smoothstep(0.02, 0.09, footprint)))

          // The bank of thrown snow rises just outside the wall.
          // The roll widens with the displaced load. Keep the crest
          // irregular along the run without sampling any new textures.
          const radius = clamp(thrown.mul(1.7).add(0.058), 0.058, 0.16).toVar()
          const x = max(e, 0).div(radius)
          const pile = thrown.mul(lumps.w.mul(2.2).add(0.47)).mul(waver.add(0.74))
          const bankSlope = pile
            .mul(exp(float(1).sub(x)))
            .mul(float(1).sub(x))
            .div(radius)
            .mul(float(1).sub(inside))

          // The two loaded steel edges leave deeper channels than the
          // bridge of snow between them. Broaden the pressure curve and
          // fade its normal as it approaches a pixel in the chase camera.
          const resolved = smoothstep(0.026, 0.105, pixel).oneMinus()
          // Soft snow holds a broken spine between the two pressure bands.
          // A skid shears this relief away, leaving the wider scraped bed.
          const ridge = smoothstep(0.035, 0.132, abs(u)).oneMinus()
            .mul(kind.y)
            .mul(skid.oneMinus())
            .mul(resolved)
            .mul(waver.mul(0.44).add(0.56))
            .toVar()
          const pressure = clamp(depth.mul(24), 0, 1).mul(resolved).mul(skid.mul(0.65).oneMinus()).toVar()
          const channel = reach.add(0.068).div(max(0.042, pixel)).toVar()
          const groove = exp(channel.mul(channel).negate()).mul(pressure).mul(inside).toVar()
          const grooveSlope = channel.mul(groove).mul(0.96)

          const du = side
            .mul(wallSlope.add(cutSlope).add(bankSlope).add(grooveSlope))
            .add(scratch.mul(fine).mul(inside).mul(live))
            .sub(tilt.mul(inside).mul(live))

          // Crumbs: a dense bank against the wall, thinning out to scattered lumps.
          const spread = thrown.mul(4.3).add(0.055)
          const outer = max(e, 0)
          const bank = exp(outer.div(spread).negate())
          const scattered = smoothstep(0.55, 0.8, lumps.w).mul(exp(outer.div(spread.mul(3)).negate()))
          const crumbs = clamp(thrown.mul(34), 0, 1)
            .mul(max(bank, scattered))
            .mul(float(1).sub(inside))
            .toVar()

          const packed = inside
            .mul(live)
            .mul(ridge.mul(0.65).oneMinus())
            .mul(clamp(depth.mul(70).add(hard.mul(0.3)).add(0.08), 0, 1))
            .toVar()
          const gradient = across
            .mul(du)
            .add(lumps.xy.mul(crumbs).mul(2.1))
            .add(vec2(0, chatter.mul(inside).mul(live)))
          relief.assign(vec4(gradient, packed, crumbs))

          // Sky lost behind the two walls, seen from the floor.
          const height = depth.add(thrown.mul(0.8)).toVar()
          const left = max(half.add(u), 0)
          const right = max(half.sub(u), 0)
          const walls = height.div(height.add(left).add(0.012)).add(height.div(height.add(right).add(0.012)))
          // Occlusion at the bottom of each groove survives diffuse skies.
          const shade = walls.mul(0.42).mul(inside).mul(ridge.oneMinus()).add(groove.mul(0.57))
          frame.assign(vec4(across, float(1).sub(min(shade, 1)), packed.mul(mix(0.35, 1, hard))))
          profile.assign(vec4(u, half, height, inside))
        })
      })
      return Track(relief, profile, frame)
    })()
}

/** Sunlight that clears the groove wall on its way to the floor (1 = lit). */
export function grooveShadow(track, L, normal) {
  const profile = track.get('profile')
  const across = dot(L.xz, track.get('frame').xy)
  const gap = max(select(across.greaterThan(0), profile.y.sub(profile.x), profile.y.add(profile.x)), 0)
  const climb = gap.mul(max(dot(L, normal), 0.02)).div(max(abs(across), 0.001))
  const lit = smoothstep(0.45, 1.15, climb.div(max(profile.z, 0.001)))
  return mix(float(1), lit, profile.w.mul(min(profile.z.mul(60), 1)))
}
