"use client";

import { useEffect, useRef, useState } from "react";

import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";
import { useTenantConfig } from "@/components/tenant/TenantConfigProvider";
import { getAdminAuditTrail } from "@/lib/actions/audit.actions";
import { getTenantIntlLocale } from "@/lib/tenant-locale.mjs";

type AdminAuditEvent = {
  $id: string;
  actorRole: string;
  action: string;
  resourceType: string;
  summary?: string;
  $createdAt: string;
};

export function AdminOperationsActivity({
  initialEvents,
  timezone,
  showAuditTrailLink = true,
}: {
  initialEvents: AdminAuditEvent[];
  timezone: string;
  showAuditTrailLink?: boolean;
}) {
  const tenantConfig = useTenantConfig();
  const dateLocale = getTenantIntlLocale(tenantConfig.locale.language, tenantConfig.enabled) ?? "en-KE";
  const [events, setEvents] = useState(initialEvents.slice(0, 4));
  const { notify } = useActionFeedback();
  const seenIds = useRef(new Set(initialEvents.map((event) => event.$id)));
  const pollInFlight = useRef(false);

  useEffect(() => {
    let active = true;

    const refreshActivity = async () => {
      if (document.visibilityState !== "visible" || pollInFlight.current) return;

      pollInFlight.current = true;
      try {
        const result = await getAdminAuditTrail();
        if (!active || !result.ready) return;

        const latest = result.events as unknown as AdminAuditEvent[];
        const incoming = latest.filter((event) => !seenIds.current.has(event.$id));
        latest.forEach((event) => seenIds.current.add(event.$id));
        setEvents(latest.slice(0, 4));

        const operationalAlerts: Record<string, { title: string; message: string }> = {
          "doctor_availability.created": { title: "Doctor availability published", message: "A clinician has published a new appointment window." },
          "doctor_availability.blocked": { title: "Doctor time off added", message: "A clinician has blocked a future period. The booking calendar reflects the change." },
          "doctor_availability.cancelled": { title: "Doctor availability cancelled", message: "A published appointment window is no longer bookable." },
          "waitlist.joined": { title: "New cancellation waitlist request", message: "A patient joined the cancellation waitlist. Review the active requests." },
          "waitlist.cancelled": { title: "Waitlist request withdrawn", message: "A patient withdrew a cancellation waitlist request." },
          "waitlist.offer_declined": { title: "Waitlist offer declined", message: "A patient declined a cancellation waitlist offer." },
        };

        incoming
          .filter((event) => operationalAlerts[event.action])
          .slice(0, 3)
          .reverse()
          .forEach((event) => {
            const alert = operationalAlerts[event.action];
            notify({ variant: "info", title: alert.title, message: alert.message });
          });


      } catch {
        // A temporary audit read failure must not interrupt the administrator workspace.
      } finally {
        pollInFlight.current = false;
      }
    };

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

  return (
    <section id="operations-activity" className="overflow-hidden rounded-2xl border border-dark-400 bg-dark-200" aria-labelledby="admin-operations-activity-title">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dark-400 px-5 py-4">
        <div>
          <h2 id="admin-operations-activity-title" className="font-semibold">Recent operations activity</h2>
          <p className="mt-1 text-xs text-dark-600">Recent audit events · live alerts are available throughout the administrator workspace.</p>
        </div>
        {showAuditTrailLink && <a href="/admin/reports" className="text-xs font-semibold text-green-300 hover:text-white">Open audit trail</a>}
      </div>
      {events.length === 0 ? (
        <p className="p-4 text-sm text-dark-700">No operations activity has been recorded yet.</p>
      ) : (
        <div className="divide-y divide-dark-400">
          {events.map((event) => (
            <article key={event.$id} className="flex flex-col justify-between gap-2 p-4 sm:flex-row sm:items-center">
              <div>
                <p className="text-sm font-medium">{event.summary || event.action.replaceAll(".", " ")}</p>
                <p className="mt-1 text-xs capitalize text-dark-600">{event.actorRole} · {event.resourceType} · {event.action.replaceAll(".", " ")}</p>
              </div>
              <time className="shrink-0 text-xs text-dark-600" dateTime={event.$createdAt}>
                {new Date(event.$createdAt).toLocaleString(dateLocale, { timeZone: timezone })}
              </time>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
