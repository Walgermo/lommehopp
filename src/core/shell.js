// One application shell for every mode: the frame loop, timing, pause and
// visibility, device loss, and the debug hooks. A mode plugs in a small
// lifecycle object; the shell owns requestAnimationFrame and the fixed-step
// clock (src/core/fixed-step.js), so every mode advances its simulation and
// interpolates its picture the same way ("Fix Your Timestep": accumulate
// real time, step whole ticks, render between the last two states).
//
// Frame order, each stage optional (see ModeLifecycle):
//   background → [held, lost or hidden: stop] → pre → throttle → update
//   → fixed steps (simulating, rate, stride, canStep, step) → late → render
//
// The renderer side (renderer creation, DPR and resize policy, adaptive
// resolution, shadow policy, prewarm) is src/core/render-host.js. This file
// has no Three.js import so it runs (and is tested) in Node.

import { fixedStep } from './fixed-step.js'
import { drawOutsideLoop, holdLoop } from '../gpu/shadow-policy.js'
import { installGameDebug } from '../debug-api.js'

/** step() result: stop stepping this frame but still update and render. */
export const BREAK = 'break'
/** step() result: stop stepping and drop the rest of the frame (the mode changed phase). */
export const ABORT = 'abort'

/**
 * @typedef {'break' | 'abort' | void | undefined} StepResult
 */

/**
 * The lifecycle a mode supplies. Every member except `render` is optional.
 * Times: `now` is the rAF timestamp in ms, `dt` seconds since the previous
 * frame (clamped to `maxDelta`).
 *
 * @typedef {object} ModeLifecycle
 * @property {string} name Mode name (`__GAME__.mode`).
 * @property {(shell: Shell) => (Promise<void> | void)} [load] Build the view and
 *   prewarm behind the loading state. The loop starts when it resolves.
 * @property {(error: unknown) => void} [fail] `load` threw: show a retry.
 * @property {(now: number, dt: number) => (boolean | void)} [background] Runs every
 *   frame, even hidden or held (menus drawn outside the game). `false` ends the frame.
 * @property {(dt: number, now: number) => (boolean | void)} [pre] Runs every visible
 *   frame before throttling (pause screens, held films). `true` ends the frame.
 * @property {(now: number) => number} [throttle] Minimum ms since the last drawn
 *   frame (idle menus); 0 draws every frame, Infinity draws none.
 * @property {(dt: number, now: number) => (boolean | void)} [update] Variable-rate
 *   logic before the fixed steps. `false` ends the frame.
 * @property {() => boolean} [simulating] Whether the fixed-step simulation runs this frame.
 * @property {() => number} [rate] Simulation time scale (slow motion), default 1.
 * @property {() => number} [stride] Variable step threshold in clock units
 *   (Krasj and Hytta step every 1/pace ticks); default the clock's fixed dt.
 * @property {() => boolean} [canStep] Checked before each step (run not finished).
 * @property {() => StepResult} [step] One fixed tick: read input, advance the simulation.
 * @property {(dt: number, now: number) => (boolean | void)} [late] After the steps (HUD,
 *   audio, finish). `false` ends the frame without drawing.
 * @property {(alpha: number, dt: number, now: number) => void} render Draw, `alpha`
 *   the interpolation fraction between the last two ticks.
 * @property {() => Promise<void> | undefined} [afterRender] Wait for queue space before requesting another frame.
 * @property {() => void} [resize] Window resized.
 * @property {(reason: 'hidden' | 'blur' | 'lost') => void} [pause]
 * @property {(reason: 'visible') => void} [resume]
 * @property {(event: { persisted: boolean }) => void} [dispose] `pagehide`.
 * @property {ModeDebug} [debug] Debug adapter (installed when the mode is ready).
 */

/**
 * The per-mode part of `window.__GAME__` (src/debug-api.js). The shell adds
 * `mode`, `ready`, `canvas`, `renderer` and `setPaused` uniformly.
 *
 * @typedef {object} ModeDebug
 * @property {() => object} state
 * @property {() => object | null} [camera]
 * @property {string[] | (() => string[])} [scenes]
 * @property {(name: string) => object} [setScene] Jump to a named scene and draw it once.
 * @property {(held: boolean) => void} [paused] Extra work when a test holds the loop.
 * @property {() => boolean} [ready] Extra readiness condition.
 * @property {() => boolean} [motionBlur]
 * @property {(on: boolean) => void} [setMotionBlur]
 * @property {object[]} [bookmarks]
 */

/**
 * @typedef {object} ShellOptions
 * @property {HTMLCanvasElement | null} [canvas] Receives `rendererlost` (src/gpu/renderer-recovery.js).
 * @property {number} [dt=1] Fixed step in clock units.
 * @property {number} [units=1] Clock units per second of real time (HZ for tick clocks).
 * @property {number} [maxDelta=0.1] Longest frame interval counted, in seconds.
 * @property {number} [maxSteps=Infinity] Steps per frame before the backlog is dropped.
 * @property {boolean} [pauseOnBlur=false] Call `pause('blur')` when the window loses focus.
 * @property {boolean} [pauseOnHidden=true] Call `pause('hidden')` when the tab is hidden.
 * @property {boolean} [carry=true] Throttled frames add their time to the next drawn
 *   frame. Off: their time is dropped (the main game's touch idle throttle).
 * @property {boolean} [autoStart=true] Start the loop when `load` resolves (Skistua
 *   starts and stops it with its dialog instead).
 * @property {{ renderer?: any } | null} [host] Render host (src/core/render-host.js) for `__GAME__.renderer`.
 * @property {Window & typeof globalThis} [window] For tests.
 * @property {Document} [document] For tests.
 */

/**
 * @typedef {object} Shell
 * @property {ModeLifecycle} mode
 * @property {ReturnType<typeof fixedStep>} clock
 * @property {boolean} loaded
 * @property {boolean} running
 * @property {boolean} held Held by a test (`__GAME__.setPaused`).
 * @property {boolean} lost The renderer's device was lost.
 * @property {number} last Timestamp of the previous frame (ms).
 * @property {{ renderer?: any } | null} host
 * @property {() => Promise<void>} boot Run `load`, install debug hooks, start the loop.
 * @property {() => void} start Start (or restart) the frame loop.
 * @property {() => void} stop
 * @property {(now?: number) => void} frame Run one frame now (tests, benches).
 * @property {(held: boolean) => void} setHeld
 * @property {(now?: number) => void} retime Restart frame timing (after a pause or menu).
 * @property {(extra?: Partial<ModeDebug>) => object | null} installDebug
 */

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x)

/**
 * @param {ModeLifecycle} mode
 * @param {ShellOptions} [options]
 * @returns {Shell}
 */
export function createShell(mode, options = {}) {
  const {
    canvas = null,
    dt = 1,
    units = 1,
    maxDelta = 0.1,
    maxSteps = Infinity,
    pauseOnBlur = false,
    pauseOnHidden = true,
    carry: carryThrottled = true,
    autoStart = true,
    window: win = globalThis.window,
    document: doc = globalThis.document,
  } = options
  const clock = fixedStep(dt, maxSteps)
  const raf = (/** @type {FrameRequestCallback} */ f) => win.requestAnimationFrame(f)
  let carry = 0,
    drawn = -Infinity,
    request = 0,
    generation = 0,
    listening = false

  /** @type {Shell} */
  const shell = {
    mode,
    clock,
    loaded: false,
    running: false,
    held: false,
    lost: false,
    last: 0,
    host: options.host ?? null,
    async boot() {
      try {
        await mode.load?.(shell)
      } catch (error) {
        if (!mode.fail) throw error
        mode.fail(error)
        return
      }
      shell.loaded = true
      listen()
      if (mode.debug) shell.installDebug()
      if (autoStart) shell.start()
    },
    start() {
      listen()
      if (shell.running) return
      shell.running = true
      shell.last = win.performance?.now() ?? 0
      request = raf(loop)
    },
    stop() {
      generation++
      shell.running = false
      win.cancelAnimationFrame?.(request)
    },
    frame(now = win.performance.now()) {
      run(now)
    },
    setHeld(value) {
      shell.held = value
      holdLoop(value)
      mode.debug?.paused?.(value)
    },
    retime(now = win.performance?.now() ?? 0) {
      shell.last = now
      drawn = now
      carry = 0
    },
    installDebug(extra = {}) {
      const adapter = { ...mode.debug, ...extra }
      const scenes = adapter.scenes
      return installGameDebug({
        mode: mode.name,
        ready: () => shell.loaded && (adapter.ready?.() ?? true),
        state: () => ({ ...adapter.state?.(), hold: shell.held }),
        camera: adapter.camera,
        canvas: () => canvas,
        renderer: () => shell.host?.renderer ?? null,
        get scenes() {
          return typeof scenes === 'function' ? scenes() : scenes
        },
        // One draw outside the loop: its shadow maps must not be taken for last frame's.
        setScene: adapter.setScene && ((name) => drawOutsideLoop(() => adapter.setScene(name))),
        setPaused: (held) => shell.setHeld(held),
        motionBlur: adapter.motionBlur,
        setMotionBlur: adapter.setMotionBlur,
        bookmarks: adapter.bookmarks,
      })
    },
  }

  function listen() {
    if (listening) return
    listening = true
    doc?.addEventListener('visibilitychange', () => {
      shell.retime()
      if (doc.hidden) {
        if (pauseOnHidden) mode.pause?.('hidden')
      } else mode.resume?.('visible')
    })
    if (pauseOnBlur) win.addEventListener('blur', () => mode.pause?.('blur'))
    if (mode.resize) win.addEventListener('resize', () => mode.resize())
    if (mode.dispose) win.addEventListener('pagehide', (e) => mode.dispose({ persisted: e.persisted }))
    canvas?.addEventListener('rendererlost', () => {
      // Three stops issuing work to a lost device; so does the loop.
      shell.lost = true
      mode.pause?.('lost')
    })
  }

  function loop(now) {
    if (!shell.running) return
    if (!mode.afterRender) {
      request = raf(loop)
      run(now)
      return
    }
    const id = generation
    const wait = run(now)
    function resume() {
      if (shell.running && id === generation) request = raf(loop)
    }
    if (wait) {
      win.__LOMMEHOPP_BENCH__?.waitForFrame?.(wait)
      wait.then(resume, resume)
    } else resume()
  }

  function run(now) {
    let delta = clamp((now - shell.last) / 1000, 0, maxDelta)
    shell.last = now
    if (mode.background?.(now, delta) === false) return
    if (shell.held || shell.lost || doc?.hidden) {
      carry = 0
      return
    }
    if (mode.pre?.(delta, now) === true) {
      carry = 0
      return
    }
    const gap = mode.throttle?.(now) ?? 0
    if (gap > 0) {
      carry += delta
      if (now - drawn < gap) {
        if (!carryThrottled) carry = 0
        return
      }
      delta = Math.min(carry, maxDelta)
    }
    drawn = now
    carry = 0
    if (mode.update?.(delta, now) === false) return
    if (mode.simulating?.()) {
      clock.add(delta * units * (mode.rate?.() ?? 1))
      for (;;) {
        if (mode.stride) clock.dt = mode.stride()
        if (!clock.due() || mode.canStep?.() === false) break
        clock.consume()
        const result = mode.step?.()
        if (result === ABORT) return
        if (result === BREAK) break
      }
    }
    if (mode.late?.(delta, now) === false) return
    mode.render(clock.alpha, delta, now)
    return mode.afterRender?.()
  }

  return shell
}

/**
 * Create and boot a shell. The usual entry point of a mode's main module.
 *
 * @param {ModeLifecycle} mode
 * @param {ShellOptions} [options]
 */
export function runMode(mode, options) {
  const shell = createShell(mode, options)
  shell.boot()
  return shell
}
