const ERROR_CODE_MESSAGES: Record<string, string> = {
  AUTH_REQUIRED: 'Sesi Anda berakhir. Silakan masuk kembali.',
  FORBIDDEN: 'Anda tidak memiliki akses untuk melakukan tindakan ini.',
  ACCOUNT_INACTIVE: 'Akun Anda tidak aktif. Hubungi pengelola akun.',
  OUTSIDE_RADIUS: 'Lokasi Anda berada di luar radius absensi kantor.',
  GPS_INACCURATE: 'Akurasi lokasi belum memenuhi batas 50 meter.',
  NOT_WORKDAY: 'Absensi hanya tersedia pada hari kerja Senin–Jumat.',
  ALREADY_CHECKED_IN: 'Absensi masuk hari ini sudah tercatat.',
  NO_CHECK_IN: 'Anda belum mencatat absensi masuk hari ini.',
  ALREADY_CHECKED_OUT: 'Absensi pulang hari ini sudah tercatat.',
  LEAVE_CONFLICT: 'Tanggal pengajuan atau absensi bertentangan dengan catatan yang sudah ada.',
  INVALID_STATUS: 'Status sudah berubah. Muat ulang data sebelum mencoba kembali.',
  PERIOD_FINALIZED: 'Periode payroll telah final. Nominal tidak dapat diubah.',
  MISSING_SALARY: 'Komponen gaji belum lengkap untuk seluruh karyawan yang memenuhi syarat.',
  UPLOAD_INVALID: 'File tidak sesuai jenis atau batas ukuran yang diizinkan.',
  NETWORK_ERROR: 'Koneksi terganggu. Periksa apakah perubahan sudah tercatat sebelum mencoba lagi.',
  VALIDATION_FAILED: 'Periksa kembali data yang Anda masukkan.',
};

/**
 * Map server / RPC / network errors into safe Indonesian UI messages without exposing SQL details.
 */
export function mapServerError(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message: unknown }).message)
        : String(error ?? '');

  if (raw.includes('VALIDATION_FAILED:')) {
    const detail = raw.split('VALIDATION_FAILED:')[1]?.trim();
    return detail || ERROR_CODE_MESSAGES.VALIDATION_FAILED;
  }

  for (const [code, message] of Object.entries(ERROR_CODE_MESSAGES)) {
    if (raw.includes(code)) {
      return message;
    }
  }

  if (/failed to fetch|network|timeout/i.test(raw)) {
    return ERROR_CODE_MESSAGES.NETWORK_ERROR;
  }

  return 'Terjadi kesalahan saat memproses permintaan. Silakan coba lagi.';
}
