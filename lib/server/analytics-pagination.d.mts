export type PaginatedRows<T> = { rows: T[]; total: number; truncated: boolean };
export function collectPaginatedRows<T>(
  fetchPage: (args: { limit: number; offset: number }) => Promise<{ rows: T[]; total: number }>,
  options?: { pageSize?: number; maxRows?: number },
): Promise<PaginatedRows<T>>;
