// Existing 1/e radii on snow in course units (8 cm each). The Gaussian's
// integral equals the area of a disk with radius sqrt(across * along).
export const CONTACT_ACROSS = 0.236
export const CONTACT_ALONG = 0.725

// Cosine-weighted sky fraction blocked by that disk over its centre:
// sin²(atan(radius / height)). Vertical gap approximates normal clearance.
export function skiContact(air) {
  const radiusSquared = CONTACT_ACROSS * CONTACT_ALONG
  return radiusSquared / (radiusSquared + air * air)
}
