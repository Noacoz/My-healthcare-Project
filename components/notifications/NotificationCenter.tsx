"use client";

import { Bell, CheckCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";
import {
  getMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/actions/notification.actions";

type NotificationItem = {
  $id: string;
  title: string;
  message: string;
  type: string;
  isRead: boolean;
  $createdAt: string;
};

type NotificationSnapshot = {
  ready: boolean;
  items: NotificationItem[];
  unreadCount: number;
  reason?: string;
};

const initialSnapshot: NotificationSnapshot = {
  ready: false,
  items: [],
  unreadCount: 0,
  reason: "Loading notifications…",
};

export function NotificationCenter() {
  const { notify } = useActionFeedback();
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [pendingId, setPendingId] = useState("");
  const [markingAll, setMarkingAll] = useState(false);
  const [error, setError] = useState("");
  const seenIds = useRef(new Set<string>());
  const hasLoaded = useRef(false);
  const pollInFlight = useRef(false);

  useEffect(() => {
    let active = true;

    const refreshNotifications = async () => {
      if (document.visibilityState !== "visible" || pollInFlight.current) return;
      pollInFlight.current = true;

      try {
        const result = await getMyNotifications();
        if (!active) return;

        if (!result.ready) {
          setSnapshot({
            ready: false,
            items: [],
            unreadCount: 0,
            reason: result.reason || "Notifications are not available right now.",
          });
          return;
        }

        const nextItems = result.items as unknown as NotificationItem[];
        const incoming = hasLoaded.current
          ? nextItems.filter((item) => !seenIds.current.has(item.$id))
          : [];

        nextItems.forEach((item) => seenIds.current.add(item.$id));
        hasLoaded.current = true;
        setSnapshot({
          ready: true,
          items: nextItems,
          unreadCount: result.unreadCount,
        });

        incoming.slice(0, 3).reverse().forEach((item) => {
          notify({ variant: "info", title: item.title, message: item.message });
        });
      } catch {
        if (!hasLoaded.current) {
          setSnapshot({
            ready: false,
            items: [],
            unreadCount: 0,
            reason: "Notifications could not be loaded. Try refreshing this page.",
          });
        }
      } finally {
        pollInFlight.current = false;
      }
    };

    void refreshNotifications();
    const intervalId = window.setInterval(refreshNotifications, 45_000);
    const onFocus = () => void refreshNotifications();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void refreshNotifications();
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

  const markRead = async (notificationId: string) => {
    setPendingId(notificationId);
    setError("");

    try {
      const result = await markNotificationRead(notificationId);
      if (!result.success) {
        setError(result.error);
        notify({ variant: "error", title: "Notification not updated", message: result.error });
        return;
      }

      setSnapshot((current) => ({
        ...current,
        items: current.items.map((item) => item.$id === notificationId ? { ...item, isRead: true } : item),
        unreadCount: Math.max(0, current.unreadCount - 1),
      }));
    } catch {
      setError("The notification could not be updated.");
      notify({ variant: "error", title: "Notification not updated", message: "Refresh and try again." });
    } finally {
      setPendingId("");
    }
  };

  const markAllRead = async () => {
    setMarkingAll(true);
    setError("");

    try {
      const result = await markAllNotificationsRead();
      if (!result.success) {
        setError(result.error);
        notify({ variant: "error", title: "Notifications not updated", message: result.error });
        return;
      }

      setSnapshot((current) => ({
        ...current,
        items: current.items.map((item) => ({ ...item, isRead: true })),
        unreadCount: 0,
      }));
    } catch {
      setError("Notifications could not be updated.");
      notify({ variant: "error", title: "Notifications not updated", message: "Refresh and try again." });
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <details className="relative">
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-xl border border-dark-500 bg-dark-200 px-3 py-2 text-sm font-medium text-white transition hover:border-green-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-400">
        <Bell aria-hidden="true" size={17} className="text-green-300" />
        <span>Notifications</span>
        {snapshot.unreadCount > 0 && (
          <span className="rounded-full bg-green-700 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white">
            {snapshot.unreadCount > 99 ? "99+" : snapshot.unreadCount}
          </span>
        )}
      </summary>

      <section
        aria-label="Notification inbox"
        className="absolute right-0 z-[130] mt-2 w-[min(92vw,25rem)] overflow-hidden rounded-2xl border border-dark-400 bg-dark-200 shadow-2xl shadow-black/40"
      >
        <div className="flex items-center justify-between gap-3 border-b border-dark-400 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-white">Your inbox</h2>
            <p className="mt-0.5 text-xs text-dark-600">Live updates while this workspace is open</p>
          </div>
          {snapshot.ready && snapshot.unreadCount > 0 && (
            <button
              type="button"
              disabled={markingAll}
              onClick={markAllRead}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-green-300 transition hover:bg-dark-300 disabled:opacity-50"
            >
              <CheckCheck aria-hidden="true" size={14} />
              {markingAll ? "Updating…" : "Mark all read"}
            </button>
          )}
        </div>

        <div className="max-h-[min(70vh,26rem)] space-y-2 overflow-y-auto p-3">
          {!snapshot.ready ? (
            <p role="status" className="p-3 text-sm leading-5 text-dark-700">{snapshot.reason}</p>
          ) : snapshot.items.length === 0 ? (
            <p className="rounded-xl border border-dashed border-dark-500 p-5 text-center text-sm text-dark-700">
              You are all caught up.
            </p>
          ) : (
            snapshot.items.map((item) => (
              <article
                key={item.$id}
                className={item.isRead
                  ? "rounded-xl border border-dark-400 bg-dark-300 p-3"
                  : "rounded-xl border border-green-800/70 bg-green-950/20 p-3"}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white">{item.title}</p>
                    <p className="mt-1 text-sm leading-5 text-dark-700">{item.message}</p>
                    <p className="mt-2 text-[11px] capitalize text-dark-600">
                      {item.type.replaceAll("_", " ")} · {new Date(item.$createdAt).toLocaleString()}
                    </p>
                  </div>
                  {!item.isRead && (
                    <button
                      type="button"
                      disabled={pendingId === item.$id}
                      onClick={() => void markRead(item.$id)}
                      className="shrink-0 rounded-lg border border-dark-500 px-2.5 py-1.5 text-xs font-medium text-green-300 transition hover:border-green-600 disabled:opacity-50"
                    >
                      {pendingId === item.$id ? "…" : "Read"}
                    </button>
                  )}
                </div>
              </article>
            ))
          )}
          {error && <p role="alert" className="px-2 py-1 text-xs text-red-300">{error}</p>}
        </div>
      </section>
    </details>
  );
}
