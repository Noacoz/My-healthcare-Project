"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

import { getMyWaitlistActivity } from "@/lib/actions/waitlist.actions";

type PatientWaitlistStatus = { id: string; status: string };

export function PatientWaitlistActivity() {
  const router = useRouter();
  const seenStatuses = useRef(new Map<string, string>());
  const hasLoaded = useRef(false);
  const pollInFlight = useRef(false);

  useEffect(() => {
    let active = true;

    const refreshWaitlist = async () => {
      if (document.visibilityState !== "visible" || pollInFlight.current) return;
      pollInFlight.current = true;

      try {
        const result = await getMyWaitlistActivity();
        if (!active || !result.ready) return;

        const currentEntries = result.entries as PatientWaitlistStatus[];
        if (!hasLoaded.current) {
          currentEntries.forEach((entry) => seenStatuses.current.set(entry.id, entry.status));
          hasLoaded.current = true;
          return;
        }

        let changed = false;
        for (const entry of currentEntries) {
          const previousStatus = seenStatuses.current.get(entry.id);
          if (previousStatus !== entry.status) changed = true;
          seenStatuses.current.set(entry.id, entry.status);
        }

        if (changed) router.refresh();
      } catch {
        // A temporary waitlist read failure must not interrupt the patient workspace.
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
  }, [router]);

  return null;
}
