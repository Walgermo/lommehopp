// Construction-time switches for matching the same camera and geometry in comparisons.
// A whole stage can be disabled with ?realism=-placement,-wear,... alongside renderFeatures.
const flags = new Set(new URLSearchParams(globalThis.location?.search).get('realism')?.split(','))
export const detailEnabled = (feature, enabledByDefault = true) =>
  !flags.has('-' + feature) && (enabledByDefault || flags.has(feature))
