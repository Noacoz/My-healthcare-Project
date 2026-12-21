"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";
import {
  blockDoctorAvailability,
  cancelDoctorAvailability,
  createDoctorAvailability,
} from "@/lib/actions/availability.actions";
import { formatInTimeZone, parseDateTimeLocalInTimeZone } from "@/lib/timezone";

type AvailabilityWindow = {
  $id: string;
  startAt: string | Date;
  endAt: string | Date;
  status: "available" | "unavailable" | "cancelled";
  note?: string;
};

function toLocalDateTime(value: string | Date, timezone: string) {
  return formatInTimeZone(value, timezone);
}

export function DoctorAvailabilityManager({
  ready,
  windows,
  reason,
  timezone,
}: {
  ready: boolean;
  windows: AvailabilityWindow[];
  reason?: string;
  timezone: string;
}) {
  const router = useRouter();
  const { notify } = useActionFeedback();
  const [publishedOnce, setPublishedOnce] = useState(false);
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [note, setNote] = useState("");
  const [blockStartAt, setBlockStartAt] = useState("");
  const [blockEndAt, setBlockEndAt] = useState("");
  const [blockNote, setBlockNote] = useState("Doctor time off");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [currentTime, setCurrentTime] = useState<number | null>(null);

  useEffect(() => {
    const updateCurrentTime = () => setCurrentTime(Date.now());

    updateCurrentTime();
    const intervalId = window.setInterval(updateCurrentTime, 60_000);

    return () => window.clearInterval(intervalId);
  }, []);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setError("");
    setMessage("");

    try {
      const start = parseDateTimeLocalInTimeZone(startAt, timezone);
      const end = parseDateTimeLocalInTimeZone(endAt, timezone);
      if (!start || !end) { setError("Enter valid times in the clinic timezone."); return; }
      const result = await createDoctorAvailability({ startAt: start, endAt: end, note });

      if (!result.success) {
        setError(result.error);
        notify({ variant: "error", title: "Availability was not published", message: result.error });
        return;
      }

      setPublishedOnce(true);
      setStartAt("");
      setEndAt("");
      setNote("");
      setMessage("Availability window published and added to your calendar.");
      notify({ variant: result.warning ? "warning" : "success", title: "Availability published", message: result.warning || "Your new appointment window is now on your availability calendar." });
      router.refresh();
    } catch {
      setError("Availability could not be published.");
      notify({ variant: "error", title: "Availability could not be published", message: "Check the details and try again." });
    } finally {
      setPending(false);
    }
  };

  const submitBlock = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setError("");
    setMessage("");

    try {
      const start = parseDateTimeLocalInTimeZone(blockStartAt, timezone);
      const end = parseDateTimeLocalInTimeZone(blockEndAt, timezone);
      if (!start || !end) { setError("Enter valid times in the clinic timezone."); return; }
      const result = await blockDoctorAvailability({ startAt: start, endAt: end, note: blockNote });

      if (!result.success) {
        setError(result.error);
        notify({ variant: "error", title: "Time off was not saved", message: result.error });
        return;
      }

      setBlockStartAt("");
      setBlockEndAt("");
      setMessage("Time-off block saved.");
      notify({ variant: result.warning ? "warning" : "success", title: "Time off saved", message: result.warning || "The blocked time is now reflected in your availability calendar." });
      router.refresh();
    } catch {
      setError("The time-off block could not be saved.");
      notify({ variant: "error", title: "Time off was not saved", message: "Check the details and try again." });
    } finally {
      setPending(false);
    }
  };

  const cancel = async (windowId: string) => {
    setPending(true);
    setError("");
    setMessage("");

    try {
      const result = await cancelDoctorAvailability(windowId);

      if (!result.success) {
        setError(result.error);
        notify({ variant: "error", title: "Availability was not cancelled", message: result.error });
        return;
      }

      setMessage("Availability window cancelled.");
      notify({ variant: result.warning ? "warning" : "success", title: "Availability cancelled", message: result.warning || "That window is no longer bookable." });
      router.refresh();
    } catch {
      setError("Availability could not be cancelled.");
      notify({ variant: "error", title: "Availability was not cancelled", message: "Refresh your calendar and try again." });
    } finally {
      setPending(false);
    }
  };

  return (
    <section id="availability" className="space-y-5 rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
      <div>
        <h2 className="text-xl font-semibold">Availability</h2>
        <p className="mt-1 text-sm leading-6 text-dark-700">
          Publish future appointment windows. All times use {timezone}. Patient bookings must fit within an available window and cannot overlap another active appointment.
        </p>
      </div>

      {!ready ? (
        <p role="status" className="rounded-xl border border-amber-900/70 bg-amber-950/30 p-4 text-sm leading-6 text-amber-100/80">
          {reason || "Availability is waiting for the Appwrite operations migration."}
        </p>
      ) : (
        <>
          <form onSubmit={submit} className="grid gap-4 rounded-xl border border-dark-400 bg-dark-300 p-4 md:grid-cols-2">
            <label className="space-y-2 text-sm text-dark-700">
              <span>Available from</span>
              <input
                type="datetime-local"
                required
                value={startAt}
                onChange={(event) => { setStartAt(event.target.value); setPublishedOnce(false); }}
                className="shad-input w-full rounded-lg border p-3"
              />
            </label>
            <label className="space-y-2 text-sm text-dark-700">
              <span>Available until</span>
              <input
                type="datetime-local"
                required
                value={endAt}
                onChange={(event) => { setEndAt(event.target.value); setPublishedOnce(false); }}
                className="shad-input w-full rounded-lg border p-3"
              />
            </label>
            <label className="space-y-2 text-sm text-dark-700 md:col-span-2">
              <span>Note (optional)</span>
              <input
                maxLength={250}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                className="shad-input w-full rounded-lg border p-3"
                placeholder="e.g. Outpatient clinic"
              />
            </label>
            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={pending}
                className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {pending ? "Publishing..." : publishedOnce ? "Publish another window" : "Publish availability"}
              </button>
            </div>
          </form>

          <form onSubmit={submitBlock} className="grid gap-4 rounded-xl border border-orange-900/60 bg-orange-950/10 p-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <h3 className="font-semibold text-orange-200">Block time off</h3>
              <p className="mt-1 text-sm text-dark-700">
                Prevent new bookings during leave or other unavailable periods. Existing appointments must be rescheduled first.
              </p>
            </div>
            <label className="space-y-2 text-sm text-dark-700">
              <span>Block from</span>
              <input
                type="datetime-local"
                required
                value={blockStartAt}
                onChange={(event) => setBlockStartAt(event.target.value)}
                className="shad-input w-full rounded-lg border p-3"
              />
            </label>
            <label className="space-y-2 text-sm text-dark-700">
              <span>Block until</span>
              <input
                type="datetime-local"
                required
                value={blockEndAt}
                onChange={(event) => setBlockEndAt(event.target.value)}
                className="shad-input w-full rounded-lg border p-3"
              />
            </label>
            <label className="space-y-2 text-sm text-dark-700 md:col-span-2">
              <span>Reason (optional)</span>
              <input
                maxLength={250}
                value={blockNote}
                onChange={(event) => setBlockNote(event.target.value)}
                className="shad-input w-full rounded-lg border p-3"
              />
            </label>
            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={pending}
                className="rounded-lg border border-orange-800 px-4 py-2 text-sm font-semibold text-orange-200 disabled:opacity-50"
              >
                {pending ? "Saving..." : "Block time"}
              </button>
            </div>
          </form>

          <div className="space-y-3">
            <h3 className="font-semibold">Published windows</h3>
            {windows.length === 0 ? (
              <p className="rounded-xl border border-dashed border-dark-500 p-5 text-center text-sm text-dark-700">
                No availability windows have been published yet.
              </p>
            ) : (
              windows.map((window) => (
                <article key={window.$id} className="flex flex-col justify-between gap-3 rounded-xl border border-dark-400 bg-dark-300 p-4 sm:flex-row sm:items-center">
                  <div>
                    <p className="font-medium">
                      {toLocalDateTime(window.startAt, timezone)} – {toLocalDateTime(window.endAt, timezone)}
                    </p>
                    <p className="mt-1 text-xs capitalize text-dark-600">
                      {window.status.replaceAll("_", " ")}
                      {window.note ? " · " + window.note : ""}
                    </p>
                  </div>
                  {currentTime !== null &&
                    ["available", "unavailable"].includes(window.status) &&
                    new Date(String(window.startAt)).getTime() > currentTime && (
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => cancel(window.$id)}
                        className="rounded-lg border border-red-900 px-3 py-2 text-xs font-semibold text-red-300 hover:bg-red-950 disabled:opacity-50"
                      >
                        {window.status === "unavailable" ? "Remove time-off block" : "Cancel window"}
                      </button>
                    )}
                </article>
              ))
            )}
          </div>
        </>
      )}

      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {message && <p role="status" aria-live="polite" className="text-sm text-green-400">{message}</p>}
    </section>
  );
}
