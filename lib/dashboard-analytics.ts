import type { DashboardChartDatum } from "@/components/dashboard/DashboardAnalytics";

const STATUS_COLORS: Record<string, string> = {
  pending: "#e5a84b",
  scheduled: "#4f9de8",
  completed: "#24ae7c",
  no_show: "#df6b6b",
  cancelled: "#8a929b",
};

const STATUS_LABELS: Record<string, string> = {
  pending: "Pending",
  scheduled: "Scheduled",
  completed: "Completed",
  no_show: "No-show",
  cancelled: "Cancelled",
};

export function appointmentStatusChartData(
  counts: Partial<Record<"pending" | "scheduled" | "completed" | "no_show" | "cancelled", number>>
): DashboardChartDatum[] {
  return (["pending", "scheduled", "completed", "no_show", "cancelled"] as const).map((status) => ({
    label: STATUS_LABELS[status],
    value: Number.isFinite(Number(counts[status] ?? 0)) ? Math.max(0, Math.floor(Number(counts[status] ?? 0))) : 0,
    color: STATUS_COLORS[status],
  }));
}

export function appointmentStatusFromRows(
  rows: Array<{ status: string }>
): DashboardChartDatum[] {
  const counts: Record<string, number> = {};
  for (const row of rows) counts[row.status] = (counts[row.status] ?? 0) + 1;
  return appointmentStatusChartData({
    pending: counts.pending ?? 0,
    scheduled: counts.scheduled ?? 0,
    completed: counts.completed ?? 0,
    no_show: counts.no_show ?? 0,
    cancelled: counts.cancelled ?? 0,
  });
}

export function appointmentStatusDataByRange(
  rows: Array<{ status?: string; schedule?: string | Date }>,
  referenceDate = new Date()
): Record<number, DashboardChartDatum[]> {
  const reference = Number.isFinite(referenceDate.getTime()) ? referenceDate : new Date();
  const ranges = [3, 6, 12, 24];
  return Object.fromEntries(ranges.map((months) => {
    const cutoff = new Date(reference);
    cutoff.setUTCDate(1);
    cutoff.setUTCHours(0, 0, 0, 0);
    cutoff.setUTCMonth(cutoff.getUTCMonth() - months + 1);
    const filtered = rows.filter((row) => {
      const date = new Date(String(row.schedule || ""));
      return Number.isFinite(date.getTime()) && date >= cutoff && date <= reference;
    });
    return [months, appointmentStatusFromRows(filtered)];
  }));
}

export function monthlyRecordChartData(
  rows: Array<{ schedule?: string | Date; $createdAt?: string }>,
  field: "schedule" | "$createdAt",
  months = 6,
  referenceDate = new Date()
): DashboardChartDatum[] {
  const safeMonths = Math.max(1, Math.min(24, Math.trunc(Number.isFinite(months) ? months : 6)));
  const now = Number.isFinite(referenceDate.getTime()) ? referenceDate : new Date();
  const buckets = Array.from({ length: safeMonths }, (_, index) => {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (safeMonths - 1 - index), 1));
    return {
      key: `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`,
      label: date.toLocaleString("en", { month: "short", timeZone: "UTC" }),
      value: 0,
      color: "#24ae7c",
    };
  });
  const byKey = new Map(buckets.map((bucket) => [bucket.key, bucket]));

  for (const row of rows) {
    const raw = row[field];
    if (!raw) continue;
    const date = raw instanceof Date ? raw : new Date(raw);
    if (!Number.isFinite(date.getTime())) continue;
    const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
    const bucket = byKey.get(key);
    if (bucket) bucket.value += 1;
  }

  return buckets;
}
