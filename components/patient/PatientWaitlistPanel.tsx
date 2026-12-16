"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  cancelAppointmentWaitlist,
  joinAppointmentWaitlist,
  respondToWaitlistOffer,
} from "@/lib/actions/clinic-operations.actions";
import { clinicLocalInputToDate } from "@/lib/timezone";

type WaitlistEntry = {
  $id: string; status: string; doctorName?: string; preferredStart: string;
  preferredEnd: string; flexibility: string; reason: string;
  offeredStart?: string | null; offerExpiresAt?: string | null;
};

export function PatientWaitlistPanel({ entries, enabled, defaultDurationMinutes = 30, timeZone = "Africa/Nairobi" }: { entries: WaitlistEntry[]; enabled: boolean; defaultDurationMinutes?: number; timeZone?: string }) {
  const router = useRouter();
  const [doctorName, setDoctorName] = useState("");
  const [preferredStart, setPreferredStart] = useState("");
  const [preferredEnd, setPreferredEnd] = useState("");
  const [flexibility, setFlexibility] = useState<"exact" | "same_day" | "same_week">("same_day");
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      const clinicStart = clinicLocalInputToDate(preferredStart, timeZone);
      const clinicEnd = clinicLocalInputToDate(preferredEnd, timeZone);
      if (!clinicStart || !clinicEnd) { setError("That local time does not exist in the clinic time zone. Choose another time."); return; }
      const result = await joinAppointmentWaitlist({
        doctorName: doctorName.trim() || undefined,
        preferredStart: clinicStart,
        preferredEnd: clinicEnd,
        flexibility, reason, notes,
        durationMinutes: defaultDurationMinutes,
      });
      if (!result.success) { setError(result.error); return; }
      setMessage("You have joined the cancellation waitlist.");
      setDoctorName(""); setPreferredStart(""); setPreferredEnd(""); setReason(""); setNotes("");
      router.refresh();
    } catch { setError("Your waitlist request could not be saved."); }
    finally { setBusy(false); }
  }

  async function respond(id: string, response: "accept" | "decline") {
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await respondToWaitlistOffer(id, response);
      if (!result.success) { setError(result.error); return; }
      setMessage(response === "accept" ? "The available appointment has been confirmed." : "You declined the available slot.");
      router.refresh();
    } catch { setError("Your response could not be saved."); }
    finally { setBusy(false); }
  }

  async function cancel(id: string) {
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await cancelAppointmentWaitlist(id);
      if (!result.success) { setError(result.error); return; }
      setMessage("Waitlist request cancelled."); router.refresh();
    } catch { setError("The waitlist request could not be cancelled."); }
    finally { setBusy(false); }
  }

  return <section className="space-y-4 rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
    <div><h2 className="text-xl font-semibold">Cancellation waitlist</h2><p className="mt-1 text-sm text-dark-700">Tell the clinic when you could attend. All times use {timeZone}. If a matching appointment opens, you will receive a 30-minute offer to accept or decline. The request uses the clinic default visit duration ({defaultDurationMinutes} minutes).</p></div>
    {!enabled ? <p className="rounded-xl border border-amber-900 bg-amber-950/30 p-4 text-sm text-amber-100">The clinic waitlist is currently disabled.</p> : <form onSubmit={submit} className="grid gap-3 rounded-xl border border-dark-400 bg-dark-300 p-4 sm:grid-cols-2">
      <label className="space-y-1 text-sm"><span>Preferred doctor (optional)</span><input value={doctorName} onChange={e=>setDoctorName(e.target.value)} maxLength={255} className="w-full rounded-lg border border-dark-500 bg-dark-200 p-3" placeholder="Any available doctor" /></label>
      <label className="space-y-1 text-sm"><span>Flexibility</span><select value={flexibility} onChange={e=>setFlexibility(e.target.value as typeof flexibility)} className="w-full rounded-lg border border-dark-500 bg-dark-200 p-3"><option value="exact">Only within selected dates</option><option value="same_day">Any time on preferred day</option><option value="same_week">Within seven days</option></select></label>
      <label className="space-y-1 text-sm"><span>Available from</span><input required type="datetime-local" value={preferredStart} onChange={e=>setPreferredStart(e.target.value)} className="w-full rounded-lg border border-dark-500 bg-dark-200 p-3" /></label>
      <label className="space-y-1 text-sm"><span>Available until</span><input required type="datetime-local" value={preferredEnd} onChange={e=>setPreferredEnd(e.target.value)} className="w-full rounded-lg border border-dark-500 bg-dark-200 p-3" /></label>
      <label className="space-y-1 text-sm sm:col-span-2"><span>Reason for visit</span><input required minLength={2} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} className="w-full rounded-lg border border-dark-500 bg-dark-200 p-3" /></label>
      <label className="space-y-1 text-sm sm:col-span-2"><span>Additional notes (optional)</span><textarea maxLength={1000} value={notes} onChange={e=>setNotes(e.target.value)} className="w-full rounded-lg border border-dark-500 bg-dark-200 p-3" rows={2} /></label>
      <button disabled={busy} className="rounded-lg bg-green-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50 sm:col-span-2">{busy ? "Saving…" : "Join waitlist"}</button>
    </form>}
    {entries.length > 0 && <div className="space-y-3"><h3 className="font-semibold">Your waitlist requests</h3>{entries.map(entry=><article key={entry.$id} className="rounded-xl border border-dark-400 bg-dark-300 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-medium">{entry.doctorName || "Any doctor"}</p><p className="mt-1 text-sm text-dark-700">{new Date(entry.preferredStart).toLocaleString(undefined, { timeZone })} – {new Date(entry.preferredEnd).toLocaleString(undefined, { timeZone })}</p><p className="mt-1 text-xs capitalize text-dark-600">{entry.flexibility.replaceAll("_"," ")} · {entry.status}</p></div>
      <span className="rounded-full border border-dark-500 px-3 py-1 text-xs capitalize">{entry.status}</span></div>
      {entry.status === "offered" && <div className="mt-3 rounded-lg border border-green-800 bg-green-950/20 p-3"><p className="text-sm font-semibold text-green-200">A slot is available: {entry.offeredStart ? new Date(entry.offeredStart).toLocaleString() : "Open the offer to review"}</p><p className="mt-1 text-xs text-dark-700">Offer expires {entry.offerExpiresAt ? new Date(entry.offerExpiresAt).toLocaleTimeString() : "soon"}.</p><div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={()=>respond(entry.$id,"accept")} className="rounded-lg bg-green-600 px-3 py-2 text-xs font-semibold text-white">Accept slot</button><button type="button" disabled={busy} onClick={()=>respond(entry.$id,"decline")} className="rounded-lg border border-dark-500 px-3 py-2 text-xs">Decline</button></div></div>}
      {entry.status === "active" && <button type="button" disabled={busy} onClick={()=>cancel(entry.$id)} className="mt-3 rounded-lg border border-red-900 px-3 py-2 text-xs text-red-300">Cancel request</button>}
    </article>)}</div>}
    {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    {message && <p role="status" className="text-sm text-green-400">{message}</p>}
  </section>;
}
