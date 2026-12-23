export const MINIMUM_CELL_SIZE = 5;
export const ADMIN_INTELLIGENCE_RANGE_MONTHS = 12;

function normalizeCount(value) {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

export function suppressSmallCells(cells, minimumCellSize = MINIMUM_CELL_SIZE) {
  const threshold = Number.isInteger(minimumCellSize) && minimumCellSize >= 2
    ? minimumCellSize
    : MINIMUM_CELL_SIZE;
  const normalized = cells.map((cell) => ({ ...cell, value: normalizeCount(cell.value) }));
  const smallIndexes = normalized
    .map((cell, index) => cell.value < threshold ? index : -1)
    .filter((index) => index >= 0);
  const suppressedIndexes = new Set(smallIndexes);

  // Secondary suppression prevents a single hidden category being derived from
  // a known total by subtracting the remaining visible category values.
  if (smallIndexes.length === 1) {
    const secondaryIndex = normalized
      .map((cell, index) => ({ index, value: cell.value }))
      .filter((cell) => !suppressedIndexes.has(cell.index))
      .sort((left, right) => left.value - right.value || left.index - right.index)[0]?.index;
    if (secondaryIndex !== undefined) suppressedIndexes.add(secondaryIndex);
  }

  return normalized.map((cell, index) => ({
    label: cell.label,
    key: cell.key,
    value: suppressedIndexes.has(index) ? null : cell.value,
    suppressed: suppressedIndexes.has(index),
  }));
}

const STATUS_LABELS = Object.freeze([
  ["pending", "Pending"],
  ["scheduled", "Scheduled"],
  ["completed", "Completed"],
  ["no_show", "No-show"],
  ["cancelled", "Cancelled"],
]);

export function aggregateAppointmentStatus(rows, minimumCellSize = MINIMUM_CELL_SIZE) {
  const counts = new Map(STATUS_LABELS.map(([status]) => [status, 0]));
  let otherCount = 0;
  for (const row of rows) {
    if (counts.has(row?.status)) counts.set(row.status, counts.get(row.status) + 1);
    else otherCount += 1;
  }
  const cells = STATUS_LABELS.map(([status, label]) => ({
    key: status,
    label,
    value: counts.get(status),
  }));
  if (otherCount > 0) cells.push({ key: "other", label: "Other", value: otherCount });
  return suppressSmallCells(cells, minimumCellSize);
}

function monthKey(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function aggregateMonthlyCounts(
  rows,
  field,
  months = ADMIN_INTELLIGENCE_RANGE_MONTHS,
  referenceDate = new Date(),
  minimumCellSize = MINIMUM_CELL_SIZE,
) {
  const safeMonths = Math.max(1, Math.min(24, Math.trunc(Number.isFinite(months) ? months : ADMIN_INTELLIGENCE_RANGE_MONTHS)));
  const reference = referenceDate instanceof Date && Number.isFinite(referenceDate.getTime())
    ? referenceDate
    : new Date("2026-01-01T00:00:00.000Z");
  const buckets = Array.from({ length: safeMonths }, (_, index) => {
    const date = new Date(Date.UTC(reference.getUTCFullYear(), reference.getUTCMonth() - (safeMonths - 1 - index), 1));
    return {
      key: monthKey(date),
      label: date.toLocaleString("en-KE", { month: "short", year: "numeric", timeZone: "UTC" }),
      value: 0,
    };
  });
  const byKey = new Map(buckets.map((bucket) => [bucket.key, bucket]));
  for (const row of rows) {
    const raw = row?.[field];
    if (typeof raw !== "string" && !(raw instanceof Date)) continue;
    const date = raw instanceof Date ? raw : new Date(raw);
    if (!Number.isFinite(date.getTime())) continue;
    const bucket = byKey.get(monthKey(date));
    if (bucket) bucket.value += 1;
  }
  return suppressSmallCells(buckets, minimumCellSize);
}
