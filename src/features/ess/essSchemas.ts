import { z } from 'zod';
import type { Employee } from '@/types/domain';

export const ALLOWED_DOC_MIMES = [
  'image/jpeg',
  'image/png',
  'application/pdf',
] as const;

export const MAX_DOCUMENT_BYTES = 1_048_576; // 1 MB

export const profileSelfEditSchema = z.object({
  full_name: z
    .string()
    .trim()
    .min(2, 'Nama lengkap minimal 2 karakter.')
    .max(100, 'Nama lengkap maksimal 100 karakter.'),
  phone: z
    .string()
    .trim()
    .refine(
      (val) => val === '' || /^[0-9+\-\s()]{8,20}$/.test(val),
      'Format telepon tidak valid (8–20 karakter angka).',
    ),
  address: z
    .string()
    .trim()
    .max(300, 'Alamat maksimal 300 karakter.'),
  birth_date: z
    .string()
    .refine(
      (val) => {
        if (val === '') return true;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
        const todayWita = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Makassar',
        }).format(new Date());
        return val <= todayWita;
      },
      'Tanggal lahir tidak valid atau tidak boleh di masa depan.',
    ),
  emergency_contact: z
    .string()
    .trim()
    .max(150, 'Kontak darurat maksimal 150 karakter.'),
  nik_demo: z
    .string()
    .trim()
    .refine(
      (val) => val === '' || /^[0-9]{16}$/.test(val),
      'NIK demo harus tepat 16 digit angka sintetis atau dikosongkan.',
    ),
});

export function validateDocumentFile(file: File): string | null {
  if (!ALLOWED_DOC_MIMES.includes(file.type as (typeof ALLOWED_DOC_MIMES)[number])) {
    return 'Tipe file harus JPG, PNG, atau PDF.';
  }
  if (file.size <= 0 || file.size > MAX_DOCUMENT_BYTES) {
    return 'Ukuran file harus lebih dari 0 dan maksimal 1 MB.';
  }
  return null;
}

export function computeProfileCompleteness(emp: Pick<
  Employee,
  'full_name' | 'phone' | 'address' | 'birth_date' | 'emergency_contact' | 'nik_demo'
>): number {
  let count = 0;
  if (emp.full_name.trim().length >= 2) count += 1;
  if (emp.phone && emp.phone.trim().length >= 8) count += 1;
  if (emp.address && emp.address.trim().length > 0) count += 1;
  if (emp.birth_date) count += 1;
  if (emp.emergency_contact && emp.emergency_contact.trim().length > 0) count += 1;
  if (emp.nik_demo && /^[0-9]{16}$/.test(emp.nik_demo)) count += 1;
  return count;
}
