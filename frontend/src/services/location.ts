/**
 * Pure location rules for checkout. They mirror the database so the customer sees what the server will do:
 *  - _distance_km (06_order_functions.sql): haversine, earth radius 6371 km, rounded to 0.01 km
 *  - place_order (09_fix_checkout_flow.sql): delivery only when the NEAREST store is within 30 km,
 *    then the nearest store that has every line in full (and is itself within 30 km) delivers.
 * The server re-checks everything; these helpers only drive the UI.
 */
import type { Branch } from '../types/shop';

export type Coords = { lat: number; lng: number };
export type RankedBranch<T extends Branch = Branch> = { branch: T; distanceKm: number | null };

/** c_max_distance_km in place_order */
export const MAX_DELIVERY_KM = 30;

const toRad = (deg: number) => deg * Math.PI / 180;

export function distanceKm(from: Coords | null | undefined, to: Pick<Branch, 'latitude' | 'longitude'>): number | null {
  if (!from || to.latitude == null || to.longitude == null) return null;
  const dLat = toRad(to.latitude - from.lat), dLng = toRad(to.longitude - from.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(from.lat)) * Math.cos(toRad(to.latitude)) * Math.sin(dLng / 2) ** 2;
  return Math.round(6371 * 2 * Math.asin(Math.sqrt(h)) * 100) / 100;
}

/** "850 m", "2,3 km", "12 km" */
export function formatDistance(km: number): string {
  if (km < 1) return Math.max(10, Math.round(km * 100) * 10) + ' m';
  if (km < 10) return (Math.round(km * 10) / 10).toString().replace('.', ',') + ' km';
  return Math.round(km) + ' km';
}

/** Nearest first; stores without coordinates keep their order at the end. Without coords the order is unchanged. */
export function rankBranches<T extends Branch>(branches: readonly T[], coords: Coords | null): RankedBranch<T>[] {
  const ranked = branches.map((branch, index) => ({ branch, distanceKm: distanceKm(coords, branch), index }));
  if (coords) ranked.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) || a.index - b.index);
  return ranked.map(({ branch, distanceKm: d }) => ({ branch, distanceKm: d }));
}

export type DeliveryPlan =
  | { kind: 'no-location' }
  | { kind: 'out-of-area'; nearestKm: number }
  | { kind: 'no-stock' }
  | { kind: 'ok'; branch: Branch; distanceKm: number | null };

/** Which store would deliver to these coordinates, following place_order. */
export function planDelivery(branches: readonly Branch[], coords: Coords | null, canFulfill: (branchId: string) => boolean): DeliveryPlan {
  if (!coords) return { kind: 'no-location' };
  const ranked = rankBranches(branches, coords);
  const nearest = ranked.find(item => item.distanceKm != null)?.distanceKm;
  if (nearest != null && nearest > MAX_DELIVERY_KM) return { kind: 'out-of-area', nearestKm: nearest };
  const pick = ranked.find(item => canFulfill(item.branch.id) && (item.distanceKm == null || item.distanceKm <= MAX_DELIVERY_KM));
  return pick ? { kind: 'ok', branch: pick.branch, distanceKm: pick.distanceKm } : { kind: 'no-stock' };
}

/** Subset of expo-location's LocationGeocodedAddress used to prefill the delivery address. */
export type GeocodedAddress = {
  name?: string | null; streetNumber?: string | null; street?: string | null; district?: string | null;
  subregion?: string | null; city?: string | null; region?: string | null;
};

/** "12 Lê Lợi, Bến Nghé, Quận 1, Thành phố Hồ Chí Minh" — skips empty and repeated parts. */
export function formatGeocodedAddress(address: GeocodedAddress | null | undefined): string {
  if (!address) return '';
  const street = [address.streetNumber, address.street].filter(Boolean).join(' ').trim();
  const parts = [street || address.name, address.district, address.subregion, address.city ?? address.region];
  const seen = new Set<string>();
  return parts.map(part => part?.trim() ?? '').filter(part => {
    const key = part.toLowerCase();
    if (!part || seen.has(key)) return false;
    seen.add(key); return true;
  }).join(', ');
}

/** Stable text for an idempotency signature: ~1 m precision, so GPS jitter below that keeps the same key. */
export const coordsKey = (coords: Coords | null | undefined) => coords ? coords.lat.toFixed(5) + ',' + coords.lng.toFixed(5) : '';
