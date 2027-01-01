// The worker grows its private linear memory once per chart size. All arithmetic
// matches the JS reference (f64, with f32 rounding at each chart write).
use std::slice;

struct Grid {
    w: usize,
    h: usize,
    step: f64,
    inv: f64,
    x0: f64,
    z0: f64,
}

impl Grid {
    #[inline(always)]
    fn inside(&self, x: f64, z: f64) -> bool {
        x >= self.x0
            && z >= self.z0
            && x <= self.x0 + (self.w - 1) as f64 * self.step
            && z <= self.z0 + (self.h - 1) as f64 * self.step
    }
    #[inline(always)]
    fn sample(&self, layer: &[f32], x: f64, z: f64) -> f64 {
        // Power-of-two texels have exact reciprocals. Keep division for
        // arbitrary grids to preserve the reference's rounding at boundaries.
        let coord = |d: f64, n: usize| {
            let t = if self.inv != 0. {
                d * self.inv
            } else {
                d / self.step
            };
            let last = n as f64 - 1.0001;
            if t < 0. {
                0.
            } else if t > last {
                last
            } else {
                t
            }
        };
        let u = coord(x - self.x0, self.w);
        let v = coord(z - self.z0, self.h);
        let (i, j) = (u as usize, v as usize);
        let (a, b) = (u - i as f64, v - j as f64);
        let k = j * self.w + i;
        let row = |k: usize| layer[k] as f64 * (1. - a) + layer[k + 1] as f64 * a;
        row(k) * (1. - b) + row(k + self.w) * b
    }
    fn slope(&self, layer: &[f32], x: f64, z: f64, e: f64) -> (f64, f64) {
        (
            (self.sample(layer, x + e, z) - self.sample(layer, x - e, z)) / (2. * e),
            (self.sample(layer, x, z + e) - self.sample(layer, x, z - e)) / (2. * e),
        )
    }
}

// Safety: the JS wrapper provisions a disjoint, aligned array of 16 ray fans
// followed by five contiguous float32 layers at the module's heap base.
#[no_mangle]
pub unsafe extern "C" fn trace(
    base: *const f64,
    w: usize,
    h: usize,
    step: f64,
    x0: f64,
    z0: f64,
    high: f64,
    dx: f64,
    dy: f64,
    dz: f64,
    flat: f64,
    rays: usize,
    stride: usize,
    sun_reach: f64,
    sky_reach: f64,
    sun_tan: f64,
) {
    let grid = Grid {
        w,
        h,
        step,
        inv: if step.to_bits().trailing_zeros() >= 52 {
            step.recip()
        } else {
            0.
        },
        x0,
        z0,
    };
    let dirs = slice::from_raw_parts(base, 32 * rays);
    let cw = (w - 1).div_ceil(stride) + 1;
    let ch = (h - 1).div_ceil(stride) + 1;
    let n = w * h;
    let layers = slice::from_raw_parts_mut(base.add(32 * rays) as *mut f32, 3 * n + 2 * cw * ch);
    let (ground, r) = layers.split_at_mut(n);
    let (top, r) = r.split_at_mut(n);
    let (sun, r) = r.split_at_mut(n);
    let (sky, bounce) = r.split_at_mut(cw * ch);
    for j in 0..h {
        let z = z0 + j as f64 * step;
        for i in 0..w {
            let k = j * w + i;
            let x = x0 + i as f64 * step;
            let y = ground[k] as f64;
            let end = if flat > 1e-6 {
                sun_reach.min((high - y) / (dy / flat) / flat)
            } else {
                0.
            };
            let mut t = step * 0.5;
            let mut open: f64 = if dy > 0. { 1. } else { 0. };
            while t < end && open > 0. {
                let (px, pz) = (x + dx * t, z + dz * t);
                if !grid.inside(px, pz) {
                    break;
                }
                let clear = y + 0.02 + dy * t - grid.sample(top, px, pz);
                open = open.min(0.5 + clear / (2. * sun_tan * t));
                t += (step * 0.5).max(clear * 0.5);
            }
            sun[k] = open.max(0.) as f32;
        }
    }
    for j in 0..ch {
        let z = z0 + (j * stride).min(h - 1) as f64 * step;
        for i in 0..cw {
            let x = x0 + (i * stride).min(w - 1) as f64 * step;
            let y = grid.sample(ground, x, z);
            let (gx, gz) = grid.slope(ground, x, z, step * 2.);
            let fan = ((i & 3) * 4 + (j & 3) * 7) % 16;
            let mut visibility = 0.;
            let mut indirect = 0.;
            for ray in 0..rays {
                let p = (fan * rays + ray) * 2;
                let (ax, az) = (dirs[p], dirs[p + 1]);
                let (mut best, mut hit, mut t, mut k) = (0., 0., step, 0.);
                while t < sky_reach {
                    let (px, pz) = (x + ax * t, z + az * t);
                    if !grid.inside(px, pz) {
                        break;
                    }
                    let slope = (grid.sample(top, px, pz) - y - 0.02) / t;
                    if slope > best {
                        best = slope;
                        hit = t
                    }
                    t += step * (1. + 0.18 * k);
                    k += 1.;
                }
                // sin(atan(slope)) squared, without two transcendental calls.
                let blocked = |s: f64| s * s / (1. + s * s);
                let hidden = (blocked(best) - blocked((gx * ax + gz * az).max(0.))).max(0.);
                visibility += 1. - hidden;
                if hidden > 0. {
                    let (px, pz) = (x + ax * hit, z + az * hit);
                    let (a, b) = grid.slope(top, px, pz, step);
                    let len = (a * a + 1. + b * b).sqrt();
                    let facing = (-a / len * dx + 1. / len * dy - b / len * dz).max(0.);
                    indirect += hidden / rays as f64 * facing * grid.sample(sun, px, pz);
                }
            }
            sky[j * cw + i] = (visibility / rays as f64) as f32;
            bounce[j * cw + i] = indirect.min(1.) as f32;
        }
    }
}
