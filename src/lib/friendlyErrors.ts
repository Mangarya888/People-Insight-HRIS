/**
 * Beginner-friendly Indonesian error mapper for PostgreSQL / Supabase RPC / network errors.
 * Never exposes raw SQL, stack traces, internal table constraints, or sensitive tokens.
 */

export const FRIENDLY_ERROR_MESSAGES: Record<string, string> = {
  // Mandatory beginner-friendly workflow & governance codes
  SOD_VIOLATION:
    'Pemisahan tugas (Segregation of Duties): Pemohon revisi payroll tidak diperbolehkan menyetujui revisinya sendiri. Minta rekan approver lain (mis. Finance Approver) untuk menyetujui.',
  SELF_APPROVAL_FORBIDDEN:
    'Anda tidak dapat menyetujui pengajuan milik sendiri. Silakan tunggu keputusan dari atasan langsung atau HR yang berwenang.',
  OUTSIDE_RADIUS:
    'Lokasi Anda berada di luar radius absensi kantor. Dekati area kantor atau periksa keakuratan GPS perangkat Anda sebelum mencoba lagi.',
  PERIOD_LOCKED:
    'Periode absensi ini sudah dikunci untuk perhitungan payroll. Gunakan pengajuan koreksi atau antrean penyesuaian pasca-kunci bila ada perubahan.',
  PERIOD_FINALIZED:
    'Periode payroll telah final dan terkunci permanen. Nominal tidak dapat diubah langsung; gunakan tab Revisi Terkontrol untuk penyesuaian susulan.',
  USE_APPROVAL_ENGINE:
    'Perusahaan ini menggunakan alur persetujuan berjenjang (Enterprise Approval Engine). Silakan proses keputusan melalui kotak masuk Persetujuan atau halaman Monitoring Approval.',
  CROSS_COMPANY_FORBIDDEN:
    'Data berada di luar otorisasi perusahaan aktif Anda. Periksa pilihan entitas pada Company Switcher di pojok kanan atas.',
  FORBIDDEN:
    'Anda tidak memiliki akses untuk melakukan tindakan ini. Hubungi administrator jika peran Anda memerlukan izin tersebut.',
  KEY_REVOKED:
    'API key ini sudah dicabut (revoked) dan tidak berlaku lagi. Terbitkan API key sintetis baru melalui menu Integrasi & Reliabilitas.',
  KEY_EXPIRED:
    'Masa berlaku API key ini telah berakhir. Terbitkan API key sintetis baru melalui menu Integrasi & Reliabilitas.',
  VALIDATION_FAILED:
    'Data yang dimasukkan belum sesuai. Periksa kembali kolom wajib dan format isian Anda.',
  OVERLAP_ASSIGNMENT_DATE:
    'Tanggal efektif penugasan harus lebih baru dari penugasan aktif terakhir dan tidak boleh tumpang tindih.',

  // Auth & session
  AUTH_REQUIRED: 'Sesi login Anda telah berakhir. Silakan masuk kembali.',
  UNAUTHENTICATED: 'Sesi login Anda telah berakhir. Silakan masuk kembali.',
  ACCOUNT_INACTIVE: 'Akun Anda tidak aktif. Hubungi tim HR atau pengelola akun perusahaan.',

  // Attendance, GPS & Scheduling
  GPS_INACCURATE:
    'Akurasi lokasi GPS belum memenuhi batas maksimal 50 meter. Coba aktifkan lokasi akurasi tinggi di dekat jendela atau ruang terbuka.',
  NOT_WORKDAY: 'Absensi reguler hanya tersedia pada hari kerja terjadwal.',
  DAY_OFF_SCHEDULED: 'Hari ini merupakan jadwal libur Anda sehingga absensi reguler tidak tersedia.',
  ALREADY_CHECKED_IN: 'Absensi masuk Anda untuk hari kerja ini sudah tercatat.',
  NO_CHECK_IN: 'Anda belum melakukan absensi masuk hari ini. Lakukan check-in terlebih dahulu.',
  ALREADY_CHECKED_OUT: 'Absensi pulang Anda untuk hari kerja ini sudah tercatat.',
  LEAVE_CONFLICT:
    'Tanggal yang dipilih bertabrakan dengan catatan absensi atau izin yang sudah ada.',
  SCHEDULE_CONFLICT:
    'Jadwal bertentangan dengan jadwal berdekatan atau catatan absensi yang sudah ada. Sesuaikan jam shift atau pilih tanggal lain.',
  OPTIMISTIC_LOCK_CONFLICT_409:
    'Jadwal telah diperbarui oleh pengguna lain. Muat ulang halaman untuk mengambil versi terbaru sebelum menyimpan.',
  SCHEDULE_LOG_IMMUTABLE: 'Riwayat perubahan jadwal bersifat permanen dan tidak dapat diubah.',
  CORRECTION_DUPLICATE:
    'Masih terdapat pengajuan koreksi absensi aktif untuk tanggal tersebut. Tunggu keputusan atau batalkan pengajuan sebelumnya.',
  CORRECTION_LOG_IMMUTABLE: 'Riwayat koreksi absensi bersifat permanen dan tidak boleh diubah.',

  // Overtime & Leave
  OVERTIME_OVERLAP: 'Rentang waktu lembur bertumpang tindih dengan pengajuan lembur lain.',
  OVERTIME_UNVERIFIED:
    'Lembur belum memenuhi verifikasi check-in/check-out lengkap atau durasi minimum. Pastikan absensi masuk dan pulang sudah tercatat.',
  OVERTIME_LOG_IMMUTABLE: 'Riwayat persetujuan lembur bersifat permanen dan tidak dapat diubah.',
  POLICY_IMMUTABLE:
    'Aturan kebijakan yang sudah digunakan tidak dapat diubah. Buat versi kebijakan baru.',
  LEAVE_TYPE_IMMUTABLE:
    'Jenis izin bawaan sistem atau yang sudah dipakai tidak dapat diubah pada kolom ini.',
  POLICY_BOUNDARY_CROSSED:
    'Rentang tanggal izin melewati batas berlaku penugasan atau kebijakan cuti. Sesuaikan tanggal pengajuan dalam masa berlaku kebijakan.',
  POLICY_NOT_ASSIGNED:
    'Karyawan belum memiliki penugasan kebijakan cuti aktif untuk periode ini. Hubungi HR untuk menugaskan kebijakan cuti.',
  POLICY_SNAPSHOT_REQUIRED:
    'Pengajuan lama belum memiliki snapshot kebijakan. Kaitkan kebijakan terlebih dahulu di menu Kebijakan Cuti.',
  INSUFFICIENT_LEAVE_BALANCE:
    'Saldo cuti tidak mencukupi untuk jumlah hari kerja yang diajukan. Periksa sisa kuota pada tab Saldo Cuti.',
  ELIGIBILITY_FAILED:
    'Karyawan belum memenuhi syarat masa kerja atau kelayakan kebijakan pada tanggal tersebut.',
  REVERSAL_EXCEEDS_ALLOCATION: 'Jumlah pengembalian saldo melebihi sisa alokasi yang tercatat.',
  REVERSAL_EXCEEDS_LEDGER: 'Total pengembalian saldo melebihi nilai transaksi debit asal.',
  ALLOCATION_EXCEEDS_DEBIT: 'Total alokasi melebihi nilai transaksi debit.',
  ALLOCATION_EXCEEDS_CREDIT: 'Total alokasi melebihi sisa kuota kredit.',
  CROSS_ENTITY_VIOLATION:
    'Transaksi tidak boleh menggabungkan karyawan atau jenis cuti yang berbeda.',
  LEDGER_IMMUTABLE: 'Catatan buku besar saldo bersifat permanen dan tidak dapat diubah.',

  // Payroll, Off-Cycle, Controlled Revision & Approvals
  PAYROLL_STALE:
    'Data sumber berubah sejak perhitungan terakhir. Jalankan Hitung Ulang terlebih dahulu.',
  MAKER_CHECKER_VIOLATION:
    'Pemisahan tugas: penghitung payroll tidak dapat menyetujui/memfinalisasi periode yang sama. Gunakan akun Admin/Finance berizin lain.',
  CONFLICT_ALREADY_DECIDED:
    'Pengajuan sudah diperbarui atau diputuskan oleh pengguna lain.',
  APPROVAL_REQUIRED:
    'Periode payroll memiliki proses persetujuan berjenjang yang belum selesai. Selesaikan persetujuan Finance Approver terlebih dahulu.',
  DUPLICATE_APPROVAL_INSTANCE:
    'Masih terdapat proses persetujuan aktif untuk dokumen atau periode ini.',
  MISSING_SALARY:
    'Komponen gaji belum lengkap untuk seluruh karyawan aktif. Lengkapi gaji pokok di tab Komponen Gaji terlebih dahulu.',
  SOURCE_NOT_FINALIZED:
    'Tindakan ini hanya tersedia untuk periode atau run payroll yang sudah berstatus Final.',
  RUN_FINALIZED: 'Off-cycle payroll run telah berstatus Final dan terkunci permanen.',
  REVISION_FINALIZED: 'Revision payroll run telah berstatus Final dan terkunci permanen.',
  BANK_BATCH_IMMUTABLE: 'Log batch transfer bank simulasi bersifat permanen (append-only).',
  DUPLICATE_SETTLEMENT: 'Data offboarding karyawan ini sudah memiliki perhitungan Final Settlement.',
  INVALID_IDEMPOTENCY_KEY:
    'Kode referensi unik (Idempotency Key) wajib diisi minimal 4 karakter.',
  RULE_SET_MISSING:
    'Aturan tarif pajak/statutory aktif belum ditemukan untuk periode dan negara entitas ini.',
  IDEMPOTENCY_CONFLICT:
    'Kode referensi transaksi (Idempotency Key) sudah pernah dipakai dengan parameter berbeda. Gunakan kode referensi baru.',

  // Integrations, Storage & Network
  SSRF_BLOCKED:
    'URL tujuan internal atau metadata cloud diblokir demi keamanan (SSRF protection). Gunakan URL HTTPS eksternal atau 127.0.0.1 untuk pengujian lokal.',
  INVALID_WEBHOOK_URL:
    'Format URL webhook wajib diawali https:// (atau http://127.0.0.1 untuk lingkungan uji lokal).',
  DELIVERY_LOG_IMMUTABLE: 'Log riwayat pengiriman webhook bersifat permanen (append-only).',
  INVALID_REPLAY_REASON:
    'Tuliskan alasan pengiriman ulang (Replay Dead-Letter) minimal 5 karakter untuk catatan audit.',
  RBAC_AUDIT_IMMUTABLE: 'Log audit hak akses bersifat permanen dan tidak boleh diubah.',
  UPLOAD_INVALID:
    'Format atau ukuran file belum sesuai ketentuan. Gunakan file JPG, PNG, atau PDF sesuai batas ukuran maksimum.',
  INVALID_STATUS:
    'Status data telah berubah di server. Muat ulang halaman lalu coba kembali.',
  NETWORK_ERROR:
    'Koneksi jaringan terputus sementara. Periksa koneksi internet Anda dan pastikan perubahan belum tercatat sebelum mencoba ulang.',
};

const KNOWN_FRIENDLY_VALUES = new Set(Object.values(FRIENDLY_ERROR_MESSAGES));

const TECHNICAL_LEAK_PATTERN =
  /\b(PGRST\d+|SQLSTATE|syntax error|violates (foreign key|unique|check) constraint|relation ".+" does not exist|null value in column|stack trace)\b/i;

const RAW_DB_ENUM_LABELS: ReadonlyArray<[RegExp, string]> = [
  [/\bmissing_checkin\b/g, 'Lupa Check-in'],
  [/\bmissing_checkout\b/g, 'Lupa Check-out'],
  [/\bwrong_checkin\b/g, 'Ubah Jam Masuk'],
  [/\bwrong_checkout\b/g, 'Ubah Jam Pulang'],
  [/\bboth_times\b/g, 'Koreksi Jam Masuk & Pulang'],
  [/\bupfront_annual\b/g, 'Kuota Penuh Awal Tahun'],
  [/\bmonthly_pro_rata\b/g, 'Akrual Prorata Bulanan'],
  [/\bmonthly_accrual\b/g, 'Akrual Bulanan'],
  [/\bhalf_up_2dp\b/g, 'Pembulatan Standar (2 Desimal)'],
  [/\bhalf_day_floor\b/g, 'Pembulatan Bawah Setengah Hari'],
  [/\bhalf_day_nearest\b/g, 'Pembulatan Terdekat Setengah Hari'],
];

export function sanitizeEnumTokensInMessage(message: string): string {
  let out = message;
  for (const [pattern, replacement] of RAW_DB_ENUM_LABELS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

function extractRawErrorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String((error as { message: unknown }).message ?? '');
  }
  return String(error ?? '');
}

export function extractErrorCode(error: unknown): string | null {
  const raw = extractRawErrorText(error);
  if (!raw) return null;
  if (raw.includes('VALIDATION_FAILED:')) return 'VALIDATION_FAILED';
  for (const code of Object.keys(FRIENDLY_ERROR_MESSAGES)) {
    if (raw.includes(code)) return code;
  }
  if (/PGRST116/i.test(raw)) return 'NOT_FOUND';
  if (/failed to fetch|networkerror|network request failed|timeout/i.test(raw)) {
    return 'NETWORK_ERROR';
  }
  return null;
}

export function isOptimisticLockConflictError(error: unknown): boolean {
  const raw = extractRawErrorText(error);
  if (!raw) return false;
  const code = extractErrorCode(error);
  if (code === 'CONFLICT_ALREADY_DECIDED' || code === 'OPTIMISTIC_LOCK_CONFLICT_409') {
    return true;
  }
  return /already_decided|sudah diperbarui atau diputuskan|sudah diproses pengguna lain|status data telah berubah di server/i.test(
    raw,
  );
}

/**
 * Translates raw RPC/PostgreSQL/network errors into clear, actionable Indonesian UI copy.
 * Safe to call on errors already mapped by service layers without losing message specificity.
 */
export function mapFriendlyError(
  error: unknown,
  fallback = 'Terjadi kesalahan saat memproses permintaan. Silakan periksa kembali data Anda atau coba beberapa saat lagi.',
): string {
  const raw = extractRawErrorText(error).trim();
  if (!raw) return fallback;

  if (KNOWN_FRIENDLY_VALUES.has(raw)) {
    return raw;
  }

  if (raw.includes('VALIDATION_FAILED:')) {
    const detail = raw.split('VALIDATION_FAILED:')[1]?.trim();
    if (detail && !TECHNICAL_LEAK_PATTERN.test(detail)) {
      return sanitizeEnumTokensInMessage(detail);
    }
    return FRIENDLY_ERROR_MESSAGES.VALIDATION_FAILED;
  }

  if (raw.includes('MISSING_SALARY:')) {
    const detail = raw.split('MISSING_SALARY:')[1]?.trim();
    if (detail && !TECHNICAL_LEAK_PATTERN.test(detail)) {
      return `Komponen gaji belum lengkap untuk karyawan yang aktif pada periode tersebut: ${detail}. Lengkapi di tab Komponen Gaji terlebih dahulu.`;
    }
    return FRIENDLY_ERROR_MESSAGES.MISSING_SALARY;
  }

  // Match longer/more specific codes first (e.g. CROSS_COMPANY_FORBIDDEN & SELF_APPROVAL_FORBIDDEN before FORBIDDEN)
  const orderedCodes = Object.keys(FRIENDLY_ERROR_MESSAGES).sort((a, b) => b.length - a.length);
  for (const code of orderedCodes) {
    if (raw.includes(code)) {
      return FRIENDLY_ERROR_MESSAGES[code];
    }
  }

  if (/failed to fetch|network|timeout/i.test(raw)) {
    return FRIENDLY_ERROR_MESSAGES.NETWORK_ERROR;
  }

  // Preserve clean Indonesian validation/UI Error messages thrown by client guards if free of SQL/technical leaks
  if (
    !TECHNICAL_LEAK_PATTERN.test(raw) &&
    !/^[A-Z0-9_]{4,}$/.test(raw) &&
    /[a-zA-Z]{3,}/.test(raw) &&
    /\b(tidak|belum|harus|wajib|gagal|minimal|maksimal|silakan|pilih|periksa|periode|izin|karyawan|gaji|dokumen|akses|sesi)\b/i.test(
      raw,
    )
  ) {
    return sanitizeEnumTokensInMessage(raw);
  }

  return fallback;
}
