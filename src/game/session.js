// Run and session state of the main game (Fjellside, Hoppbakke, Frikjøring),
// shared by the modules of src/game/ and src/main.js. One plain object instead
// of module-scope variables, so the HUD, replay, leaderboard and loop modules
// read and write the same run. Rendering never writes simulation state: the
// run `r` is advanced only by the fixed step (src/game/loop.js).

/**
 * @typedef {object} Session
 * @property {string} mode ready, countdown, run, coast or result.
 * @property {number} start Start position chosen at the gate.
 * @property {any} r The run being simulated, or the recorded frame being shown.
 * @property {number} elapsed Seconds of game time (sky, snow, idle motion).
 * @property {number} post Seconds since the run ended (coast, runout).
 * @property {boolean} paused Pause menu open during a run.
 * @property {number} dir Current input code (physics.js controls()).
 * @property {any[]} frames Recorded frames of the run (replays, tracks, highlights).
 * @property {[number, number][]} inputs Input log: [tick, input] pairs.
 * @property {boolean} replay Playing back the recorded run.
 * @property {boolean} personal The run set a new local record.
 * @property {any} authorization Leaderboard ticket for this run.
 * @property {string} runName Name the run is submitted under.
 * @property {number} attempt Increments per run; stale async results compare it.
 * @property {number} best Local best score.
 * @property {boolean} trigger Takeoff or hop pressed since the last step.
 * @property {number} quiet Seconds the ragdoll has been settled.
 * @property {number} lastHit Coast time of the last impact sound.
 * @property {boolean} resized The view needs a redraw (resize, menu, lighting).
 * @property {number} orbitTime Result orbit time.
 * @property {number} lastOrbit Timestamp of the last result orbit frame.
 * @property {number} pullback Start-gate pull-back animation, seconds left.
 * @property {string} selectedModel Rider model at the gate.
 * @property {any[]} cuts Replay highlight cuts.
 * @property {(() => void) | null} cancelFilm Stops the film being recorded.
 * @property {number} countdown Seconds into the start countdown.
 * @property {number} duration Countdown length.
 * @property {boolean} played A countdown already ran this visit.
 * @property {number} pauseOrbit Pause-screen orbit time.
 * @property {any} fallDetails Scored fall of the run.
 * @property {string} playerName
 * @property {any} drag Start-gate drag in progress.
 * @property {boolean} runningOut Hoppbakke runout glide after the landing.
 * @property {any} endReplay Broadcast replay after a jump.
 * @property {number} podium Podium place to celebrate.
 * @property {number} completeAt Time the score count completes.
 * @property {(((t: number) => any) | null) | undefined} showcase Picker-home showcase sampler, if running.
 * @property {number} showcaseStart Session time the showcase started.
 */

/** @type {Session} */
export const session = {
  mode: 'ready',
  start: 0,
  r: null,
  elapsed: 0,
  post: 0,
  paused: false,
  dir: 0,
  frames: [],
  inputs: [],
  replay: false,
  personal: false,
  authorization: undefined,
  runName: undefined,
  attempt: 0,
  best: 0,
  trigger: false,
  quiet: 0,
  lastHit: 0,
  resized: true,
  orbitTime: 0,
  lastOrbit: -Infinity,
  pullback: 0,
  selectedModel: undefined,
  cuts: [],
  cancelFilm: undefined,
  countdown: 0,
  duration: 0,
  played: false,
  pauseOrbit: 0,
  fallDetails: null,
  playerName: '',
  drag: null,
  runningOut: false,
  endReplay: null,
  podium: 0,
  completeAt: 0,
  showcase: undefined,
  showcaseStart: 0,
}
