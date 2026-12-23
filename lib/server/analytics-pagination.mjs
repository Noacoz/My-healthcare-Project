export async function collectPaginatedRows(
  fetchPage,
  { pageSize = 500, maxRows = 5000 } = {},
) {
  if (typeof fetchPage !== "function") throw new TypeError("fetchPage must be a function.");
  const safePageSize = Math.max(1, Math.min(1000, Math.trunc(Number.isFinite(pageSize) ? pageSize : 500)));
  const safeMaxRows = Math.max(1, Math.min(10000, Math.trunc(Number.isFinite(maxRows) ? maxRows : 5000)));
  const rows = [];
  let total = 0;
  let offset = 0;

  while (rows.length < safeMaxRows) {
    const limit = Math.min(safePageSize, safeMaxRows - rows.length);
    const page = await fetchPage({ limit, offset });
    if (!page || !Array.isArray(page.rows)) throw new TypeError("Paginated source must return a rows array.");

    const pageRows = page.rows.slice(0, limit);
    const reportedTotal = Number.isFinite(page.total)
      ? Math.max(0, Math.floor(page.total))
      : offset + pageRows.length;
    total = Math.max(total, reportedTotal, offset + pageRows.length);
    rows.push(...pageRows);

    if (pageRows.length === 0 || pageRows.length < limit || rows.length >= total) break;
    offset += pageRows.length;
  }

  return { rows, total, truncated: total > rows.length };
}
