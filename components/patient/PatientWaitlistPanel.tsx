"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";

import { cancelAppointmentWaitlistEntry, joinAppointmentWaitlist, respondToWaitlistOffer } from "@/lib/actions/waitlist.actions";
import { formatInTimeZone, parseDateTimeLocalInTimeZone } from "@/lib/timezone";

type Entry = {
  $id: string;
  status: string;
  primaryPhysician: string;
  preferredStartAt: string | Date;
  preferredEndAt: string | Date;
  offeredSchedule?: string | Date | null;
  offerExpiresAt?: string | Date | null;
};

function display(value: string | Date, timezone: string) {
  return formatInTimeZone(value, timezone);
}

function JoinForm({ appointmentId, timezone }: { appointmentId: string; timezone: string }) {
  const router = useRouter();
  const { notify } = useActionFeedback();
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      const preferredStartAt = parseDateTimeLocalInTimeZone(start, timezone);
      const preferredEndAt = parseDateTimeLocalInTimeZone(end, timezone);
      if (!preferredStartAt || !preferredEndAt) {
        setError("Enter valid times in the clinic timezone.");
        notify({ variant: "error", title: "Waitlist request not submitted", message: "Choose a valid start and end time in the clinic timezone." });
        return;
      }
      const result = await joinAppointmentWaitlist({ appointmentId, preferredStartAt, preferredEndAt, reason });
      if (!result.success) {
        setError(result.error);
        notify({ variant: "error", title: "Waitlist request not submitted", message: result.error });
        return;
      }
      setMessage("You have joined the cancellation waitlist. We will notify you if a matching slot becomes available.");
      notify({ variant: "success", title: "Waitlist request submitted", message: "We’ll contact you if a matching appointment slot becomes available." });
      setStart(""); setEnd(""); setReason(""); router.refresh();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Waitlist request failed.";
      setError(message);
      notify({ variant: "error", title: "Waitlist request not submitted", message });
    }
    finally { setBusy(false); }
  }

  return <details className="rounded-xl border border-dark-500 p-3">
    <summary className="cursor-pointer text-sm font-semibold text-green-300">Join cancellation waitlist</summary>
    <form onSubmit={submit} className="mt-3 grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-xs text-dark-700">Available from ({timezone})<input type="datetime-local" required value={start} onChange={event => setStart(event.target.value)} className="shad-input rounded-lg border p-3 text-sm" /></label>
      <label className="grid gap-1 text-xs text-dark-700">Available until ({timezone})<input type="datetime-local" required value={end} onChange={event => setEnd(event.target.value)} className="shad-input rounded-lg border p-3 text-sm" /></label>
      <label className="grid gap-1 text-xs text-dark-700 sm:col-span-2">Note for the clinic (optional)<input maxLength={500} value={reason} onChange={event => setReason(event.target.value)} className="shad-input rounded-lg border p-3 text-sm" placeholder="e.g. mornings only" /></label>
      <div className="sm:col-span-2"><button disabled={busy} className="rounded-lg bg-green-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Joining…" : "Join waitlist"}</button></div>
      {error && <p role="alert" className="text-xs text-red-300 sm:col-span-2">{error}</p>}
      {message && <p role="status" className="text-xs text-green-300 sm:col-span-2">{message}</p>}
    </form>
  </details>;
}

export function PatientWaitlistPanel({ entries, cancelledAppointmentIds, ready, timezone, enabled }: {
  entries: Entry[];
  cancelledAppointmentIds: string[];
  ready: boolean;
  timezone: string;
  enabled: boolean;
}) {
  const router = useRouter();
  const { notify } = useActionFeedback();
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");

  async function respond(entryId: string, response: "accept" | "decline") {
    setBusyId(entryId); setError("");
    try {
      const result = await respondToWaitlistOffer(entryId, response);
      if (!result.success) {
        setError(result.error);
        notify({ variant: "error", title: "Waitlist response not saved", message: result.error });
        router.refresh();
        return;
      }
      notify({ variant: "success", title: response === "accept" ? "Waitlist slot accepted" : "Waitlist offer declined", message: response === "accept" ? "Your new appointment request has been sent to the clinic." : "The slot can now be offered to the next matching patient." });
      router.refresh();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Your response could not be saved.";
      setError(message);
      notify({ variant: "error", title: "Waitlist response not saved", message });
    }
    finally { setBusyId(""); }
  }

  async function cancel(entryId: string) {
    setBusyId(entryId); setError("");
    try {
      const result = await cancelAppointmentWaitlistEntry(entryId);
      if (!result.success) {
        setError(result.error);
        notify({ variant: "error", title: "Waitlist request not withdrawn", message: result.error });
        return;
      }
      notify({ variant: "success", title: "Waitlist request withdrawn", message: "You are no longer waiting for a released appointment slot." });
      router.refresh();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "The waitlist request could not be cancelled.";
      setError(message);
      notify({ variant: "error", title: "Waitlist request not withdrawn", message });
    }
    finally { setBusyId(""); }
  }

  return <section id="waitlist" className="space-y-4 rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
    <div><h2 className="text-xl font-semibold">Cancellation waitlist</h2><p className="mt-1 text-sm text-dark-700">Choose a preferred date range after a cancellation. All times use {timezone}. Offers are time-limited and never book you without your acceptance.</p></div>
    {!ready && <p className="rounded-lg border border-amber-900 bg-amber-950/30 p-3 text-sm text-amber-100">Waitlist is not available until the clinic provisions the operations schema.</p>}
    {ready && !enabled && <p className="rounded-lg border border-dark-500 p-3 text-sm text-dark-700">The clinic has temporarily paused new waitlist requests. Existing offers remain available until their expiry time.</p>}
    {ready && enabled && cancelledAppointmentIds.length > 0 && <div className="space-y-2"><p className="text-xs font-semibold uppercase tracking-wide text-dark-600">Cancelled appointments</p>{cancelledAppointmentIds.map(id => <JoinForm key={id} appointmentId={id} timezone={timezone} />)}</div>}
    {entries.length > 0 && <div className="space-y-3"><h3 className="text-sm font-semibold">Your waitlist requests</h3>{entries.map(entry => <article key={entry.$id} className="rounded-xl border border-dark-400 bg-dark-300 p-4"><div className="flex flex-wrap justify-between gap-2"><p className="font-medium">Dr. {entry.primaryPhysician}</p><span className="rounded-full border border-dark-500 px-2.5 py-1 text-xs">{entry.status.replaceAll("_", " ")}</span></div><p className="mt-2 text-xs text-dark-700">Preferred: {display(entry.preferredStartAt, timezone)} – {display(entry.preferredEndAt, timezone)}</p>{entry.status === "waiting" && <button type="button" disabled={busyId === entry.$id} onClick={() => cancel(entry.$id)} className="mt-3 rounded-lg border border-red-800 px-3 py-2 text-xs text-red-300 disabled:opacity-50">Leave waitlist</button>}{entry.status === "offered" && entry.offeredSchedule && <div className="mt-3 rounded-lg border border-green-800 bg-green-950/20 p-3"><p className="text-sm font-semibold text-green-200">A slot is available: {display(entry.offeredSchedule, timezone)}</p>{entry.offerExpiresAt && <p className="mt-1 text-xs text-dark-600">Offer expires: {display(entry.offerExpiresAt, timezone)}</p>}<div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={busyId === entry.$id} onClick={() => respond(entry.$id, "accept")} className="rounded-lg bg-green-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Accept slot</button><button type="button" disabled={busyId === entry.$id} onClick={() => respond(entry.$id, "decline")} className="rounded-lg border border-dark-500 px-3 py-2 text-xs disabled:opacity-50">Decline</button><button type="button" disabled={busyId === entry.$id} onClick={() => cancel(entry.$id)} className="rounded-lg border border-red-800 px-3 py-2 text-xs text-red-300 disabled:opacity-50">Withdraw request</button></div></div>}</article>)}</div>}
    {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
  </section>;
}
