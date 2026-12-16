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
    value: Math.max(0, counts[status] ?? 0),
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

export function monthlyRecordChartData(
  rows: Array<{ schedule?: string | Date; $createdAt?: string }>,
  field: "schedule" | "$createdAt",
  months = 6
): DashboardChartDatum[] {
  const now = new Date();
  const buckets = Array.from({ length: months }, (_, index) => {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1 - index), 1));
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
