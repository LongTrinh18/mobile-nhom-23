import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Platform } from 'react-native';
import * as Location from 'expo-location';
import { formatGeocodedAddress, type Coords } from '../../services/location';

export type DeviceLocation =
  | { status: 'idle' | 'locating'; coords: Coords | null; message: null }
  | { status: 'ready'; coords: Coords; message: null }
  | { status: 'denied' | 'unavailable' | 'error'; coords: null; message: string };

const TIMEOUT_MS = 15000;
/** A fix this recent is good enough to rank stores, and returns instantly. */
const LAST_KNOWN_MAX_AGE_MS = 2 * 60 * 1000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); });
  });
}

/**
 * Foreground location, asked only when the customer taps a button (never on screen open).
 * Works in Expo Go and on web (browser geolocation); no background tracking.
 */
export function useDeviceLocation() {
  const [state, setState] = useState<DeviceLocation>({ status: 'idle', coords: null, message: null });
  const mounted = useRef(true);
  const request = useRef(0);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const locate = useCallback(async (): Promise<Coords | null> => {
    const id = ++request.current;
    const done = (next: DeviceLocation) => { if (mounted.current && request.current === id) setState(next); return next.coords; };
    setState(prev => ({ status: 'locating', coords: prev.coords, message: null }));
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== Location.PermissionStatus.GRANTED) {
        return done({ status: 'denied', coords: null, message: permission.canAskAgain === false
          ? 'Ứng dụng chưa được cấp quyền vị trí. Mở Cài đặt để bật quyền, hoặc tự chọn cửa hàng.'
          : 'Bạn chưa cho phép dùng vị trí. Bạn vẫn có thể tự chọn cửa hàng.' });
      }
      if (!(await Location.hasServicesEnabledAsync())) {
        return done({ status: 'unavailable', coords: null, message: 'Định vị (GPS) trên máy đang tắt. Bật định vị rồi thử lại.' });
      }
      const recent = await Location.getLastKnownPositionAsync({ maxAge: LAST_KNOWN_MAX_AGE_MS }).catch(() => null);
      const position = recent ?? await withTimeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), TIMEOUT_MS);
      return done({ status: 'ready', coords: { lat: position.coords.latitude, lng: position.coords.longitude }, message: null });
    } catch (e) {
      const timedOut = e instanceof Error && e.message === 'timeout';
      return done({ status: 'error', coords: null, message: timedOut
        ? 'Chưa lấy được vị trí (quá thời gian chờ). Ra chỗ thoáng hoặc thử lại.'
        : 'Chưa lấy được vị trí. Vui lòng thử lại.' });
    }
  }, []);

  const clear = useCallback(() => { ++request.current; setState({ status: 'idle', coords: null, message: null }); }, []);
  const openSettings = useCallback(() => { void Linking.openSettings().catch(() => {}); }, []);

  return { ...state, locate, clear, openSettings, canOpenSettings: Platform.OS !== 'web' && state.status === 'denied' };
}

/** Street address for coordinates (Android / iOS only; returns '' on web or when the lookup fails). */
export async function addressForCoords(coords: Coords): Promise<string> {
  if (Platform.OS === 'web') return '';
  try {
    const [first] = await withTimeout(Location.reverseGeocodeAsync({ latitude: coords.lat, longitude: coords.lng }), TIMEOUT_MS);
    return formatGeocodedAddress(first);
  } catch { return ''; }
}
