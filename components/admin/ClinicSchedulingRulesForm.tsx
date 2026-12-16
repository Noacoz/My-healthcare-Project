"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { saveClinicSchedulingRules } from "@/lib/actions/clinic-operations.actions";

type Rules = {
  timezone: string; minLeadMinutes: number; maxAdvanceDays: number;
  cancellationCutoffHours: number; slotIntervalMinutes: number;
  defaultDurationMinutes: number; bufferMinutes: number;
  maxDailyAppointments: number; allowPatientCancellation: boolean;
  allowPatientReschedule: boolean; waitlistEnabled: boolean; remindersEnabled: boolean;
};

const numeric: Array<{ key: keyof Rules; label: string; min: number; max: number; unit: string }> = [
  { key: "minLeadMinutes", label: "Minimum booking notice", min: 0, max: 10080, unit: "minutes" },
  { key: "maxAdvanceDays", label: "Maximum advance booking", min: 1, max: 730, unit: "days" },
  { key: "cancellationCutoffHours", label: "Cancellation cutoff", min: 0, max: 720, unit: "hours" },
  { key: "slotIntervalMinutes", label: "Appointment slot interval", min: 5, max: 120, unit: "minutes" },
  { key: "defaultDurationMinutes", label: "Default appointment duration", min: 5, max: 480, unit: "minutes" },
  { key: "bufferMinutes", label: "Buffer between appointments", min: 0, max: 120, unit: "minutes" },
  { key: "maxDailyAppointments", label: "Maximum appointments per doctor per day", min: 1, max: 200, unit: "appointments" },
];

const toggles: Array<{ key: keyof Rules; label: string; detail: string }> = [
  { key: "allowPatientCancellation", label: "Allow patient cancellation", detail: "Patients may cancel outside the cutoff window." },
  { key: "allowPatientReschedule", label: "Allow patient reschedule requests", detail: "Patients may request a new time for doctor approval." },
  { key: "waitlistEnabled", label: "Enable cancellation waitlist", detail: "Patients may join the waitlist for earlier openings." },
  { key: "remindersEnabled", label: "Enable appointment reminders", detail: "The scheduled job creates in-app reminders for patients and doctors." },
];

export function ClinicSchedulingRulesForm({ initial }: { initial: Rules }) {
  const router = useRouter();
  const [rules, setRules] = useState<Rules>({
    timezone: initial.timezone,
    minLeadMinutes: initial.minLeadMinutes,
    maxAdvanceDays: initial.maxAdvanceDays,
    cancellationCutoffHours: initial.cancellationCutoffHours,
    slotIntervalMinutes: initial.slotIntervalMinutes,
    defaultDurationMinutes: initial.defaultDurationMinutes,
    bufferMinutes: initial.bufferMinutes,
    maxDailyAppointments: initial.maxDailyAppointments,
    allowPatientCancellation: initial.allowPatientCancellation,
    allowPatientReschedule: initial.allowPatientReschedule,
    waitlistEnabled: initial.waitlistEnabled,
    remindersEnabled: initial.remindersEnabled,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      const result = await saveClinicSchedulingRules(rules);
      if (!result.success) { setError(result.error); return; }
      setMessage("Clinic scheduling rules saved.");
      router.refresh();
    } catch { setError("The clinic rules could not be saved."); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit} className="space-y-6 rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
    <section><h2 className="text-xl font-semibold">Time zone</h2><p className="mt-1 text-sm text-dark-700">All clinic day limits and waitlist date matching use this IANA time zone.</p>
      <label className="mt-3 block max-w-lg space-y-1 text-sm"><span>Clinic time zone</span><input required maxLength={80} value={rules.timezone} onChange={e=>setRules(v=>({...v,timezone:e.target.value}))} className="w-full rounded-lg border border-dark-500 bg-dark-300 p-3" placeholder="Africa/Nairobi" /></label>
    </section>
    <section><h2 className="text-xl font-semibold">Booking limits</h2><div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {numeric.map(field=><label key={field.key} className="space-y-1 text-sm"><span>{field.label}</span><input type="number" min={field.min} max={field.max} required value={Number(rules[field.key])} onChange={e=>setRules(v=>({...v,[field.key]:Number(e.target.value)}))} className="w-full rounded-lg border border-dark-500 bg-dark-300 p-3" /><span className="text-xs text-dark-600">{field.unit}</span></label>)}
    </div></section>
    <section><h2 className="text-xl font-semibold">Patient and clinic options</h2><div className="mt-3 grid gap-3 sm:grid-cols-2">
      {toggles.map(item=><label key={item.key} className="flex items-start gap-3 rounded-xl border border-dark-400 bg-dark-300 p-4"><input type="checkbox" checked={Boolean(rules[item.key])} onChange={e=>setRules(v=>({...v,[item.key]:e.target.checked}))} className="mt-1 h-4 w-4 accent-green-500" /><span><strong className="block text-sm">{item.label}</strong><span className="mt-1 block text-xs leading-5 text-dark-700">{item.detail}</span></span></label>)}
    </div></section>
    <div className="flex flex-wrap items-center gap-3"><button disabled={busy} className="rounded-lg bg-green-600 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : "Save clinic rules"}</button>{message && <p role="status" className="text-sm text-green-400">{message}</p>}{error && <p role="alert" className="text-sm text-red-400">{error}</p>}</div>
    <p className="text-xs leading-5 text-dark-600">Changes affect future booking, cancellation and rescheduling decisions. Existing appointments are not automatically moved or cancelled.</p>
  </form>;
}
