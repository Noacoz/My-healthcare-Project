const RANGES = [3, 6, 12, 24];
const OTHER_COLOR = "#94a3b8";
const STATUS_DEFINITIONS = [
  { key: "pending", label: "Pending", color: "#e5a84b" },
  { key: "scheduled", label: "Scheduled", color: "#4f9de8" },
  { key: "completed", label: "Completed", color: "#24ae7c" },
  { key: "cancelled", label: "Cancelled", color: "#8a929b" },
  { key: "no_show", label: "No-show", color: "#df6b6b" },
];

function monthStart(date, offset = 0) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1));
}

function monthKey(date) {
  return date.toISOString().slice(0, 7);
}

function monthLabel(date) {
  return new Intl.DateTimeFormat("en-KE", { month: "short", year: "2-digit", timeZone: "UTC" }).format(date);
}

export function suppressSmallCells(rows, minimum = 5, otherLabel = "Other") {
  const safeMinimum = Math.max(2, Math.trunc(Number.isFinite(minimum) ? minimum : 5));
  const visible = [];
  let hiddenTotal = 0;
  for (const row of rows) {
    const value = Number.isFinite(row.value) ? Math.max(0, Math.trunc(row.value)) : 0;
    if (value >= safeMinimum) visible.push({ ...row, value });
    else hiddenTotal += value;
  }
  if (hiddenTotal >= safeMinimum) visible.push({ label: otherLabel, value: hiddenTotal, color: OTHER_COLOR });
  return visible;
}

function buildMonthlyBuckets(referenceDate, range) {
  return Array.from({ length: range }, (_, index) => {
    const date = monthStart(referenceDate, index - range + 1);
    return { key: monthKey(date), label: monthLabel(date), value: 0 };
  });
}

export function createAppointmentIntelligenceAccumulator(referenceDate = new Date()) {
  const reference = new Date(referenceDate);
  const statusCounts = new Map();
  const monthlyCounts = new Map();
  const monthBuckets = new Map();
  const rangeStarts = new Map();

  for (const range of RANGES) {
    statusCounts.set(range, new Map(STATUS_DEFINITIONS.map((status) => [status.key, 0])));
    const buckets = buildMonthlyBuckets(reference, range);
    monthBuckets.set(range, buckets);
    monthlyCounts.set(range, new Map(buckets.map((bucket) => [bucket.key, 0])));
    rangeStarts.set(range, monthStart(reference, -range + 1));
  }

  return {
    add(row) {
      const date = new Date(String(row.schedule ?? ""));
      if (Number.isNaN(date.getTime())) return;
      const status = String(row.status ?? "").toLowerCase();
      const key = monthKey(date);
      for (const range of RANGES) {
        if (date >= rangeStarts.get(range)) {
          const counts = statusCounts.get(range);
          if (counts.has(status)) counts.set(status, counts.get(status) + 1);
        }
        const monthly = monthlyCounts.get(range);
        if (monthly.has(key)) monthly.set(key, monthly.get(key) + 1);
      }
    },
    finish() {
      const statusDataByRange = {};
      const trendDataByRange = {};
      for (const range of RANGES) {
        const statuses = STATUS_DEFINITIONS.map((status) => ({
          label: status.label,
          value: statusCounts.get(range).get(status.key),
          color: status.color,
        }));
        statusDataByRange[range] = suppressSmallCells(statuses, 5, "Other statuses");
        const monthly = monthBuckets.get(range).map((bucket) => ({
          label: bucket.label,
          value: monthlyCounts.get(range).get(bucket.key),
        }));
        trendDataByRange[range] = suppressSmallCells(monthly, 5, "Other months");
      }
      return { statusDataByRange, trendDataByRange };
    },
  };
}

export function createPatientRegistrationIntelligenceAccumulator(referenceDate = new Date()) {
  const reference = new Date(referenceDate);
  const monthBuckets = new Map();
  const monthlyCounts = new Map();
  for (const range of RANGES) {
    const buckets = buildMonthlyBuckets(reference, range);
    monthBuckets.set(range, buckets);
    monthlyCounts.set(range, new Map(buckets.map((bucket) => [bucket.key, 0])));
  }
  return {
    add(row) {
      const date = new Date(String(row.$createdAt ?? ""));
      if (Number.isNaN(date.getTime())) return;
      const key = monthKey(date);
      for (const range of RANGES) {
        const monthly = monthlyCounts.get(range);
        if (monthly.has(key)) monthly.set(key, monthly.get(key) + 1);
      }
    },
    finish() {
      const trendDataByRange = {};
      for (const range of RANGES) {
        const monthly = monthBuckets.get(range).map((bucket) => ({
          label: bucket.label,
          value: monthlyCounts.get(range).get(bucket.key),
        }));
        trendDataByRange[range] = suppressSmallCells(monthly, 5, "Other months");
      }
      return { trendDataByRange };
    },
  };
}
