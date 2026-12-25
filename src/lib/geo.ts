const EARTH_RADIUS_M = 6_371_000;

export function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Haversine distance in meters (client estimate; server remains authoritative).
 */
export function calculateHaversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) ** 2;
  const clamped = Math.min(1, Math.max(0, a));
  return EARTH_RADIUS_M * 2 * Math.asin(Math.sqrt(clamped));
}

export interface BrowserPositionResult {
  latitude: number;
  longitude: number;
  accuracy: number;
  capturedAtMs: number;
}

export function requestBrowserLocation(): Promise<BrowserPositionResult> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Perangkat atau browser Anda tidak mendukung Geolocation.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          capturedAtMs: Date.now(),
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(
            new Error(
              'Izin lokasi belum diberikan. Aktifkan izin lokasi untuk situs ini lalu coba lagi.',
            ),
          );
        } else if (err.code === err.TIMEOUT) {
          reject(new Error('Permintaan lokasi melebihi batas waktu. Coba lagi di area terbuka.'));
        } else {
          reject(new Error('Lokasi tidak dapat diperoleh saat ini. Silakan coba lagi.'));
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 15000,
      },
    );
  });
}

export function getTodayWitaISO(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
  }).format(new Date());
}

export function formatTimeWita(isoTimestamp: string | null | undefined): string {
  if (!isoTimestamp) return '—';
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return '—';
  const parts = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Makassar',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
  return `${parts.replace(':', '.')} WITA`;
}

export function formatTimeInTimezone(
  isoTimestamp: string | null | undefined,
  timeZone = 'Asia/Makassar',
): string {
  if (!isoTimestamp) return '—';
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return '—';
  const safeTz = timeZone && timeZone.trim() ? timeZone.trim() : 'Asia/Makassar';
  try {
    const parts = new Intl.DateTimeFormat('id-ID', {
      timeZone: safeTz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
    return `${parts.replace(':', '.')} (${safeTz})`;
  } catch {
    const parts = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Makassar',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
    return `${parts.replace(':', '.')} (Asia/Makassar)`;
  }
}
