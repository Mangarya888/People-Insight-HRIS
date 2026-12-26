import * as React from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, FolderLock, X } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { AdminPaginationFooter } from '@/components/common/AdminPaginationFooter';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip, type StatusTone } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import {
  createDocumentSignedUrl,
  listAllDocuments,
  reviewDocument,
} from '@/features/documents/documentService';
import { usePermission } from '@/features/rbac/usePermission';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import { formatDateID } from '@/lib/format';
import {
  DEFAULT_ADMIN_PAGE_SIZE,
  getPaginationMeta,
  mergeUniqueById,
  type PaginationMeta,
} from '@/lib/pagination';
import type { DocumentStatus, DocumentType, EmployeeDocument } from '@/types/domain';

const DOC_TYPE_LABEL: Record<DocumentType, string> = {
  ktp_sample: 'KTP SAMPLE',
  cv: 'CV',
  diploma: 'Ijazah',
  npwp_sample: 'NPWP SAMPLE',
};

const DOC_STATUS_MAP: Record<DocumentStatus, { label: string; tone: StatusTone }> = {
  pending: { label: 'Menunggu', tone: 'warning' },
  verified: { label: 'Terverifikasi', tone: 'success' },
  rejected: { label: 'Ditolak', tone: 'danger' },
};

export function AdminDocumentsPage() {
  const canManageDocuments = usePermission('employee.manage', 'any').allowed;
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [documents, setDocuments] = React.useState<EmployeeDocument[]>([]);

  const [typeFilter, setTypeFilter] = React.useState('all');
  const [statusFilter, setStatusFilter] = React.useState('all');

  const [selectedDoc, setSelectedDoc] = React.useState<EmployeeDocument | null>(null);
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);
  const [previewError, setPreviewError] = React.useState<string | null>(null);

  const [rejectNote, setRejectNote] = React.useState('');
  const [reviewError, setReviewError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);
  const [pageMeta, setPageMeta] = React.useState<PaginationMeta>({
    totalCount: 0,
    page: 1,
    pageSize: DEFAULT_ADMIN_PAGE_SIZE,
    hasMore: false,
  });
  const [loadingMore, setLoadingMore] = React.useState(false);

  const loadDocs = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await listAllDocuments();
      setDocuments(data);
      setPageMeta(getPaginationMeta(data));
    } catch (err) {
      setLoadError(mapFriendlyError(err, 'Gagal memuat dokumen.'));
    } finally {
      setLoading(false);
    }
  }, []);

  const handleLoadMore = React.useCallback(async () => {
    if (loadingMore || !pageMeta.hasMore) return;
    setLoadingMore(true);
    try {
      const nextRows = await listAllDocuments({
        page: pageMeta.page + 1,
        pageSize: pageMeta.pageSize,
      });
      setDocuments((prev) => mergeUniqueById(prev, nextRows));
      setPageMeta(getPaginationMeta(nextRows));
    } catch (err) {
      setLoadError(mapFriendlyError(err, 'Gagal memuat halaman dokumen berikutnya.'));
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, pageMeta]);

  React.useEffect(() => {
    void loadDocs();
  }, [loadDocs]);

  const filteredDocs = React.useMemo(() => {
    return documents.filter((d) => {
      const matchType = typeFilter === 'all' || d.document_type === typeFilter;
      const matchStatus = statusFilter === 'all' || d.status === statusFilter;
      return matchType && matchStatus;
    });
  }, [documents, typeFilter, statusFilter]);

  const openDrawer = async (doc: EmployeeDocument) => {
    setSelectedDoc(doc);
    setPreviewUrl(null);
    setPreviewError(null);
    setReviewError(null);
    setRejectNote('');

    try {
      const signed = await createDocumentSignedUrl(doc.storage_path);
      setPreviewUrl(signed);
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'Gagal memuat pratinjau.');
    }
  };

  const closeDrawer = () => {
    setSelectedDoc(null);
    setPreviewUrl(null);
    setPreviewError(null);
    setReviewError(null);
  };

  const handleDecision = async (decision: 'verified' | 'rejected') => {
    if (!selectedDoc) return;
    setReviewError(null);

    if (decision === 'rejected' && rejectNote.trim().length < 3) {
      setReviewError('Alasan penolakan wajib diisi minimal 3 karakter.');
      return;
    }

    setSubmitting(true);
    try {
      await reviewDocument({
        documentId: selectedDoc.id,
        decision,
        note: decision === 'rejected' ? rejectNote : undefined,
      });
      setToastMsg(
        decision === 'verified'
          ? 'Dokumen berhasil diverifikasi.'
          : 'Dokumen ditolak dengan alasan tercatat.',
      );
      closeDrawer();
      await loadDocs();
    } catch (err) {
      setReviewError(mapFriendlyError(err, 'Gagal memproses verifikasi.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell role="admin" pageTitle="Dokumen Karyawan">
      <div className="space-y-5">
        <PageHeader
          title="Dokumen karyawan"
          description="Periksa dan verifikasi dokumen contoh (SAMPLE) dari bucket privat."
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
            <Button variant="outline" size="sm" onClick={() => void loadDocs()}>
              Muat ulang
            </Button>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <select
            id="doc-type-filter"
            name="document_type_filter"
            aria-label="Filter jenis dokumen"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="min-h-[40px] rounded-lg border border-input bg-card px-3 text-sm text-foreground"
          >
            <option value="all">Semua jenis</option>
            {Object.entries(DOC_TYPE_LABEL).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>

          <select
            id="doc-status-filter"
            name="document_status_filter"
            aria-label="Filter status dokumen"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="min-h-[40px] rounded-lg border border-input bg-card px-3 text-sm text-foreground"
          >
            <option value="all">Semua status</option>
            <option value="pending">Menunggu</option>
            <option value="verified">Terverifikasi</option>
            <option value="rejected">Ditolak</option>
          </select>
        </div>

        {loading ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground" aria-busy="true">
            Memuat daftar dokumen…
          </div>
        ) : (
          <div className="rounded-[10px] border border-border bg-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-secondary/50 text-xs font-medium text-muted-foreground">
                    <th className="h-11 px-4">Karyawan</th>
                    <th className="h-11 px-4">Jenis dokumen</th>
                    <th className="h-11 px-4">Versi</th>
                    <th className="h-11 px-4">Tanggal unggah</th>
                    <th className="h-11 px-4">Status</th>
                    <th className="h-11 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredDocs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center">
                        <div className="mx-auto max-w-md space-y-2.5">
                          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-accent text-primary">
                            <FolderLock className="h-5 w-5" aria-hidden="true" />
                          </div>
                          <p className="text-sm font-medium text-foreground">
                            Belum ada dokumen yang sesuai filter.
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Dokumen wajib dan pendukung (SAMPLE) yang diunggah mandiri oleh karyawan
                            akan muncul di sini untuk diverifikasi HR.
                          </p>
                          <div className="flex flex-wrap justify-center gap-2 pt-1">
                            {typeFilter !== 'all' || statusFilter !== 'all' ? (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setTypeFilter('all');
                                  setStatusFilter('all');
                                }}
                              >
                                Reset filter
                              </Button>
                            ) : canManageDocuments ? (
                              <Link to="/admin/employees">
                                <Button variant="outline" size="sm">
                                  Kelola karyawan
                                </Button>
                              </Link>
                            ) : null}
                          </div>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredDocs.map((doc) => {
                      const st = DOC_STATUS_MAP[doc.status];
                      return (
                        <tr key={doc.id} className="hover:bg-secondary/40">
                          <td className="px-4 py-3 font-medium">
                            {doc.employee?.full_name ?? '—'}{' '}
                            <span className="text-xs text-muted-foreground">
                              ({doc.employee?.employee_code ?? '—'})
                            </span>
                          </td>
                          <td className="px-4 py-3">{DOC_TYPE_LABEL[doc.document_type]}</td>
                          <td className="px-4 py-3 tabular-nums">v{doc.version}</td>
                          <td className="px-4 py-3 text-muted-foreground">
                            {formatDateID(doc.created_at)}
                          </td>
                          <td className="px-4 py-3">
                            <StatusChip label={st.label} tone={st.tone} />
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => void openDrawer(doc)}
                            >
                              Tinjau
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <div className="border-t border-border p-3">
              <AdminPaginationFooter
                loadedCount={documents.length}
                totalCount={pageMeta.totalCount}
                hasMore={pageMeta.hasMore}
                loadingMore={loadingMore}
                onLoadMore={() => void handleLoadMore()}
                itemLabel="dokumen"
                pageSize={pageMeta.pageSize}
              />
            </div>
          </div>
        )}

        {/* Review Drawer */}
        {selectedDoc ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Tinjau dokumen karyawan"
            className="fixed inset-0 z-50 flex justify-end bg-black/40"
          >
            <div className="h-full w-full max-w-lg overflow-y-auto bg-card p-6 shadow-lg space-y-4">
              <div className="flex items-start justify-between border-b border-border pb-4">
                <div>
                  <h2 className="text-lg font-semibold text-foreground">
                    {DOC_TYPE_LABEL[selectedDoc.document_type]} · v{selectedDoc.version}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {selectedDoc.employee?.full_name ?? '—'} ·{' '}
                    {Math.round(selectedDoc.size_bytes / 1024)} KB · SAMPLE
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeDrawer}
                  className="rounded-lg p-2 text-muted-foreground hover:bg-secondary"
                  aria-label="Tutup panel dokumen"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {previewError ? (
                <div className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] p-3 text-xs text-[var(--danger-text)]">
                  {previewError}
                </div>
              ) : previewUrl ? (
                <div className="space-y-2">
                  {selectedDoc.mime_type.startsWith('image/') ? (
                    <img
                      src={previewUrl}
                      alt={`Pratinjau ${DOC_TYPE_LABEL[selectedDoc.document_type]}`}
                      className="max-h-72 w-full rounded-lg border border-border object-contain bg-secondary"
                    />
                  ) : null}
                  <a
                    href={previewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    Buka file privat (berlaku 60 detik)
                  </a>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Membuat tautan privat…</p>
              )}

              {selectedDoc.status === 'pending' ? (
                <div className="space-y-3 border-t border-border pt-4">
                  {reviewError ? (
                    <div
                      role="alert"
                      className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
                    >
                      {reviewError}
                    </div>
                  ) : null}

                  <div className="space-y-1">
                    <label htmlFor="reject-note" className="text-xs font-medium text-foreground">
                      Alasan penolakan (wajib jika ditolak)
                    </label>
                    <textarea
                      id="reject-note"
                      rows={3}
                      value={rejectNote}
                      onChange={(e) => setRejectNote(e.target.value)}
                      placeholder="Contoh: Dokumen buram atau belum berlabel SAMPLE."
                      className="w-full rounded-lg border border-input bg-card p-2.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                    />
                  </div>

                  {canManageDocuments ? (
                    <div className="flex gap-2">
                      <Button
                        className="flex-1"
                        onClick={() => void handleDecision('verified')}
                        disabled={submitting}
                      >
                        Verifikasi
                      </Button>
                      <Button
                        variant="destructive"
                        className="flex-1"
                        onClick={() => void handleDecision('rejected')}
                        disabled={submitting}
                      >
                        Tolak
                      </Button>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Verifikasi dokumen memerlukan hak akses <code>employee.manage</code>.
                    </p>
                  )}
                </div>
              ) : (
                <div className="border-t border-border pt-4 text-xs text-muted-foreground space-y-1">
                  <p>
                    Status akhir: <strong>{DOC_STATUS_MAP[selectedDoc.status].label}</strong>
                  </p>
                  {selectedDoc.review_note ? <p>Catatan: {selectedDoc.review_note}</p> : null}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
