"use client";

import { useEffect, useRef, useState } from "react";
import { Bot, LoaderCircle, MessageCircle, Send, Sparkles, X } from "lucide-react";

type Message = { role: "user" | "assistant"; content: string };

const initialMessage: Message = {
  role: "assistant",
  content:
    "Hi, I'm CarePulse AI. I can explain your appointment totals and status breakdown, and guide you around the platform. What would you like to know?",
};

const suggestions = [
  "Explain my appointment metrics",
  "What do the appointment statuses mean?",
  "How can I use CarePulse?",
];

export function CarePulseAssistant() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([initialMessage]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, loading, open]);

  async function sendMessage(value = input) {
    const content = value.trim();
    if (!content || loading || content.length > 1200) return;

    const nextMessages = [...messages, { role: "user" as const, content }];
    setMessages(nextMessages);
    setInput("");
    setError("");
    setLoading(true);

    try {
      const response = await fetch("/api/ai/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: nextMessages.slice(-8) }),
      });
      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          typeof result?.error === "string"
            ? result.error
            : "The assistant is temporarily unavailable."
        );
      }

      setMessages((current) => [
        ...current,
        { role: "assistant", content: result.answer },
      ]);
    } catch (requestError: unknown) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "The assistant is temporarily unavailable."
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
                <p className="text-xs text-dark-700">AI-powered platform assistant</p>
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
              <p className="max-w-[85%] rounded-2xl rounded-tl-sm border border-dark-400 bg-dark-300 px-3.5 py-3 text-sm leading-6 text-dark-700">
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
                    key={suggestion}
                    type="button"
                    onClick={() => void sendMessage(suggestion)}
                    disabled={loading}
                    className="rounded-full border border-dark-500 px-3 py-2 text-left text-xs text-dark-700 transition hover:border-green-500/60 hover:text-green-300 disabled:opacity-50"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            )}

            {loading && (
              <div className="flex items-center gap-2 pl-9 text-xs text-dark-600">
                <LoaderCircle size={15} className="animate-spin text-green-400" />
                CarePulse AI is thinking…
              </div>
            )}
            {error && (
              <p role="alert" className="ml-9 rounded-xl border border-amber-900/70 bg-amber-950/30 px-3 py-2 text-xs leading-5 text-amber-200">
                {error}
              </p>
            )}
            <div ref={endRef} />
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void sendMessage();
            }}
            className="border-t border-dark-400 p-3"
          >
            <div className="flex items-end gap-2 rounded-xl border border-dark-500 bg-dark-300 p-2 focus-within:border-green-500/70">
              <textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void sendMessage();
                  }
                }}
                maxLength={1200}
                rows={2}
                placeholder="Ask CarePulse AI…"
                aria-label="Message CarePulse AI"
                className="max-h-28 min-h-10 flex-1 resize-none bg-transparent px-1 py-2 text-sm text-white outline-none placeholder:text-dark-600"
              />
              <button
                type="submit"
                disabled={!input.trim() || loading}
                aria-label="Send message"
                className="mb-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-green-600 text-white transition hover:bg-green-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {loading ? <LoaderCircle size={16} className="animate-spin" /> : <Send size={16} />}
              </button>
            </div>
            <p className="mt-2 px-1 text-[10px] leading-4 text-dark-600">
              AI can make mistakes. Messages are sent to Vercel AI Gateway for model processing and are not saved in CarePulse. Do not enter patient names, IDs, diagnoses, prescriptions or other private health information. Not for medical advice or emergencies.
            </p>
          </form>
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
