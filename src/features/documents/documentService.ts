import { mapFriendlyError } from '@/lib/friendlyErrors';
import {
  attachPaginationMeta,
  resolvePageRange,
  type AdminListPaginationOptions,
} from '@/lib/pagination';
import { requireSupabaseClient } from '@/lib/supabase';
import { validateDocumentFile } from '@/features/ess/essSchemas';
import type { DocumentStatus, DocumentType, EmployeeDocument } from '@/types/domain';

const DOC_BUCKET = 'employee-documents';


function extensionForMime(mime: string): string {
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/png') return 'png';
  return 'pdf';
}

export async function listMyDocuments(
  employeeId: string | null | undefined,
): Promise<EmployeeDocument[]> {
  const normalizedId = typeof employeeId === 'string' ? employeeId.trim() : '';
  if (!normalizedId) return [];
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('employee_documents')
    .select(
      'id, employee_id, document_type, version, storage_path, mime_type, size_bytes, status, reviewed_by, reviewed_at, review_note, created_at',
    )
    .eq('employee_id', normalizedId)
    .order('created_at', { ascending: false });

  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as EmployeeDocument[];
}

export interface DocumentAdminListOptions extends AdminListPaginationOptions {
  documentType?: DocumentType;
  status?: DocumentStatus;
}

export async function listAllDocuments(
  options?: DocumentAdminListOptions,
): Promise<EmployeeDocument[]> {
  const client = requireSupabaseClient();
  const { page, pageSize, from, to } = resolvePageRange(options);
  let query = client
    .from('employee_documents')
    .select(
      'id, employee_id, document_type, version, storage_path, mime_type, size_bytes, status, reviewed_by, reviewed_at, review_note, created_at, employee:employees(id, employee_code, full_name)',
      { count: 'exact' },
    );

  if (options?.documentType) {
    query = query.eq('document_type', options.documentType);
  }
  if (options?.status) {
    query = query.eq('status', options.status);
  }

  const { data, count, error } = await query
    .order('created_at', { ascending: false })
    .range(from, to);

  if (error) throw new Error(mapFriendlyError(error));
  const rows = (data ?? []) as unknown as EmployeeDocument[];
  return attachPaginationMeta(rows, { count, page, pageSize, to });
}

export async function uploadAndRegisterDocument(
  documentType: DocumentType,
  file: File,
): Promise<EmployeeDocument> {
  const validationError = validateDocumentFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const client = requireSupabaseClient();
  const { data: userData } = await client.auth.getUser();
  const uid = userData.user?.id;
  if (!uid) throw new Error('AUTH_REQUIRED');

  const ext = extensionForMime(file.type);
  const objectPath = `${uid}/${crypto.randomUUID()}.${ext}`;

  const { error: uploadError } = await client.storage
    .from(DOC_BUCKET)
    .upload(objectPath, file, {
      contentType: file.type,
      upsert: false,
    });

  if (uploadError) {
    throw new Error(mapFriendlyError(uploadError));
  }

  const { data, error: rpcError } = await client.rpc('register_document', {
    p_document_type: documentType,
    p_storage_path: objectPath,
    p_mime_type: file.type,
    p_size_bytes: file.size,
  });

  if (rpcError) {
    // Clean up orphan storage object if DB registration failed
    await client.storage.from(DOC_BUCKET).remove([objectPath]);
    throw new Error(mapFriendlyError(rpcError));
  }

  return data as EmployeeDocument;
}

export async function createDocumentSignedUrl(storagePath: string): Promise<string> {
  const client = requireSupabaseClient();
  const { data, error } = await client.storage
    .from(DOC_BUCKET)
    .createSignedUrl(storagePath, 60);

  if (error || !data?.signedUrl) {
    throw new Error('Gagal membuat tautan pratinjau privat.');
  }
  return data.signedUrl;
}

export async function reviewDocument(input: {
  documentId: string;
  decision: 'verified' | 'rejected';
  note?: string;
}): Promise<EmployeeDocument> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('review_document', {
    p_document_id: input.documentId,
    p_decision: input.decision,
    p_note: input.note?.trim() || null,
  });

  if (error) throw new Error(mapFriendlyError(error));
  return data as EmployeeDocument;
}
