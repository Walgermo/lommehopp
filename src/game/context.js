// Services and actions of the main game shared by the modules in src/game/.
// src/main.js registers its bindings here with provide(); a module reads
// `game.scene`, calls `game.finish()` and so on. Each entry is a lazy getter,
// so a binding is read when used, never captured before it exists.

/** @type {Record<string, any>} */
export const game = {}

/**
 * Register lazily read bindings on `target`.
 * @param {Record<string, any>} target
 * @param {Record<string, () => any>} getters
 */
export function provide(target, getters) {
  for (const [name, get] of Object.entries(getters))
    Object.defineProperty(target, name, { get, enumerable: true, configurable: true })
  return target
}
