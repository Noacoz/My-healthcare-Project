"use client";

import { useEffect, useRef } from "react";

import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";
import { getAdminAuditTrail } from "@/lib/actions/audit.actions";

type AuditEvent = { $id: string; action: string };

const operationalAlerts: Record<string, { title: string; message: string }> = {
  "doctor_availability.created": {
    title: "Doctor availability published",
    message: "A clinician has published a new appointment window. The clinic availability calendar has been updated.",
  },
  "doctor_availability.blocked": {
    title: "Doctor time off added",
    message: "A clinician has blocked a future period. The booking calendar reflects the change.",
  },
  "doctor_availability.cancelled": {
    title: "Doctor availability cancelled",
    message: "A published appointment window is no longer bookable.",
  },
  "waitlist.joined": {
    title: "New cancellation waitlist request",
    message: "A patient joined the cancellation waitlist. Review the active requests in the administrator waitlist.",
  },
  "waitlist.cancelled": {
    title: "Waitlist request withdrawn",
    message: "A patient withdrew a cancellation waitlist request.",
  },
  "waitlist.offer_declined": {
    title: "Waitlist offer declined",
    message: "A patient declined a cancellation waitlist offer. The next matching patient can be considered.",
  },
  "appointment.change_request_submitted": {
    title: "Appointment change request submitted",
    message: "A patient submitted a cancellation or reschedule request. Review it in Appointment operations.",
  },
};

export function AdminActivityNotifier() {
  const { notify } = useActionFeedback();
  const seenIds = useRef(new Set<string>());
  const hasLoaded = useRef(false);
  const pollInFlight = useRef(false);

  useEffect(() => {
    let active = true;

    const refreshActivity = async () => {
      if (document.visibilityState !== "visible" || pollInFlight.current) return;
      pollInFlight.current = true;

      try {
        const result = await getAdminAuditTrail();
        if (!active || !result.ready) return;

        const latest = result.events as unknown as AuditEvent[];
        const incoming = hasLoaded.current
          ? latest.filter((event) => !seenIds.current.has(event.$id))
          : [];

        latest.forEach((event) => seenIds.current.add(event.$id));
        hasLoaded.current = true;

        incoming
          .filter((event) => operationalAlerts[event.action])
          .slice(0, 3)
          .reverse()
          .forEach((event) => {
            const alert = operationalAlerts[event.action];
            notify({ variant: "info", title: alert.title, message: alert.message });
          });
      } catch {
        // Audit reads are best-effort; this listener must never block the workspace.
      } finally {
        pollInFlight.current = false;
      }
    };

    void refreshActivity();
    const intervalId = window.setInterval(refreshActivity, 45_000);
    const onFocus = () => void refreshActivity();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void refreshActivity();
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [notify]);

  return null;
}
