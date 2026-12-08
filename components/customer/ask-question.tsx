"use client";

import * as React from "react";
import { Loader2, Send, Sparkles, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-fields";

type Message = {
  id: string;
  role: "user" | "assistant" | "system" | "error";
  text: string;
};

const ESCALATED =
  "I can't answer that from the class details, so I've sent it to the coach. You'll get a notification when they reply — check Inquiries in the menu.";

/**
 * Floating chat widget for the class inquiry assistant.
 *
 * Collapses into a small button by default. Clicking it opens a chat panel
 * where the customer can ask questions about the class. Anything the assistant
 * cannot answer is escalated to the trainer's inbox.
 */
export function AskQuestion({ classId }: { classId: string }) {
  const [open, setOpen] = React.useState(false);
  const [question, setQuestion] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [messages, setMessages] = React.useState<Message[]>([]);
  const listRef = React.useRef<HTMLDivElement>(null);

  const addMessage = (role: Message["role"], text: string) => {
    setMessages((prev) => [...prev, { id: crypto.randomUUID(), role, text }]);
  };

  // Keep the newest message in view.
  React.useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, loading, open]);

  // Close with Escape.
  React.useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  async function onAsk() {
    const value = question.trim();
    if (value.length < 3 || loading) return;

    setLoading(true);
    addMessage("user", value);
    setQuestion("");

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 25_000);

      const response = await fetch("/api/class-inquiry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ classId, question: value }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      const data = (await response.json().catch(() => ({}))) as {
        answer?: string | null;
        escalated?: boolean;
        error?: string;
      };

      if (!response.ok) {
        addMessage("error", data.error ?? "Something went wrong. Please try again.");
        return;
      }

      if (typeof data.answer === "string" && data.answer.length > 0) {
        addMessage("assistant", data.answer);
      } else if (data.escalated) {
        addMessage("system", ESCALATED);
      } else {
        addMessage("error", "Could not answer right now. Please try again.");
      }
    } catch {
      addMessage("error", "Could not reach the assistant. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {!open && (
        <button
          onClick={() => setOpen(true)}
          aria-label="Ask about this class"
          className="fixed right-6 bottom-6 z-50 rounded-full border border-line bg-ink p-2.5 text-white shadow-[0_10px_40px_-10px_rgba(12,12,13,0.35)] hover:bg-ink/[0.9] transition-all focus-visible:ring-2 focus-visible:ring-ink/20"
        >
          <Sparkles className="size-5 shrink-0" aria-hidden />
        </button>
      )}

      {open && (
        <div className="fixed inset-x-4 bottom-4 z-50 flex h-[min(520px,calc(100dvh-2rem))] flex-col rounded-[1.25rem] border border-line bg-white shadow-[0_24px_70px_rgba(12,12,13,0.25)] sm:inset-x-auto sm:right-6 sm:bottom-6 sm:h-[520px] sm:w-[400px]">
          <div className="flex items-center justify-between gap-2 rounded-t-[1.25rem] border-b border-line bg-ink/5 px-4 py-3">
            <div className="flex items-center gap-2">
              <Sparkles className="size-4 text-brand" aria-hidden />
              <span className="text-[0.85rem] font-medium text-ink">Ask about this class</span>
            </div>
            <button
              onClick={() => setOpen(false)}
              aria-label="Close"
              className="rounded-full p-1 text-subtle hover:bg-line hover:text-ink transition-colors"
            >
              <X className="size-4" />
            </button>
          </div>

          <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
            <p className="text-[0.72rem] text-subtle mb-1">
              Quick answers from this class&apos;s details. Anything the assistant
              cannot answer is sent to the coach.
            </p>

            {messages.length === 0 && (
              <p className="text-[0.78rem] text-subtle text-center py-4">Ask your first question.</p>
            )}

            {messages.map((m) => (
              <div
                key={m.id}
                className={`max-w-[85%] ${m.role === "user" ? "ml-auto" : "mr-auto"}`}
              >
                <div
                  className={`rounded-lg px-3 py-2 text-[0.8rem] leading-relaxed ${
                    m.role === "user"
                      ? "bg-brand text-white"
                      : m.role === "error"
                        ? "bg-danger-soft text-danger"
                        : m.role === "system"
                          ? "border border-dashed border-line bg-white text-ink"
                          : "bg-page border border-line text-ink"
                  }`}
                >
                  {m.text}
                </div>
                <span className="text-[0.62rem] text-subtle block mt-0.5">
                  {m.role === "user" ? "You" : m.role === "assistant" ? "Assistant" : "Notice"}
                </span>
              </div>
            ))}

            {loading && (
              <div className="mr-auto max-w-[85%]">
                <div className="flex items-center gap-2 rounded-lg border border-line bg-page px-3 py-2 text-[0.8rem] text-subtle">
                  <Loader2 className="size-3.5 animate-spin" aria-hidden />
                  Checking the class details…
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-line p-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onAsk();
              }}
              className="flex gap-2"
            >
              <Input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="e.g. Do I need to bring my own racket?"
                maxLength={300}
                autoFocus
                disabled={loading}
                className="flex-1 text-[0.8rem]"
              />
              <Button
                type="submit"
                disabled={loading || question.trim().length < 3}
                className="text-[0.8rem] px-3"
              >
                {loading ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Send className="size-3.5" />
                )}
              </Button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
