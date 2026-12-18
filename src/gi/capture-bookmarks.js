/**
 * Fixed camera bookmarks for GI before/after frames (Slice 0 harness).
 * GPU capture stays serialized with sibling lighting benches — this is data only.
 */
export const GI_CAPTURE_PRESETS = ['sol', 'skyet', 'natt']
export const GI_CAPTURE_TIER = 'kvalitet'

/** @type {{ id: string, mode: 'hopp', title: string, eye: number[], target: number[], fov: number }[]} */
export const GI_CAPTURE_BOOKMARKS = [
  {
    id: 'stadium-underside',
    mode: 'hopp',
    title: 'Stadium wood underside / contact',
    eye: [-0.4, 1.05, 2.2],
    target: [0, 0.55, -1.2],
    fov: 48,
  },
  {
    id: 'stadium-wall',
    mode: 'hopp',
    title: 'Retaining strip wall colour bleed',
    eye: [2.4, 1.35, -4.5],
    target: [1.0, 0.7, -6],
    fov: 42,
  },
  {
    id: 'open-piste',
    mode: 'hopp',
    title: 'Open landing snow (control)',
    eye: [0.2, 2.8, -18],
    target: [0, 0.4, -28],
    fov: 55,
  },
  {
    id: 'skier-mid',
    mode: 'hopp',
    title: 'Skier mid-inrun dynamic sample',
    eye: [1.6, 1.9, 4.5],
    target: [0, 0.9, -2],
    fov: 40,
  },
]

export function giCapturePlan() {
  return GI_CAPTURE_BOOKMARKS.flatMap((bookmark) =>
    GI_CAPTURE_PRESETS.map((weather) => ({
      bookmark: bookmark.id,
      weather,
      tier: GI_CAPTURE_TIER,
      // GI is default-on for kvalitet/ultra; ?gi=0 is debug-only escape.
      query: `?hopp&vaer=${weather}&grafikk=${GI_CAPTURE_TIER}`,
      controlQuery: `?hopp&vaer=${weather}&grafikk=${GI_CAPTURE_TIER}&gi=0`,
      eye: bookmark.eye,
      target: bookmark.target,
      fov: bookmark.fov,
      title: bookmark.title,
    })),
  )
}
