import { FRIENDLY_ERROR_MESSAGES, mapFriendlyError } from '@/lib/friendlyErrors';

export { FRIENDLY_ERROR_MESSAGES };

/**
 * Map server / RPC / network errors into safe, beginner-friendly Indonesian UI messages
 * without exposing raw SQL or PostgREST internals.
 */
export function mapServerError(error: unknown): string {
  return mapFriendlyError(
    error,
    'Terjadi kesalahan saat memproses permintaan. Silakan coba lagi.',
  );
}
