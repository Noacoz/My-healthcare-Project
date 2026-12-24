import type { DashboardChartDatum } from "@/components/dashboard/DashboardAnalytics";
import { suppressSmallCells } from "@/lib/intelligence-aggregates.mjs";

const STATUS_COLORS: Record<string, string> = {
  pending: "#e5a84b",
  scheduled: "#4f9de8",
  completed: "#24ae7c",
  no_show: "#df6b6b",
  cancelled: "#8a929b",
};

function suppressChartCells(data: Array<Omit<DashboardChartDatum, "value"> & { value: number }>): DashboardChartDatum[] {
  const suppressed = suppressSmallCells(data.map((item, index) => ({
    key: String(index),
    label: item.label,
    value: item.value,
  })));
  return data.map((item, index) => ({
    ...item,
    value: suppressed[index]?.value ?? null,
    suppressed: suppressed[index]?.suppressed ?? false,
  }));
}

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
  return suppressChartCells((["pending", "scheduled", "completed", "no_show", "cancelled"] as const).map((status) => ({
    label: STATUS_LABELS[status],
    value: Number.isFinite(Number(counts[status] ?? 0)) ? Math.max(0, Math.floor(Number(counts[status] ?? 0))) : 0,
    color: STATUS_COLORS[status],
  })));
}

export function appointmentStatusFromRows(
  rows: Array<{ status?: string }>
): DashboardChartDatum[] {
  const counts: Record<string, number> = {};
  for (const row of rows) {
    if (typeof row.status === "string") counts[row.status] = (counts[row.status] ?? 0) + 1;
  }
  return appointmentStatusChartData({
    pending: counts.pending ?? 0,
    scheduled: counts.scheduled ?? 0,
    completed: counts.completed ?? 0,
    no_show: counts.no_show ?? 0,
    cancelled: counts.cancelled ?? 0,
  });
}

function subtractCalendarMonths(reference: Date, months: number): Date {
  const date = new Date(reference);
  date.setUTCDate(1);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCMonth(date.getUTCMonth() - months + 1);
  return date;
}

export function appointmentStatusDataByRange(
  rows: Array<{ status?: string; schedule?: string | Date }>,
  referenceDate = new Date()
): Record<number, DashboardChartDatum[]> {
  const reference = Number.isFinite(referenceDate.getTime()) ? referenceDate : new Date();
  const ranges = [3, 6, 12, 24];
  return Object.fromEntries(ranges.map((months) => {
    const cutoff = subtractCalendarMonths(reference, months);
    const filtered = rows.filter((row) => {
      const date = new Date(String(row.schedule || ""));
      return Number.isFinite(date.getTime()) && date >= cutoff;
    });
    return [months, appointmentStatusFromRows(filtered)];
  }));
}

export function weekdayAppointmentDataByRange(
  rows: Array<{ schedule?: string | Date }>,
  timezone = "UTC",
  referenceDate = new Date()
): Record<number, DashboardChartDatum[]> {
  const reference = Number.isFinite(referenceDate.getTime()) ? referenceDate : new Date();
  const labels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const colors = ["#3b82f6", "#22c55e", "#a78bfa", "#f59e0b", "#06b6d4", "#ec4899", "#94a3b8"];
  return Object.fromEntries([3, 6, 12, 24].map((months) => {
    const cutoff = subtractCalendarMonths(reference, months);
    const counts = new Map(labels.map((label) => [label, 0]));
    for (const row of rows) {
      const date = new Date(String(row.schedule || ""));
      if (!Number.isFinite(date.getTime()) || date < cutoff) continue;
      let day = "Mon";
      try {
        day = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: timezone }).format(date);
      } catch {
        day = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(date);
      }
      if (counts.has(day)) counts.set(day, (counts.get(day) || 0) + 1);
    }
    return [months, suppressChartCells(labels.map((label, index) => ({ label, value: counts.get(label) || 0, color: colors[index] })))];
  }));
}

export function departmentServiceChartData(
  departments: Array<{ $id: string; name: string; isActive?: boolean }>,
  services: Array<{ departmentId: string; isActive?: boolean }>
): DashboardChartDatum[] {
  const colors = ["#3b82f6", "#22c55e", "#a78bfa", "#f59e0b", "#06b6d4", "#ec4899", "#94a3b8", "#f97316"];
  return departments
    .filter((department) => department.isActive !== false)
    .map((department) => ({
      label: department.name,
      value: services.filter((service) => service.departmentId === department.$id && service.isActive !== false).length,
      color: colors[0],
    }))
    .sort((left, right) => right.value - left.value || left.label.localeCompare(right.label))
    .slice(0, 8)
    .map((item, index) => ({ ...item, color: colors[index % colors.length] }));
}

export function monthlyRecordChartData(
  rows: Array<{ schedule?: string | Date; $createdAt?: string; recordedAt?: string }>,
  field: "schedule" | "$createdAt" | "recordedAt",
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

  return suppressChartCells(buckets);
}
