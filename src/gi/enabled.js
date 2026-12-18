/** Opt-in baked irradiance. Default off so presets stay unchanged. */
export function giEnabled(search = typeof location !== 'undefined' ? location.search : '') {
  const params = new URLSearchParams(search)
  return params.get('gi') === '1'
}
