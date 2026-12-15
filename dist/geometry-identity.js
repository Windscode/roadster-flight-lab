// Geometry is stored in metres. Quantize only the signature, never contacts
// or positions used by the solver. Preserve array, object and shape order.
export const GEOMETRY_PRECISION = 1e-9;
export function canonicalGeometryJSON(geometry) {
  return JSON.stringify(geometry, (_key, value) =>
    typeof value === 'number' ? Math.round(value * 1e9) / 1e9 : value);
}
