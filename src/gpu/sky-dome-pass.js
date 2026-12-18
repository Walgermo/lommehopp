/**
 * Re-export atmosphere helpers under the older sky-dome names.
 * Prefer importing from `./atmosphere-pass.js`.
 */
export {
  hideAtmosphere,
  hideSkyDomeAtmosphere,
  beginDepthlessAtmosphereCapture,
  beginDepthlessSkyCapture,
  endDepthlessAtmosphereCapture,
  endDepthlessSkyCapture,
  forEachAtmosphereMesh,
  isAtmosphereMaterial,
  makeAtmospherePass,
  makeAtmosphereCompositeBlit,
} from './atmosphere-pass.js'
