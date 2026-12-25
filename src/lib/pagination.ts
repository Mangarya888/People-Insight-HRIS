export const DEFAULT_ADMIN_PAGE_SIZE = 100;
export const MAX_ADMIN_PAGE_SIZE = 200;

export interface AdminListPaginationOptions {
  page?: number;
  pageSize?: number;
}

export interface PaginationMeta {
  totalCount: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface PaginatedResult<T> extends PaginationMeta {
  rows: T[];
}

const PAGINATION_META_SYMBOL = Symbol.for('peopleinsight.paginationMeta');

export function resolvePageRange(options?: AdminListPaginationOptions): {
  page: number;
  pageSize: number;
  from: number;
  to: number;
} {
  const rawPage = Number(options?.page ?? 1);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const rawSize = Number(options?.pageSize ?? DEFAULT_ADMIN_PAGE_SIZE);
  const clampedSize = Number.isFinite(rawSize)
    ? Math.min(MAX_ADMIN_PAGE_SIZE, Math.max(1, Math.floor(rawSize)))
    : DEFAULT_ADMIN_PAGE_SIZE;
  const from = (page - 1) * clampedSize;
  const to = from + clampedSize - 1;
  return { page, pageSize: clampedSize, from, to };
}

export function attachPaginationMeta<T>(
  rows: T[],
  input: { count: number | null | undefined; page: number; pageSize: number; to: number },
): T[] {
  const totalCount =
    typeof input.count === 'number' && input.count >= rows.length
      ? input.count
      : (input.page - 1) * input.pageSize + rows.length;
  const hasMore =
    typeof input.count === 'number'
      ? input.to + 1 < input.count
      : rows.length >= input.pageSize;

  const meta: PaginationMeta = {
    totalCount,
    page: input.page,
    pageSize: input.pageSize,
    hasMore,
  };

  Object.defineProperty(rows, PAGINATION_META_SYMBOL, {
    value: meta,
    enumerable: false,
    configurable: true,
  });

  return rows;
}

export function getPaginationMeta<T>(rows: T[]): PaginationMeta {
  const rec = rows as unknown as Record<symbol, PaginationMeta | undefined>;
  const existing = rec?.[PAGINATION_META_SYMBOL];
  if (existing) {
    return existing;
  }
  return {
    totalCount: rows.length,
    page: 1,
    pageSize: DEFAULT_ADMIN_PAGE_SIZE,
    hasMore: false,
  };
}

export function mergeUniqueById<T extends { id: string }>(prev: T[], next: T[]): T[] {
  const seen = new Set<string>();
  const merged: T[] = [];
  for (const item of [...prev, ...next]) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}
