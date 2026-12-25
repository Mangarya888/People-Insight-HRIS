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
  APPROVAL_REQUIRED: 'Periode payroll memiliki proses persetujuan Enterprise yang belum disetujui.',
  SELF_APPROVAL_FORBIDDEN: 'Anda tidak dapat menyetujui pengajuan milik sendiri.',
  DUPLICATE_APPROVAL_INSTANCE: 'Masih terdapat proses persetujuan aktif untuk periode ini.',
  CROSS_COMPANY_FORBIDDEN: 'Data berada di luar otorisasi perusahaan aktif Anda.',
  MISSING_SALARY: 'Komponen gaji belum lengkap untuk seluruh karyawan yang memenuhi syarat.',
  UPLOAD_INVALID: 'File tidak sesuai jenis atau batas ukuran yang diizinkan.',
  NETWORK_ERROR: 'Koneksi terganggu. Periksa apakah perubahan sudah tercatat sebelum mencoba lagi.',
  VALIDATION_FAILED: 'Periksa kembali data yang Anda masukkan.',
  POLICY_IMMUTABLE: 'Aturan kebijakan yang sudah digunakan tidak dapat diubah. Buat versi kebijakan baru.',
  LEAVE_TYPE_IMMUTABLE: 'Jenis izin sistem atau yang sudah dipakai tidak dapat diubah pada field ini.',
  POLICY_BOUNDARY_CROSSED: 'Rentang tanggal izin melewati batas berlaku penugasan atau kebijakan.',
  POLICY_NOT_ASSIGNED: 'Karyawan belum memiliki penugasan kebijakan cuti aktif untuk periode ini.',
  POLICY_SNAPSHOT_REQUIRED: 'Pengajuan legacy belum memiliki snapshot kebijakan. Kaitkan kebijakan terlebih dahulu.',
  INSUFFICIENT_LEAVE_BALANCE: 'Saldo cuti tidak mencukupi untuk jumlah hari kerja yang diajukan.',
  ELIGIBILITY_FAILED: 'Karyawan tidak memenuhi syarat kelayakan kebijakan pada tanggal efektif.',
  IDEMPOTENCY_CONFLICT: 'Konflik idempotensi: periode/kunci transaksi sudah pernah diproses dengan parameter berbeda.',
  REVERSAL_EXCEEDS_ALLOCATION: 'Jumlah reversal melebihi sisa alokasi yang dapat dikembalikan.',
  REVERSAL_EXCEEDS_LEDGER: 'Total reversal melebihi nilai transaksi debit asal.',
  ALLOCATION_EXCEEDS_DEBIT: 'Total alokasi melebihi nilai transaksi debit.',
  ALLOCATION_EXCEEDS_CREDIT: 'Total alokasi melebihi sisa lot kredit.',
  CROSS_ENTITY_VIOLATION: 'Transaksi tidak boleh menghubungkan karyawan atau jenis cuti yang berbeda.',
  LEDGER_IMMUTABLE: 'Catatan buku besar saldo bersifat permanen dan tidak dapat diubah.',
  DAY_OFF_SCHEDULED: 'Hari ini merupakan jadwal libur Anda. Absensi reguler tidak tersedia.',
  SCHEDULE_CONFLICT: 'Jadwal bertentangan dengan jadwal berdekatan atau catatan absensi yang sudah ada.',
  SCHEDULE_LOG_IMMUTABLE: 'Riwayat perubahan jadwal bersifat permanen dan tidak dapat diubah.',
  OVERTIME_OVERLAP: 'Rentang waktu lembur bertumpang tindih dengan pengajuan lembur lain.',
  OVERTIME_UNVERIFIED: 'Lembur belum memenuhi verifikasi check-in/check-out lengkap atau durasi minimum.',
  OVERTIME_LOG_IMMUTABLE: 'Riwayat persetujuan lembur bersifat permanen dan tidak dapat diubah.',
  CORRECTION_DUPLICATE: 'Masih terdapat pengajuan koreksi absensi aktif untuk tanggal tersebut.',
  CORRECTION_LOG_IMMUTABLE: 'Riwayat koreksi absensi bersifat permanen dan tidak boleh diubah.',
  RBAC_AUDIT_IMMUTABLE: 'Log audit kontrol akses bersifat permanen dan tidak boleh diubah.',
  UNAUTHENTICATED: 'Sesi Anda berakhir. Silakan masuk kembali.',
  SOD_VIOLATION: 'Pemohon revisi payroll tidak diperbolehkan menyetujui revisinya sendiri (Segregation of Duties).',
  SOURCE_NOT_FINALIZED: 'Aksi ini hanya tersedia untuk periode atau run payroll berstatus final.',
  RUN_FINALIZED: 'Off-cycle payroll run telah final dan bersifat immutable.',
  REVISION_FINALIZED: 'Revision payroll run telah final dan bersifat immutable.',
  BANK_BATCH_IMMUTABLE: 'Log batch transfer bank simulasi bersifat permanen dan append-only.',
  DUPLICATE_SETTLEMENT: 'Data offboarding ini sudah memiliki run final settlement.',
  INVALID_IDEMPOTENCY_KEY: 'Kunci idempotensi transaksi minimal 4 karakter.',
  RULE_SET_MISSING: 'Aturan tarif statutory aktif tidak ditemukan untuk periode ini.',
  SSRF_BLOCKED: 'URL tujuan metadata atau link-local diblokir demi keamanan (SSRF protection).',
  INVALID_WEBHOOK_URL: 'URL webhook wajib menggunakan https:// atau http://127.0.0.1.',
  DELIVERY_LOG_IMMUTABLE: 'Log percobaan pengiriman webhook bersifat permanen dan append-only.',
  INVALID_REPLAY_REASON: 'Alasan replay dead-letter minimal 5 karakter.',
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
