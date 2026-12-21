"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";
import { getDoctorAppointmentWaitlist } from "@/lib/actions/waitlist.actions";

type DoctorWaitlistEntry = { $id: string; status: string };

export function DoctorWaitlistActivity({
  initialEntries = [],
}: {
  initialEntries?: DoctorWaitlistEntry[];
}) {
  const router = useRouter();
  const { notify } = useActionFeedback();
  const seenStatuses = useRef(new Map(initialEntries.map((entry) => [entry.$id, entry.status])));
  const hasLoaded = useRef(initialEntries.length > 0);
  const pollInFlight = useRef(false);

  useEffect(() => {
    let active = true;
    const refreshWaitlist = async () => {
      if (document.visibilityState !== "visible" || pollInFlight.current) return;
      pollInFlight.current = true;
      try {
        const result = await getDoctorAppointmentWaitlist();
        if (!active || !result.ready) return;

        const currentEntries = result.entries as unknown as DoctorWaitlistEntry[];
        if (!hasLoaded.current) {
          currentEntries.forEach((entry) => seenStatuses.current.set(entry.$id, entry.status));
          hasLoaded.current = true;
          return;
        }

        let changed = false;
        const alerts: Array<{ title: string; message: string }> = [];

        for (const entry of currentEntries) {
          const previousStatus = seenStatuses.current.get(entry.$id);
          if (previousStatus !== entry.status) {
            changed = true;
            if (previousStatus === undefined && entry.status === "waiting") {
              alerts.push({
                title: "New cancellation waitlist request",
                message: "A patient is waiting for a released appointment slot in your clinic schedule.",
              });
            } else if (previousStatus === "waiting" && entry.status === "offered") {
              alerts.push({
                title: "Waitlist offer sent",
                message: "A matching appointment slot has been offered to a waiting patient.",
              });
            }
          }
          seenStatuses.current.set(entry.$id, entry.status);
        }

        if (changed) router.refresh();
        alerts.slice(0, 3).forEach((alert) => notify({ variant: "info", ...alert }));
      } catch {
        // A temporary waitlist read failure must not interrupt the doctor workspace.
      } finally {
        pollInFlight.current = false;
      }
    };

    void refreshWaitlist();
    const intervalId = window.setInterval(refreshWaitlist, 45_000);
    const onFocus = () => void refreshWaitlist();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void refreshWaitlist();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [notify, router]);

  return null;
}
