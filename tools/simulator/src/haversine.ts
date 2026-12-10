export type Position = { lat: number; lng: number };

const EARTH_RADIUS_M = 6_371_000;
const RAD_PER_DEGREE = Math.PI / 180;

export function haversineM(a: Position, b: Position): number {
  const deltaLat = (b.lat - a.lat) * RAD_PER_DEGREE;
  const deltaLng = (b.lng - a.lng) * RAD_PER_DEGREE;
  const h = Math.sin(deltaLat / 2) ** 2 +
    Math.cos(a.lat * RAD_PER_DEGREE) * Math.cos(b.lat * RAD_PER_DEGREE) * Math.sin(deltaLng / 2) ** 2;

  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(Math.min(1, h)));
}
