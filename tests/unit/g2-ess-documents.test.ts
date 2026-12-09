import { describe, expect, it } from 'vitest';
import {
  computeProfileCompleteness,
  MAX_DOCUMENT_BYTES,
  profileSelfEditSchema,
  validateDocumentFile,
} from '@/features/ess/essSchemas';

describe('Gate G2 ESS & Document validation', () => {
  it('validates 6 personal profile fields and rejects invalid NIK or future birth_date', () => {
    const valid = profileSelfEditSchema.safeParse({
      full_name: 'Andi Pratama',
      phone: '0812-0000-1001',
      address: 'Jl. Demo No. 1',
      birth_date: '1999-05-15',
      emergency_contact: 'Siti (081200001002)',
      nik_demo: '7371010101990001',
    });
    expect(valid.success).toBe(true);

    const badNik = profileSelfEditSchema.safeParse({
      full_name: 'Andi Pratama',
      phone: '',
      address: '',
      birth_date: '',
      emergency_contact: '',
      nik_demo: '1234',
    });
    expect(badNik.success).toBe(false);

    const futureBirth = profileSelfEditSchema.safeParse({
      full_name: 'Andi Pratama',
      phone: '',
      address: '',
      birth_date: '2099-01-01',
      emergency_contact: '',
      nik_demo: '',
    });
    expect(futureBirth.success).toBe(false);
  });

  it('computes profile completeness out of 6 items', () => {
    expect(
      computeProfileCompleteness({
        full_name: 'Andi Pratama',
        phone: '081200001001',
        address: 'Jl. Demo',
        birth_date: '1999-01-01',
        emergency_contact: null,
        nik_demo: null,
      }),
    ).toBe(4);
  });

  it('rejects oversized or unsupported document MIME types', () => {
    const validPdf = new File(['%PDF-1.4'], 'ktp_sample.pdf', {
      type: 'application/pdf',
    });
    expect(validateDocumentFile(validPdf)).toBeNull();

    const wrongType = new File(['hello'], 'script.txt', { type: 'text/plain' });
    expect(validateDocumentFile(wrongType)).toContain('JPG, PNG, atau PDF');

    const bigFile = new File([new Uint8Array(MAX_DOCUMENT_BYTES + 1)], 'big.jpg', {
      type: 'image/jpeg',
    });
    expect(validateDocumentFile(bigFile)).toContain('maksimal 1 MB');
  });
});
