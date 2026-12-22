/**
 * Settle with `promise`, or reject after `ms`. For browser calls that can stay
 * pending forever (a GPU process that never answers, a decode that never ends).
 * The underlying work is not cancelled.
 *
 * @template T
 * @param {Promise<T> | T} promise
 * @param {number} ms
 * @param {string} what Named in the error.
 * @returns {Promise<T>}
 */
export function deadline(promise, ms, what) {
  let timer
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(what + ' timed out after ' + ms + ' ms')), ms)
    }),
  ]).finally(() => clearTimeout(timer))
}
