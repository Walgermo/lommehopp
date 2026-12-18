import {
  Fn,
  If,
  instanceIndex,
  instancedArray,
  textureStore,
  float,
  uint,
  uvec2,
  vec4,
  uniform,
} from 'three/tsl'
import { LinearFilter, StorageTexture } from 'three/webgpu'

/**
 * GPU pond wave field (WebGPU compute). Same linearized shallow-water update
 * as the CPU path in pond/water.js, packing height / slopes / foam into a
 * StorageTexture the surface samples — no per-step readback.
 *
 * Returns null when the renderer is not on a WebGPU backend (compute needs it).
 */
export function createWaveFieldGPU(renderer, { cols, rows, resolution, width, entry }) {
  if (!renderer?.backend?.isWebGPUBackend) return null

  const size = cols * rows
  const dt = 1 / 60
  const k = (6 * dt * resolution) ** 2
  const dx = (cols - 1) / width

  const heightA = instancedArray(size, 'float')
  const heightB = instancedArray(size, 'float')
  const foamBuf = instancedArray(size, 'float')

  const map = new StorageTexture(cols, rows)
  map.magFilter = map.minFilter = LinearFilter

  const kConst = uniform(k)
  const dxConst = uniform(dx)
  const resConst = uniform(resolution)
  const colsU = uniform(cols, 'uint')
  const rowsU = uniform(rows, 'uint')
  const entryU = uniform(entry)
  const widthU = uniform(width)

  const forceX = uniform(0)
  const forceS = uniform(0)
  const forceR = uniform(0)
  const forceAmp = uniform(0)
  const frothAmp = uniform(0)
  const doDisturb = uniform(0)

  // A→B: read h from A, previous from B, write next into B.
  const stepAtoB = Fn(() => {
    const i = instanceIndex
    const x = i.mod(colsU)
    const y = i.div(colsU)
    If(
      x
        .equal(uint(0))
        .or(y.equal(uint(0)))
        .or(x.equal(colsU.sub(uint(1))))
        .or(y.equal(rowsU.sub(uint(1)))),
      () => {
        /* fixed waterline */
      },
    ).Else(() => {
      const z = heightA.element(i)
      const bend = heightA
        .element(i.sub(uint(1)))
        .add(heightA.element(i.add(uint(1))))
        .add(heightA.element(i.sub(colsU)))
        .add(heightA.element(i.add(colsU)))
        .sub(z.mul(4))
      const next = z.add(z.sub(heightB.element(i)).mul(0.958)).add(kConst.mul(bend))
      heightB.element(i).assign(next)
      const foam = foamBuf.element(i)
      foam.assign(foam.mul(0.982).max(next.sub(0.023).mul(11).clamp(0, 1)))
    })
  })().compute(size)

  const stepBtoA = Fn(() => {
    const i = instanceIndex
    const x = i.mod(colsU)
    const y = i.div(colsU)
    If(
      x
        .equal(uint(0))
        .or(y.equal(uint(0)))
        .or(x.equal(colsU.sub(uint(1))))
        .or(y.equal(rowsU.sub(uint(1)))),
      () => {},
    ).Else(() => {
      const z = heightB.element(i)
      const bend = heightB
        .element(i.sub(uint(1)))
        .add(heightB.element(i.add(uint(1))))
        .add(heightB.element(i.sub(colsU)))
        .add(heightB.element(i.add(colsU)))
        .sub(z.mul(4))
      const next = z.add(z.sub(heightA.element(i)).mul(0.958)).add(kConst.mul(bend))
      heightA.element(i).assign(next)
      const foam = foamBuf.element(i)
      foam.assign(foam.mul(0.982).max(next.sub(0.023).mul(11).clamp(0, 1)))
    })
  })().compute(size)

  function makeDisturb(readPrev) {
    return Fn(() => {
      If(doDisturb.lessThan(0.5), () => {}).Else(() => {
        const i = instanceIndex
        const x = float(i.mod(colsU))
        const y = float(i.div(colsU))
        const u = forceX.add(widthU.mul(0.5)).mul(dxConst)
        const v = forceS.sub(entryU).mul(resConst)
        const r = forceR.mul(resConst).max(0.001)
        const q = x.sub(u).mul(x.sub(u)).add(y.sub(v).mul(y.sub(v))).div(r.mul(r))
        If(q.lessThan(1), () => {
          const lobe = float(1).sub(q.mul(4)).mul(float(1).sub(q).mul(float(1).sub(q)))
          readPrev.element(i).addAssign(forceAmp.mul(lobe))
          foamBuf.element(i).assign(foamBuf.element(i).add(frothAmp.mul(float(1).sub(q).mul(float(1).sub(q)))).min(1.3))
        })
      })
    })().compute(size)
  }

  const disturbA = makeDisturb(heightB) // when ping=0, B is previous
  const disturbB = makeDisturb(heightA)

  function makePack(readH) {
    return Fn(() => {
      const i = instanceIndex
      const x = i.mod(colsU)
      const y = i.div(colsU)
      If(y.lessThanEqual(uint(0)).or(y.greaterThanEqual(rowsU.sub(uint(1)))), () => {
        textureStore(map, uvec2(x, y), vec4(0.5, 0.5, 0.5, 0)).toWriteOnly()
      }).Else(() => {
        const z = readH.element(i)
        const gx = readH.element(i.add(uint(1))).sub(readH.element(i.sub(uint(1)))).mul(dxConst).mul(85)
        const gz = readH.element(i.sub(colsU)).sub(readH.element(i.add(colsU))).mul(resConst).mul(85)
        const foam = foamBuf.element(i)
        textureStore(
          map,
          uvec2(x, y),
          vec4(
            z.mul(320).add(128.5).div(255).clamp(0, 1),
            gx.add(128.5).div(255).clamp(0, 1),
            gz.add(128.5).div(255).clamp(0, 1),
            foam.mul(220).div(255).clamp(0, 1),
          ),
        ).toWriteOnly()
      })
    })().compute(size)
  }

  const packA = makePack(heightA)
  const packB = makePack(heightB)

  let ping = 0 // 0 → A is h; 1 → B is h

  const clear = Fn(() => {
    const i = instanceIndex
    heightA.element(i).assign(0)
    heightB.element(i).assign(0)
    foamBuf.element(i).assign(0)
    textureStore(map, uvec2(i.mod(colsU), i.div(colsU)), vec4(0.5, 0.5, 0.5, 0)).toWriteOnly()
  })().compute(size)

  return {
    map,
    cols,
    rows,
    gpu: true,
    disturb(x, s, radius, force, froth) {
      forceX.value = x
      forceS.value = s
      forceR.value = radius
      forceAmp.value = force
      frothAmp.value = froth
      doDisturb.value = 1
      renderer.compute(ping === 0 ? disturbA : disturbB)
      doDisturb.value = 0
    },
    step() {
      renderer.compute(ping === 0 ? stepAtoB : stepBtoA)
      ping ^= 1
    },
    upload() {
      renderer.compute(ping === 0 ? packA : packB)
    },
    reset() {
      renderer.compute(clear)
      ping = 0
    },
    dispose() {
      map.dispose()
      heightA.dispose?.()
      heightB.dispose?.()
      foamBuf.dispose?.()
    },
  }
}
