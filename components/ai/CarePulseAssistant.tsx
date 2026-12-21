"use client";

import { Bot, LoaderCircle, MessageCircle, Sparkles, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type Message = { role: "user" | "assistant"; content: string };
type AssistantIntent = "appointment_metrics" | "appointment_statuses" | "platform_help";

const initialMessage: Message = {
  role: "assistant",
  content:
    "Hi, I'm CarePulse AI. I can explain platform workflows and appointment statuses using built-in guidance. AI-generated appointment metrics are currently disabled while privacy and provider safeguards are reviewed. Never share patient or clinical information here.",
};

const suggestions: Array<{ label: string; intent: AssistantIntent }> = [
  { label: "Explain my appointment metrics", intent: "appointment_metrics" },
  { label: "What do appointment statuses mean?", intent: "appointment_statuses" },
  { label: "How can I use CarePulse?", intent: "platform_help" },
];

export function CarePulseAssistant() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([initialMessage]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, loading, open]);

  async function sendIntent(intent: AssistantIntent, label: string) {
    if (loading) return;

    setMessages((current) => [
      ...current.slice(-18),
      { role: "user", content: label },
    ]);
    setError("");
    setLoading(true);

    try {
      const response = await fetch("/api/ai/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ intent }),
      });
      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          typeof result?.error === "string"
            ? result.error
            : "The assistant is temporarily unavailable.",
        );
      }

      if (typeof result?.answer !== "string" || !result.answer.trim()) {
        throw new Error("The assistant returned an invalid response.");
      }

      setMessages((current) => [
        ...current.slice(-18),
        { role: "assistant", content: result.answer.slice(0, 1800) },
      ]);
    } catch (requestError: unknown) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "The assistant is temporarily unavailable.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed bottom-5 right-5 z-[90] flex flex-col items-end gap-3">
      {open && (
        <section
          aria-label="CarePulse AI assistant"
          className="flex h-[min(620px,calc(100dvh-112px))] w-[min(390px,calc(100vw-32px))] flex-col overflow-hidden rounded-2xl border border-dark-500 bg-dark-200 shadow-2xl shadow-black/40"
        >
          <header className="flex items-center justify-between border-b border-dark-400 bg-dark-300 px-4 py-3.5">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-green-500/15 text-green-400">
                <Sparkles size={19} />
              </span>
              <div>
                <p className="font-semibold text-white">CarePulse AI</p>
                <p className="text-xs text-dark-700">Fixed-topic assistant</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close CarePulse AI"
              className="rounded-lg p-2 text-dark-700 transition hover:bg-dark-400 hover:text-white"
            >
              <X size={18} />
            </button>
          </header>

          <div className="flex-1 space-y-4 overflow-y-auto p-4" aria-live="polite">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-green-500/15 text-green-400">
                <Bot size={16} />
              </span>
              <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tl-sm border border-dark-400 bg-dark-300 px-3.5 py-3 text-sm leading-6 text-dark-700">
                {initialMessage.content}
              </p>
            </div>

            {messages.slice(1).map((message, index) => (
              <div
                key={index}
                className={message.role === "user" ? "flex justify-end" : "flex items-start gap-2.5"}
              >
                {message.role === "assistant" && (
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-green-500/15 text-green-400">
                    <Bot size={16} />
                  </span>
                )}
                <p
                  className={
                    message.role === "user"
                      ? "max-w-[86%] whitespace-pre-wrap rounded-2xl rounded-tr-sm bg-green-600 px-3.5 py-3 text-sm leading-6 text-white"
                      : "max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tl-sm border border-dark-400 bg-dark-300 px-3.5 py-3 text-sm leading-6 text-dark-700"
                  }
                >
                  {message.content}
                </p>
              </div>
            ))}

            {messages.length === 1 && (
              <div className="flex flex-wrap gap-2 pl-9">
                {suggestions.map((suggestion) => (
                  <button
                    key={suggestion.intent}
                    type="button"
                    onClick={() => void sendIntent(suggestion.intent, suggestion.label)}
                    disabled={loading}
                    className="rounded-full border border-dark-500 px-3 py-2 text-left text-xs text-dark-700 transition hover:border-green-500/60 hover:text-green-300 disabled:opacity-50"
                  >
                    {suggestion.label}
                  </button>
                ))}
              </div>
            )}

            {loading && (
              <div className="flex items-center gap-2 pl-9 text-xs text-dark-600">
                <LoaderCircle size={15} className="animate-spin text-green-400" />
                CarePulse AI is preparing a response…
              </div>
            )}
            {error && (
              <p role="alert" className="ml-9 rounded-xl border border-amber-900/70 bg-amber-950/30 px-3 py-2 text-xs leading-5 text-amber-200">
                {error}
              </p>
            )}
            <div ref={endRef} />
          </div>

          <footer className="border-t border-dark-400 p-3">
            <p className="px-1 text-[10px] leading-4 text-dark-600">
              Choose a predefined topic. No free-text messages or chat history are sent. Appointment metrics AI remains disabled until the required privacy, retention, processor and cross-border approvals are verified. This assistant is not for medical advice or emergencies.
            </p>
          </footer>
        </section>
      )}

      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-label={open ? "Close CarePulse AI assistant" : "Open CarePulse AI assistant"}
        aria-expanded={open}
        className="group flex h-14 items-center gap-2.5 rounded-full border border-green-400/30 bg-green-600 px-5 text-sm font-semibold text-white shadow-xl shadow-green-950/30 transition hover:-translate-y-0.5 hover:bg-green-500"
      >
        {open ? <X size={19} /> : <MessageCircle size={19} />}
        <span>{open ? "Close assistant" : "Ask CarePulse AI"}</span>
      </button>
    </div>
  );
}
