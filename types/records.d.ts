// Shared records that cross module boundaries: the ski run state, input logs and
// verified results. Types only: nothing imports this at run time. Use it from JSDoc,
// e.g. `/** @param {import('../types/records.js').Run} r */`. types/contracts.js makes
// `npm run check` fail when the code and these shapes drift apart.

/** Lifecycle of a run. A run stops stepping once it is not 'running'. */
export type RunStatus = 'running' | 'finished' | 'crash'

/** One steering change in an input log: from `tick` on, the encoded `direction` applies. */
export type InputChange = [tick: number, direction: number]

/**
 * A run's whole input: changes in strictly increasing tick order, replayed at 120 Hz.
 * Direction encoding (src/physics.js step): steer = dir - 4 * round(dir / 4) in -1..1,
 * trim = round(dir / 4) in -1..1, and +16 requests a hop for one tick (11..21).
 * Hoppbakke uses -1/0/1 and a single 2 for the take-off.
 */
export type InputLog = InputChange[]

/** Fixed contact plate under the ski, see skiBase() in src/physics.js. */
export interface SkiSupport {
  hx: number
  hs: number
  unsupported?: boolean
  [key: string]: unknown
}

/** Ski run state from createRun() in src/physics.js, advanced in place by step()/stepSki(). */
export interface Run {
  /** Lateral position and distance along the course (model units, METRE = 0.08 m). */
  x: number
  s: number
  y: number
  vx: number
  v: number
  vy: number
  /** 120 Hz physics ticks since the start. */
  tick: number
  /** Elapsed time in ms, interpolated at the finish line. */
  ms: number
  stalled: number
  /** A RunStatus; typed as string because createRun() returns a plain literal. */
  status: RunStatus | (string & {})
  brushes: unknown[]
  /** Height above the snow; 0 when grounded. */
  air: number
  sink: number
  load: number
  resistance: number
  throwL: number
  throwR: number
  bed: unknown
  edgeDepth: number
  hard: number
  deep: number
  lean: number
  shock: number
  top: number
  flight: number
  longest: number
  /** Norwegian crash reason shown to the player; '' while the run is clean. */
  reason: string
  yaw: number
  pitch: number
  roll: number
  trim: number
  bank: number
  trimRate: number
  bankRate: number
  support: SkiSupport | null
  touchdown: number
  groundedTick: number
  hopBuffer: number
  hopLaunch: number
  /** Set during the run. */
  hopTick?: number
  rockTap?: { hit: [number, number, string, number, ...unknown[]] } | null
  contact?: { hit: [number, number, string, ...unknown[]] }
}

/** Body of a score submission (POST /api/scores and friends), validated by server.mjs. */
export interface RunSubmission {
  name: string
  /** Release position across the start, -9..9. */
  start: number
  inputs: InputLog
  /** Required for endless (tour) runs: the exact number of ticks played. */
  ticks?: number
  /** Fall scoring: which toy model fell. */
  model?: unknown
}

/** What the server accepts after re-simulating a submission. */
export interface VerifiedRun {
  name: string
  /** Time in ms, or points/centimetres depending on the board. */
  ms: number
  details?: { total: number; course?: string; [key: string]: unknown }
  ticks: number
  jumpCm?: number
}
