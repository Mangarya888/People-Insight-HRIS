import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { clearAllQueryCache } from '@/lib/queryCache';

afterEach(() => {
  clearAllQueryCache();
});
