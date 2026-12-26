import type { EmploymentType } from '@/types/domain';

export const EMPLOYMENT_LABEL: Record<EmploymentType, string> = {
  permanent: 'Tetap',
  contract: 'Kontrak',
  intern: 'Magang',
};
