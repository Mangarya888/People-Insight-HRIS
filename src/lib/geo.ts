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

export function getTodayInTimezoneISO(timeZone = 'Asia/Makassar'): string {
  const safeTz = timeZone && timeZone.trim() ? timeZone.trim() : 'Asia/Makassar';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: safeTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to Asia/Makassar below
  }
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
  }).format(new Date());
}

export function getTodayWitaISO(): string {
  return getTodayInTimezoneISO('Asia/Makassar');
}

/**
 * Pure calendar day arithmetic on `YYYY-MM-DD` strings without UTC `toISOString().slice` drift.
 */
export function addDaysISO(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  const outY = dt.getUTCFullYear();
  const outM = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const outD = String(dt.getUTCDate()).padStart(2, '0');
  return `${outY}-${outM}-${outD}`;
}

function computeOffsetMinutesAtInstant(instantMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(instantMs));
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? '0');
  const tzAsUtc = Date.UTC(
    pick('year'),
    pick('month') - 1,
    pick('day'),
    pick('hour'),
    pick('minute'),
    pick('second'),
  );
  return Math.round((tzAsUtc - instantMs) / 60_000);
}

/**
 * Returns the ISO-8601 UTC offset (e.g. `"+07:00"`, `"+08:00"`, `"+09:00"`) for `timeZone`
 * at the given local `dateStr` (`YYYY-MM-DD`) and `timeStr` (`HH:mm`).
 */
export function getTimezoneOffsetString(
  timeZone = 'Asia/Makassar',
  dateStr = '2026-01-01',
  timeStr = '00:00',
): string {
  const safeTz = timeZone && timeZone.trim() ? timeZone.trim() : 'Asia/Makassar';
  try {
    const [y, m, d] = dateStr.split('-').map(Number);
    const [hh, mm] = timeStr.split(':').map(Number);
    const utcGuess = Date.UTC(y || 2026, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0);
    const firstOffset = computeOffsetMinutesAtInstant(utcGuess, safeTz);
    const refinedInstant = utcGuess - firstOffset * 60_000;
    const offsetMinutes = computeOffsetMinutesAtInstant(refinedInstant, safeTz);
    const sign = offsetMinutes >= 0 ? '+' : '-';
    const abs = Math.abs(offsetMinutes);
    const offH = String(Math.floor(abs / 60)).padStart(2, '0');
    const offM = String(abs % 60).padStart(2, '0');
    return `${sign}${offH}:${offM}`;
  } catch {
    return '+08:00';
  }
}

export function buildLocalTimestampIso(
  dateStr: string,
  timeStr: string,
  timeZone = 'Asia/Makassar',
): string {
  const offset = getTimezoneOffsetString(timeZone, dateStr, timeStr);
  return `${dateStr}T${timeStr}:00${offset}`;
}

const TIMEZONE_SHORT_LABELS: Record<string, string> = {
  'Asia/Jakarta': 'WIB',
  'Asia/Pontianak': 'WIB',
  'Asia/Makassar': 'WITA',
  'Asia/Jayapura': 'WIT',
  'Asia/Singapore': 'SGT',
  UTC: 'UTC',
};

export function getTimezoneShortLabel(timeZone = 'Asia/Makassar'): string {
  const safeTz = timeZone && timeZone.trim() ? timeZone.trim() : 'Asia/Makassar';
  return TIMEZONE_SHORT_LABELS[safeTz] ?? safeTz;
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
    const label = TIMEZONE_SHORT_LABELS[safeTz];
    return label ? `${parts.replace(':', '.')} ${label}` : `${parts.replace(':', '.')} (${safeTz})`;
  } catch {
    const parts = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Makassar',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
    return `${parts.replace(':', '.')} WITA`;
  }
}
