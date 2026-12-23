import type { ReactNode } from "react";

type Theme = "light" | "dark";
type DaySummary = {
  date: string;
  appointmentCount: number;
  gaps: Array<{ startAt: string; endAt: string; durationMinutes: number }>;
  shortBufferCount: number;
  conflictCount: number;
};
type LabQueue = {
  awaitingReviewCount: number;
  urgentCount: number;
  overdueCount: number;
  orders: Array<{ id: string; testName: string; urgent: boolean; overdue: boolean }>;
};
type ReconciliationAlert = { prescriptionId: string; medicationName: string; status: string };

function card(theme: Theme) {
  return theme === "dark"
    ? "rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-sm"
    : "rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-sm";
}
function muted(theme: Theme) {
  return theme === "dark" ? "text-slate-300" : "text-slate-600";
}
function formatTime(value: string, timezone: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("en-KE", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hour12: false }).format(date)
    : "Time unavailable";
}
function Metric({ label, value, theme }: { label: string; value: number; theme: Theme }) {
  return <div className={theme === "dark" ? "rounded-xl bg-slate-800 p-3" : "rounded-xl bg-slate-50 p-3"}>
    <p className={"text-xs " + muted(theme)}>{label}</p>
    <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
  </div>;
}
function Panel({ title, children, theme }: { title: string; children: ReactNode; theme: Theme }) {
  return <section className={card(theme)} aria-label={title}>
    <h3 className="text-lg font-semibold">{title}</h3>
    {children}
  </section>;
}

export function DoctorIntelligenceWidgets({
  days,
  labQueue,
  reconciliationAlerts,
  unsignedNotesCount,
  timezone,
  theme,
}: {
  days: DaySummary[];
  labQueue: LabQueue;
  reconciliationAlerts: ReconciliationAlert[];
  unsignedNotesCount: number;
  timezone: string;
  theme: Theme;
}) {
  const day = days[0];
  return <div className="grid gap-4 md:grid-cols-2">
    <Panel title="Day at a glance" theme={theme}>
      <p className={"mt-1 text-sm " + muted(theme)}>{day?.date || "No published schedule"} · operational schedule only</p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Metric label="Appointments" value={day?.appointmentCount ?? 0} theme={theme} />
        <Metric label="Open gaps" value={day?.gaps.length ?? 0} theme={theme} />
        <Metric label="Short buffers" value={day?.shortBufferCount ?? 0} theme={theme} />
        <Metric label="Overlaps" value={day?.conflictCount ?? 0} theme={theme} />
      </div>
      {day?.gaps.length ? <ul className={"mt-3 space-y-1 text-sm " + muted(theme)}>
        {day.gaps.map((gap, index) => <li key={index}>{formatTime(gap.startAt, timezone)}–{formatTime(gap.endAt, timezone)} · {gap.durationMinutes} min</li>)}
      </ul> : <p className={"mt-3 text-sm " + muted(theme)}>No open gaps in the supplied availability windows.</p>}
    </Panel>

    <Panel title="Results inbox" theme={theme}>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Metric label="Awaiting" value={labQueue.awaitingReviewCount} theme={theme} />
        <Metric label="Urgent" value={labQueue.urgentCount} theme={theme} />
        <Metric label="Over 24h" value={labQueue.overdueCount} theme={theme} />
      </div>
      <ul className={"mt-3 space-y-2 text-sm " + muted(theme)}>
        {labQueue.orders.map((order) => <li key={order.id} className="flex flex-wrap items-center justify-between gap-2">
          <span>{order.testName}</span>
          <span className="text-xs font-semibold">{order.urgent ? "Urgent" : "Routine"}{order.overdue ? " · Over 24h" : ""}</span>
        </li>)}
      </ul>
      <p className={"mt-3 text-xs " + muted(theme)}>Overdue uses an operational 24-hour queue threshold, not a clinical interpretation.</p>
    </Panel>

    <Panel title="Prescription reconciliation" theme={theme}>
      <Metric label="Review reminders" value={reconciliationAlerts.length} theme={theme} />
      {reconciliationAlerts.length ? <ul className={"mt-3 space-y-2 text-sm " + muted(theme)}>
        {reconciliationAlerts.map((alert) => <li key={alert.prescriptionId}>{alert.medicationName} · review required</li>)}
      </ul> : <p className={"mt-3 text-sm " + muted(theme)}>No fixture reconciliation reminders.</p>}
      <p className={"mt-3 text-xs " + muted(theme)}>Reminders never change a prescription's status.</p>
    </Panel>

    <Panel title="Unsigned notes" theme={theme}>
      <Metric label="Draft / unsigned" value={unsignedNotesCount} theme={theme} />
      <p className={"mt-3 text-sm " + muted(theme)}>Only explicit draft or unsigned states are counted. The current production consultation schema supports signed and amended notes only.</p>
    </Panel>
  </div>;
}
