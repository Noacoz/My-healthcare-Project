"use client";

import { useEffect, useRef } from "react";

import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";
import { getAdminAppointmentChangeRequests } from "@/lib/actions/appointment-request.actions";

type PendingRequest = { $id: string };

export function AdminAppointmentRequestNotifier() {
  const { notify } = useActionFeedback();
  const seenIds = useRef(new Set<string>());
  const hasLoaded = useRef(false);
  const pollInFlight = useRef(false);

  useEffect(() => {
    let active = true;

    const refreshRequests = async () => {
      if (document.visibilityState !== "visible" || pollInFlight.current) return;
      pollInFlight.current = true;
      try {
        const result = await getAdminAppointmentChangeRequests();
        if (!active || !result.ready) return;

        const requests = result.requests as unknown as PendingRequest[];
        const incoming = hasLoaded.current
          ? requests.filter(request => !seenIds.current.has(request.$id))
          : [];
        requests.forEach(request => seenIds.current.add(request.$id));
        hasLoaded.current = true;

        incoming.slice(0, 3).reverse().forEach(() => {
          notify({
            variant: "info",
            title: "New patient appointment request",
            message: "A patient submitted a cancellation or time-change request. Review it in Appointment operations.",
          });
        });
      } catch {
        // Request polling must never block the administrator workspace.
      } finally {
        pollInFlight.current = false;
      }
    };

    void refreshRequests();
    const intervalId = window.setInterval(refreshRequests, 45_000);
    const onFocus = () => void refreshRequests();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void refreshRequests();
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
