"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";
import { saveClinicSchedulingRules } from "@/lib/actions/scheduling-rules.actions";
import type { ClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { getSupportedTimeZones } from "@/lib/timezone";

const timeZoneOptions = getSupportedTimeZones();

const numberFields = [
  ["minNoticeMinutes", "Minimum booking notice (minutes)", "Prevent last-minute bookings."],
  ["maxAdvanceDays", "Maximum advance booking (days)", "How far into the future patients may book."],
  ["slotIntervalMinutes", "Booking slot interval (minutes)", "Accepted appointment start-time increments."],
  ["bufferMinutes", "Buffer between appointments (minutes)", "Protects time for notes, cleaning or overruns."],
  ["maxDailyAppointments", "Maximum appointments per doctor per day", "Use 0 for no clinic-wide daily cap."],
  ["cancellationNoticeHours", "Cancellation notice target (hours)", "Displayed as the clinic's preferred notice period."],
  ["waitlistOfferMinutes", "Waitlist offer expiry (minutes)", "How long a patient has to respond to a released slot."],
] as const;

const booleanFields = [
  ["remindersEnabled", "Automated appointment reminders"],
  ["reminder24hEnabled", "24-hour reminder"],
  ["reminder2hEnabled", "2-hour reminder"],
  ["waitlistEnabled", "Cancellation waitlist"],
] as const;

export function SchedulingRulesForm({ initialRules, ready, reason }: {
  initialRules: ClinicSchedulingRules;
  ready: boolean;
  reason?: string;
}) {
  const router = useRouter();
  const { notify } = useActionFeedback();
  const [rules, setRules] = useState<ClinicSchedulingRules>(initialRules);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await saveClinicSchedulingRules(rules);
      if (!result.success) { setError(result.error); notify({ variant: "error", title: "Clinic rules not saved", message: result.error }); return; }
      setMessage("Clinic-wide scheduling rules saved. New booking and rescheduling checks will use these settings.");
      notify({ variant: "success", title: "Clinic scheduling rules saved", message: "New booking and rescheduling checks will use the updated settings." });
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Scheduling rules could not be saved.");
      notify({ variant: "error", title: "Clinic rules not saved", message: "Please review the settings and try again." });
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="space-y-6 rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-7">
      {!ready && <p role="status" className="rounded-xl border border-amber-900 bg-amber-950/30 p-4 text-sm text-amber-100">{reason || "The rules table is not provisioned yet. Settings are shown as safe defaults and cannot be saved until migration completes."}</p>}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Clinic time and booking window</h2>
        <label className="grid gap-2 text-sm text-dark-700">Clinic timezone
          <select value={rules.timezone} onChange={event => setRules(current => ({ ...current, timezone: event.target.value }))} required className="shad-input rounded-lg border p-3">{timeZoneOptions.map((timeZone) => <option key={timeZone} value={timeZone}>{timeZone.replaceAll("_", " ").replaceAll("/", " / ")}</option>)}</select><span className="text-xs text-dark-600">Choose from the IANA time-zone database supported by this runtime ({timeZoneOptions.length} zones, including UTC).</span>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          {numberFields.map(([key, label, description]) => <label key={key} className="grid gap-1 text-sm text-dark-700"><span>{label}</span><input type="number" min={key === "maxAdvanceDays" ? 1 : key === "slotIntervalMinutes" ? 5 : key === "waitlistOfferMinutes" ? 15 : 0} max={key === "maxAdvanceDays" ? 730 : key === "slotIntervalMinutes" || key === "bufferMinutes" ? 120 : key === "maxDailyAppointments" ? 100 : key === "cancellationNoticeHours" ? 720 : key === "waitlistOfferMinutes" ? 1440 : 10080} step={1} value={rules[key]} onChange={event => setRules(current => ({ ...current, [key]: Number(event.target.value) }))} className="shad-input rounded-lg border p-3" /><span className="text-xs text-dark-600">{description}</span></label>)}
        </div>
      </section>
      <section className="space-y-3 border-t border-dark-400 pt-5">
        <h2 className="text-lg font-semibold">Automation and patient access</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {booleanFields.map(([key, label]) => <label key={key} className="flex items-start gap-3 rounded-xl border border-dark-400 bg-dark-300 p-4 text-sm"><input type="checkbox" checked={rules[key]} onChange={event => setRules(current => ({ ...current, [key]: event.target.checked }))} className="mt-0.5" /><span>{label}</span></label>)}
        </div>
      </section>
      <div className="flex flex-wrap items-center gap-3"><button type="submit" disabled={busy || !ready} className="rounded-lg bg-green-600 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : "Save clinic rules"}</button><button type="button" onClick={() => setRules(initialRules)} disabled={busy} className="rounded-lg border border-dark-500 px-4 py-3 text-sm text-dark-700">Reset changes</button></div>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      {message && <p role="status" className="text-sm text-green-300">{message}</p>}
      <p className="text-xs leading-5 text-dark-600">A daily limit of zero disables the limit. Rules affect new bookings and proposed times; they do not silently move or cancel existing appointments. The clinic timezone is used for slot alignment and daily capacity calculations.</p>
    </form>
  );
}
