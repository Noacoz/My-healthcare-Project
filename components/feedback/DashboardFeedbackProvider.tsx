"use client";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
export type FeedbackVariant = "success" | "error" | "warning" | "info";
export type FeedbackInput = { title: string; message?: string; variant?: FeedbackVariant };
type FeedbackToast = FeedbackInput & { id: number };
type FeedbackContextValue = { notify: (input: FeedbackInput) => void };
const FeedbackContext = createContext<FeedbackContextValue | undefined>(undefined);
const variantStyles: Record<FeedbackVariant, string> = {
  success: "border-green-800/80 bg-dark-200 text-green-100",
  error: "border-red-800/80 bg-dark-200 text-red-100",
  warning: "border-amber-800/80 bg-dark-200 text-amber-100",
  info: "border-cyan-800/80 bg-dark-200 text-cyan-100",
};
function FeedbackToastView({ toast, onDismiss }: { toast: FeedbackToast; onDismiss: (id: number) => void }) {
  useEffect(() => {
    const timeoutId = window.setTimeout(() => onDismiss(toast.id), toast.variant === "error" ? 8000 : 6000);
    return () => window.clearTimeout(timeoutId);
  }, [onDismiss, toast.id, toast.variant]);
  const Icon = toast.variant === "error" ? AlertCircle : toast.variant === "warning" ? AlertTriangle : toast.variant === "info" ? Info : CheckCircle2;
  return (
    <article role={toast.variant === "error" ? "alert" : "status"} className={`pointer-events-auto flex w-full items-start gap-3 rounded-xl border p-4 shadow-2xl shadow-black/20 backdrop-blur-xl ${variantStyles[toast.variant || "success"]}`}>
      <Icon aria-hidden="true" size={19} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{toast.title}</p>{toast.message && <p className="mt-1 text-xs leading-5 text-dark-700">{toast.message}</p>}</div>
      <button type="button" aria-label="Dismiss notification" onClick={() => onDismiss(toast.id)} className="rounded-md p-1 text-dark-600 transition hover:bg-dark-400 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-400"><X aria-hidden="true" size={16} /></button>
    </article>
  );
}
export function DashboardFeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<FeedbackToast[]>([]);
  const nextId = useRef(1);
  const notify = useCallback((input: FeedbackInput) => {
    const id = nextId.current++;
    setToasts((current) => [...current.slice(-2), { ...input, id }]);
  }, []);
  const dismiss = useCallback((id: number) => setToasts((current) => current.filter((toast) => toast.id !== id)), []);
  return <FeedbackContext.Provider value={{ notify }}>{children}<div role="region" aria-label="Action notifications" aria-live="polite" aria-relevant="additions" className="pointer-events-none fixed inset-x-0 top-4 z-[120] flex flex-col items-center gap-2 px-4 sm:inset-x-auto sm:right-6 sm:w-[min(92vw,26rem)] sm:items-end">{toasts.map((toast) => <FeedbackToastView key={toast.id} toast={toast} onDismiss={dismiss} />)}</div></FeedbackContext.Provider>;
}
export function useActionFeedback() {
  const context = useContext(FeedbackContext);
  if (!context) throw new Error("useActionFeedback must be used inside DashboardFeedbackProvider.");
  return context;
}
