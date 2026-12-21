// The lens adds 0.58 m so a standing skier is focused at the chest.
// Macro, sluff, pause, photo, and the result orbit already subtract that
// offset before the subject is passed in. A fallen body is already at belly
// height, so the live crash camera subtracts once. Subtracting again after
// pause or result would put the focal plane under the ragdoll.

export const CHEST_OFFSET = 0.58

// `out` (reused by the caller every frame) avoids a clone per tumbling frame.
export function crashLensFocus(focus, { tumbled, chestCancelled }, out = focus.clone()) {
  if (tumbled && !chestCancelled) return out.set(focus.x, focus.y - CHEST_OFFSET, focus.z)
  return focus
}
