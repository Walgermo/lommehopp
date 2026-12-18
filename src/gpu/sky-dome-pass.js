/**
 * Re-export atmosphere / sky helpers. Prefer `./atmosphere-pass.js`.
 */
export {
  hideAtmosphere,
  hideSkyDomeAtmosphere,
  beginDepthlessAtmosphereCapture,
  beginDepthlessSkyCapture,
  endDepthlessAtmosphereCapture,
  endDepthlessSkyCapture,
  forEachAtmosphereMesh,
  forEachSkyDomeMesh,
  isAtmosphereMaterial,
  isSkyDomeAtmosphereMaterial,
  makeAtmospherePass,
  makeAtmosphereCompositeBlit,
} from './atmosphere-pass.js'
