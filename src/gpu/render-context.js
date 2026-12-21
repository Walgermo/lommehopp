/**
 * Renderer lighting context (r188 `ao`, `shadow`, `indirectDiffuse`) from more
 * than one owner.
 *
 * `renderer.contextNode` holds one value. Screen AO and traced light both
 * add entries to it and come and go with the graphics tier, in any order, so
 * each registers a merge function here and the node is rebuilt from all of
 * them. Whatever was on the renderer before the first registration stays
 * at the bottom of the chain and is put back when the last one leaves.
 */
import { context } from 'three/tsl'

const STACK = Symbol('lommehoppRenderContext')

/**
 * @param {import('three/webgpu').Renderer} renderer
 * @param {(value: object) => object} merge returns `value` with this owner's entries merged in
 * @returns {() => void} remove
 */
export function addRenderContext(renderer, merge) {
  const stack = (renderer[STACK] ??= {
    base: renderer.contextNode,
    merges: [],
  })
  stack.merges.push(merge)
  rebuild(renderer, stack)
  return () => {
    const at = stack.merges.indexOf(merge)
    if (at < 0) return
    stack.merges.splice(at, 1)
    rebuild(renderer, stack)
  }
}

function rebuild(renderer, stack) {
  if (!stack.merges.length) {
    renderer.contextNode = stack.base
    delete renderer[STACK]
    return
  }
  let value = stack.base?.value ?? {}
  for (const merge of stack.merges) value = merge(value)
  renderer.contextNode = context(value)
}
