"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import {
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

export function NotificationCenter({
  ready,
  items,
  unreadCount,
  reason,
}: {
  ready: boolean;
  items: NotificationItem[];
  unreadCount: number;
  reason?: string;
}) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState("");
  const [markingAll, setMarkingAll] = useState(false);
  const [error, setError] = useState("");

  const markRead = async (notificationId: string) => {
    setPendingId(notificationId);
    setError("");

    try {
      const result = await markNotificationRead(notificationId);

      if (!result.success) {
        setError(result.error);
        return;
      }

      router.refresh();
    } catch {
      setError("The notification could not be updated.");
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
        return;
      }

      router.refresh();
    } catch {
      setError("Notifications could not be updated.");
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <details className="rounded-xl border border-dark-400 bg-dark-200">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
        <span className="flex items-center gap-2 text-sm font-semibold">
          Notifications
          {ready && unreadCount > 0 && (
            <span className="rounded-full bg-green-700 px-2 py-0.5 text-xs tabular-nums text-white">
              {unreadCount}
            </span>
          )}
        </span>
        <span className="text-xs text-dark-600">View activity</span>
      </summary>

      <div className="space-y-3 border-t border-dark-400 p-4">
        {!ready ? (
          <p className="text-sm leading-6 text-dark-700">
            {reason || "Notifications are not available yet."}
          </p>
        ) : items.length === 0 ? (
          <p className="text-sm text-dark-700">You are all caught up.</p>
        ) : (
          <>
            {unreadCount > 0 && (
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={markingAll}
                  onClick={markAllRead}
                  className="text-xs font-semibold text-green-400 hover:text-green-300 disabled:opacity-50"
                >
                  {markingAll ? "Updating..." : "Mark all as read"}
                </button>
              </div>
            )}
            <div className="max-h-80 space-y-2 overflow-y-auto">
              {items.map((item) => (
                <article
                  key={item.$id}
                  className={
                    item.isRead
                      ? "rounded-lg border border-dark-400 bg-dark-300 p-3"
                      : "rounded-lg border border-green-800/70 bg-green-950/20 p-3"
                  }
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-white">{item.title}</p>
                      <p className="mt-1 text-sm leading-5 text-dark-700">{item.message}</p>
                      <p className="mt-2 text-xs capitalize text-dark-600">
                        {item.type.replaceAll("_", " ")} · {new Date(item.$createdAt).toLocaleString()}
                      </p>
                    </div>
                    {!item.isRead && (
                      <button
                        type="button"
                        disabled={pendingId === item.$id}
                        onClick={() => markRead(item.$id)}
                        className="shrink-0 rounded-lg border border-dark-500 px-2 py-1 text-xs font-medium text-green-300 hover:border-green-600 disabled:opacity-50"
                      >
                        {pendingId === item.$id ? "..." : "Read"}
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      </div>
    </details>
  );
}
