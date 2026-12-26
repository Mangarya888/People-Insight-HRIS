import * as React from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Upload, UserX, X } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip, type StatusTone } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/useAuth';
import {
  createDocumentSignedUrl,
  listMyDocuments,
  uploadAndRegisterDocument,
} from '@/features/documents/documentService';
import {
  computeProfileCompleteness,
  profileSelfEditSchema,
  validateDocumentFile,
} from '@/features/ess/essSchemas';
import { getMyProfile, updateMyProfile } from '@/features/ess/essService';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import { formatDateID, getInitials } from '@/lib/format';
import type { DocumentStatus, DocumentType, Employee, EmployeeDocument } from '@/types/domain';

const DOC_TYPE_LABEL: Record<DocumentType, string> = {
  ktp_sample: 'KTP SAMPLE (Wajib)',
  cv: 'CV (Wajib)',
  diploma: 'Ijazah (Opsional)',
  npwp_sample: 'NPWP SAMPLE (Opsional)',
};

const DOC_STATUS_MAP: Record<DocumentStatus, { label: string; tone: StatusTone }> = {
  pending: { label: 'Menunggu verifikasi', tone: 'warning' },
  verified: { label: 'Terverifikasi', tone: 'success' },
  rejected: { label: 'Ditolak', tone: 'danger' },
};

export function EmployeeProfilePage() {
  const { context } = useAuth();
  const isContextExplicitlyUnlinked = Boolean(context && !context.employee_id);

  const [tab, setTab] = React.useState<'profile' | 'documents'>('profile');
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [employee, setEmployee] = React.useState<Employee | null>(null);
  const [documents, setDocuments] = React.useState<EmployeeDocument[]>([]);

  // Editable personal fields (6 whitelisted columns)
  const [fullName, setFullName] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [address, setAddress] = React.useState('');
  const [birthDate, setBirthDate] = React.useState('');
  const [emergencyContact, setEmergencyContact] = React.useState('');
  const [nikDemo, setNikDemo] = React.useState('');

  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);
  const [savingProfile, setSavingProfile] = React.useState(false);

  // Document upload state
  const [docType, setDocType] = React.useState<DocumentType>('ktp_sample');
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [uploadError, setUploadError] = React.useState<string | null>(null);
  const [uploading, setUploading] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    if (isContextExplicitlyUnlinked) {
      setEmployee(null);
      setDocuments([]);
      setLoading(false);
      return;
    }
    try {
      const emp = await getMyProfile();
      if (!emp) {
        setEmployee(null);
        setDocuments([]);
        return;
      }
      const docs = await listMyDocuments(emp.id);
      setEmployee(emp);
      setDocuments(docs);
      setFullName(emp.full_name ?? '');
      setPhone(emp.phone ?? '');
      setAddress(emp.address ?? '');
      setBirthDate(emp.birth_date ?? '');
      setEmergencyContact(emp.emergency_contact ?? '');
      setNikDemo(emp.nik_demo ?? '');
    } catch (err) {
      setLoadError(mapFriendlyError(err, 'Gagal memuat profil.'));
    } finally {
      setLoading(false);
    }
  }, [isContextExplicitlyUnlinked]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const isDirty = React.useMemo(() => {
    if (!employee) return false;
    return (
      fullName !== (employee.full_name ?? '') ||
      phone !== (employee.phone ?? '') ||
      address !== (employee.address ?? '') ||
      birthDate !== (employee.birth_date ?? '') ||
      emergencyContact !== (employee.emergency_contact ?? '') ||
      nikDemo !== (employee.nik_demo ?? '')
    );
  }, [employee, fullName, phone, address, birthDate, emergencyContact, nikDemo]);

  React.useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty) {
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  const completedCount = React.useMemo(() => {
    return computeProfileCompleteness({
      full_name: fullName,
      phone: phone || null,
      address: address || null,
      birth_date: birthDate || null,
      emergency_contact: emergencyContact || null,
      nik_demo: nikDemo || null,
    });
  }, [fullName, phone, address, birthDate, emergencyContact, nikDemo]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setFieldErrors({});
    setSaveError(null);
    setToastMsg(null);

    const parsed = profileSelfEditSchema.safeParse({
      full_name: fullName,
      phone,
      address,
      birth_date: birthDate,
      emergency_contact: emergencyContact,
      nik_demo: nikDemo,
    });

    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setFieldErrors(nextErrors);
      return;
    }

    setSavingProfile(true);
    try {
      const updated = await updateMyProfile(parsed.data);
      setEmployee((prev) => (prev ? { ...prev, ...updated } : updated));
      setToastMsg('Biodata pribadi berhasil disimpan.');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Gagal menyimpan profil.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const err = validateDocumentFile(file);
    if (err) {
      setUploadError(err);
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError(null);
    setToastMsg(null);

    if (!selectedFile) {
      setUploadError('Pilih file JPG, PNG, atau PDF (maksimal 1 MB).');
      return;
    }

    setUploading(true);
    try {
      await uploadAndRegisterDocument(docType, selectedFile);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setToastMsg('Dokumen berhasil diunggah dan menunggu verifikasi HR.');
      const docs = await listMyDocuments(employee?.id ?? context?.employee_id);
      setDocuments(docs);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Gagal mengunggah dokumen.');
    } finally {
      setUploading(false);
    }
  };

  const handleOpenSignedUrl = async (storagePath: string) => {
    try {
      const url = await createDocumentSignedUrl(storagePath);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Gagal membuka dokumen.');
    }
  };

  return (
    <AppShell role="employee" pageTitle="Profil & Dokumen">
      <div className="space-y-5">
        <PageHeader
          title="Profil & dokumen"
          description="Perbarui biodata pribadi simulasi dan unggah dokumen contoh."
        />

        {toastMsg ? (
          <div
            role="status"
            className="flex items-center justify-between rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-2.5 text-sm text-[var(--success-text)]"
          >
            <span>{toastMsg}</span>
            <button
              type="button"
              onClick={() => setToastMsg(null)}
              className="rounded p-1 hover:bg-black/5"
              aria-label="Tutup notifikasi"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        {loadError ? (
          <div
            role="alert"
            className="flex items-center justify-between rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-sm text-[var(--danger-text)]"
          >
            <span>{loadError}</span>
            <Button variant="outline" size="sm" onClick={() => void loadAll()}>
              Muat ulang
            </Button>
          </div>
        ) : null}

        {loading ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground" aria-busy="true">
            Memuat data profil…
          </div>
        ) : loadError && !employee ? null : !employee ? (
          <section className="rounded-[10px] border border-border bg-card p-8 text-center space-y-3">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-accent text-primary">
              <UserX className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <h2 className="text-base font-semibold text-foreground">
                Akun Anda belum tertaut ke data master karyawan. Hubungi HR.
              </h2>
              <p className="text-xs text-muted-foreground">
                Setelah tim HR menautkan akun login Anda ke profil karyawan aktif, Anda dapat
                memperbarui biodata pribadi dan mengunggah dokumen contoh di halaman ini.
              </p>
            </div>
            <div>
              <Link to="/employee/dashboard">
                <Button variant="outline" size="sm">
                  Kembali ke Beranda
                </Button>
              </Link>
            </div>
          </section>
        ) : (
          <>
            {/* Header Summary */}
            <section className="flex flex-wrap items-center justify-between gap-4 rounded-[10px] border border-border bg-card p-4 md:p-5">
              <div className="flex items-center gap-3.5">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                  {getInitials(employee.full_name)}
                </div>
                <div>
                  <h2 className="text-base font-semibold text-foreground">{employee.full_name}</h2>
                  <p className="text-xs text-muted-foreground">
                    {employee.employee_code} · {employee.position} ·{' '}
                    {employee.department?.name ?? '—'}
                  </p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-xs font-medium text-foreground tabular-nums">
                  {completedCount} dari 6 data lengkap
                </p>
                <div className="mt-1.5 h-2 w-40 overflow-hidden rounded-full bg-secondary">
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{ width: `${(completedCount / 6) * 100}%` }}
                  />
                </div>
              </div>
            </section>

            {/* Tabs */}
            <div className="border-b border-border flex gap-6" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'profile'}
                onClick={() => setTab('profile')}
                className={`border-b-2 pb-2.5 text-sm font-medium ${
                  tab === 'profile'
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                Data diri
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'documents'}
                onClick={() => setTab('documents')}
                className={`border-b-2 pb-2.5 text-sm font-medium ${
                  tab === 'documents'
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                Dokumen ({documents.length})
              </button>
            </div>

            {tab === 'profile' ? (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <form
                  onSubmit={handleSaveProfile}
                  className="lg:col-span-7 rounded-[10px] border border-border bg-card p-5 space-y-4"
                  noValidate
                >
                  <div>
                    <h3 className="text-base font-semibold text-foreground">Biodata pribadi</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Seluruh biodata bersifat data sintetis (non-produksi). Jangan masukkan data sensitif asli.
                    </p>
                  </div>

                  {saveError ? (
                    <div
                      role="alert"
                      className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
                    >
                      {saveError}
                    </div>
                  ) : null}

                  <div className="space-y-1">
                    <label htmlFor="prof-name" className="text-xs font-medium text-foreground">
                      Nama lengkap *
                    </label>
                    <Input
                      id="prof-name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      aria-invalid={Boolean(fieldErrors.full_name)}
                    />
                    {fieldErrors.full_name ? (
                      <p className="text-xs text-[var(--danger-text)]">{fieldErrors.full_name}</p>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label htmlFor="prof-phone" className="text-xs font-medium text-foreground">
                        Nomor telepon
                      </label>
                      <Input
                        id="prof-phone"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="0812-0000-1001"
                      />
                      {fieldErrors.phone ? (
                        <p className="text-xs text-[var(--danger-text)]">{fieldErrors.phone}</p>
                      ) : null}
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="prof-birth" className="text-xs font-medium text-foreground">
                        Tanggal lahir
                      </label>
                      <Input
                        id="prof-birth"
                        type="date"
                        value={birthDate}
                        onChange={(e) => setBirthDate(e.target.value)}
                      />
                      {fieldErrors.birth_date ? (
                        <p className="text-xs text-[var(--danger-text)]">{fieldErrors.birth_date}</p>
                      ) : null}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="prof-address" className="text-xs font-medium text-foreground">
                      Alamat domisili
                    </label>
                    <Input
                      id="prof-address"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Jl. Contoh Simulasi No. 10"
                    />
                    {fieldErrors.address ? (
                      <p className="text-xs text-[var(--danger-text)]">{fieldErrors.address}</p>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label htmlFor="prof-emergency" className="text-xs font-medium text-foreground">
                        Kontak darurat
                      </label>
                      <Input
                        id="prof-emergency"
                        value={emergencyContact}
                        onChange={(e) => setEmergencyContact(e.target.value)}
                        placeholder="Nama (0812-xxxx-xxxx)"
                      />
                      {fieldErrors.emergency_contact ? (
                        <p className="text-xs text-[var(--danger-text)]">
                          {fieldErrors.emergency_contact}
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="prof-nik" className="text-xs font-medium text-foreground">
                        NIK demo (16 digit sintetis)
                      </label>
                      <Input
                        id="prof-nik"
                        value={nikDemo}
                        onChange={(e) => setNikDemo(e.target.value)}
                        placeholder="7371010101990001"
                        maxLength={16}
                      />
                      {fieldErrors.nik_demo ? (
                        <p className="text-xs text-[var(--danger-text)]">{fieldErrors.nik_demo}</p>
                      ) : null}
                    </div>
                  </div>

                  <div className="pt-2">
                    <Button type="submit" disabled={!isDirty || savingProfile}>
                      {savingProfile ? 'Menyimpan…' : 'Simpan perubahan'}
                    </Button>
                  </div>
                </form>

                {/* HR-only Read-only Master Info */}
                <aside className="lg:col-span-5 rounded-[10px] border border-border bg-card p-5 space-y-3 h-fit">
                  <div>
                    <h3 className="text-base font-semibold text-foreground">Data kepegawaian</h3>
                    <p className="text-xs text-muted-foreground">Dikelola HR (read-only)</p>
                  </div>
                  <dl className="space-y-2.5 text-sm">
                    <div className="flex justify-between gap-4 border-b border-border pb-2">
                      <dt className="text-muted-foreground">Kode karyawan</dt>
                      <dd className="font-medium tabular-nums">{employee.employee_code}</dd>
                    </div>
                    <div className="flex justify-between gap-4 border-b border-border pb-2">
                      <dt className="text-muted-foreground">Departemen</dt>
                      <dd className="font-medium">{employee.department?.name ?? '—'}</dd>
                    </div>
                    <div className="flex justify-between gap-4 border-b border-border pb-2">
                      <dt className="text-muted-foreground">Jabatan</dt>
                      <dd className="font-medium">{employee.position}</dd>
                    </div>
                    <div className="flex justify-between gap-4 border-b border-border pb-2">
                      <dt className="text-muted-foreground">Tanggal bergabung</dt>
                      <dd className="font-medium">{formatDateID(employee.hire_date)}</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-muted-foreground">Status</dt>
                      <dd>
                        <StatusChip
                          label={employee.status === 'active' ? 'Aktif' : 'Nonaktif'}
                          tone={employee.status === 'active' ? 'success' : 'neutral'}
                        />
                      </dd>
                    </div>
                  </dl>
                </aside>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <form
                  onSubmit={handleUpload}
                  className="lg:col-span-5 rounded-[10px] border border-border bg-card p-5 space-y-4 h-fit"
                >
                  <div>
                    <h3 className="text-base font-semibold text-foreground">Unggah dokumen</h3>
                    <p className="mt-1 rounded-md border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2 text-xs text-[var(--warning-text)]">
                      Gunakan dokumen contoh bertanda <strong>SAMPLE</strong>. Jangan unggah KTP,
                      KK, atau NPWP asli.
                    </p>
                  </div>

                  {uploadError ? (
                    <div
                      role="alert"
                      className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
                    >
                      {uploadError}
                    </div>
                  ) : null}

                  <div className="space-y-1">
                    <label htmlFor="doc-type" className="text-xs font-medium text-foreground">
                      Jenis dokumen
                    </label>
                    <select
                      id="doc-type"
                      name="doc_type"
                      value={docType}
                      onChange={(e) => setDocType(e.target.value as DocumentType)}
                      className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                    >
                      {Object.entries(DOC_TYPE_LABEL).map(([val, label]) => (
                        <option key={val} value={val}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="doc-file" className="text-xs font-medium text-foreground">
                      File (JPG, PNG, PDF · maks 1 MB)
                    </label>
                    <input
                      ref={fileInputRef}
                      id="doc-file"
                      type="file"
                      accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                      onChange={handleFileChange}
                      className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-lg file:border file:border-border file:bg-secondary file:px-3 file:py-2 file:text-xs file:font-medium file:text-foreground"
                    />
                  </div>

                  <Button type="submit" disabled={!selectedFile || uploading} className="w-full">
                    <Upload className="h-4 w-4" aria-hidden="true" />
                    {uploading ? 'Mengunggah…' : 'Unggah versi baru'}
                  </Button>
                </form>

                <section className="lg:col-span-7 rounded-[10px] border border-border bg-card p-5 space-y-3">
                  <h3 className="text-base font-semibold text-foreground">
                    Riwayat versi dokumen
                  </h3>
                  {documents.length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted-foreground">
                      Belum ada dokumen yang diunggah.
                    </p>
                  ) : (
                    <div className="divide-y divide-border">
                      {documents.map((doc) => {
                        const st = DOC_STATUS_MAP[doc.status];
                        return (
                          <div
                            key={doc.id}
                            className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-1 last:pb-0"
                          >
                            <div className="space-y-1">
                              <p className="text-sm font-medium text-foreground">
                                {DOC_TYPE_LABEL[doc.document_type]} · Versi {doc.version}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                Diunggah {formatDateID(doc.created_at)} ·{' '}
                                {Math.round(doc.size_bytes / 1024)} KB
                              </p>
                              {doc.status === 'rejected' && doc.review_note ? (
                                <p className="text-xs text-[var(--danger-text)]">
                                  Alasan penolakan: {doc.review_note}
                                </p>
                              ) : null}
                            </div>
                            <div className="flex items-center gap-2">
                              <StatusChip label={st.label} tone={st.tone} />
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => void handleOpenSignedUrl(doc.storage_path)}
                              >
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                Lihat
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
