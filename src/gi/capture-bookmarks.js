/**
 * Classic hill at setScene('active-play'), tick 315. Focus on target.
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
    eye: [-3.57, -19.04, -33.65],
    target: [-4.38, -18.1, -32.65],
    fov: 52,
  },
  {
    id: 'stadium-wall',
    mode: 'hopp',
    title: 'Shaded retaining strip',
    eye: [-0.18, -3.78, -6],
    target: [-1.02, -4.58, -6.9],
    fov: 45,
  },
  {
    id: 'open-piste',
    mode: 'hopp',
    title: 'Open landing snow (control)',
    eye: [2, -19, -39],
    target: [2, -26.8, -45],
    fov: 55,
  },
  {
    id: 'skier-mid',
    mode: 'hopp',
    title: 'Skier mid-inrun dynamic sample',
    eye: [1.55, -11.33, -17.32],
    target: [0, -12.22, -19.05],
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
