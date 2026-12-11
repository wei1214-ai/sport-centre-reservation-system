"use client";

import * as React from "react";
import { Loader2, Send, Sparkles, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-fields";
import {
  editMyMessageAction,
  markClassInquiriesReadAction,
} from "@/lib/customer-actions";

type Message = {
  id: string;
  role: "user" | "assistant" | "coach" | "system";
  text: string;
  dbId?: string | null;
  createdAt?: string | null;
  editedAt?: string | null;
  canEdit?: boolean;
};

const ESCALATED =
  "I can't answer that from the class details, so I've sent it to the coach. Check Inquiries in the menu for their reply.";

/**
 * Side chat drawer for the class inquiry assistant.
 *
 * Slides out from the right. Opens with the customer's past questions and
 * replies for this class (persisted in the database), so closing and reopening
 * keeps the conversation history. Anything the assistant cannot answer is
 * escalated to the coach's inbox.
 */
export function AskQuestion({ classId }: { classId: string }) {
  const [open, setOpen] = React.useState(false);
  const [question, setQuestion] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState("");
  const [messages, setMessages] = React.useState<Message[]>([]);
  const listRef = React.useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  };

  // Load history when the drawer opens, and reload it when the window
  // regains focus (the coach may have replied in the meantime).
  React.useEffect(() => {
    if (!open) return;

    let cancelled = false;

    async function loadHistory() {
      let rows: Array<{
        id: string;
        createdAt: string;
        message: string;
        reply: string | null;
        source: string;
        messages?: Array<{
          id?: string | null;
          role: string;
          text: string;
          createdAt: string | null;
          editedAt?: string | null;
          canEdit?: boolean;
        }>;
      }> | null = null;
      try {
        const res = await fetch(`/api/class-inquiry?classId=${encodeURIComponent(classId)}`);
        rows = await res.json().catch(() => null);
      } catch {
        return;
      }
      if (cancelled) return;

      const msgs: Message[] = [];
      (rows ?? []).forEach((row) => {
        if (row.messages?.length) {
          row.messages.forEach((m) => {
            msgs.push({
              id: crypto.randomUUID(),
              role: m.role === "customer" ? "user" : m.role === "assistant" ? "assistant" : "coach",
              text: m.text,
              dbId: m.id ?? null,
              createdAt: m.createdAt,
              editedAt: m.editedAt ?? null,
              canEdit: m.canEdit,
            });
          });
        } else {
          msgs.push({
            id: crypto.randomUUID(),
            role: "user",
            text: row.message,
            createdAt: row.createdAt,
          });
          if (row.reply) {
            msgs.push({
              id: crypto.randomUUID(),
              role: row.source === "ai" ? "assistant" : "coach",
              text: row.reply,
            });
          }
        }
      });
      // Merge instead of replacing, so a question sent while this fetch was
      // in flight is not wiped out when the history response lands.
      setMessages((prev) => {
        const extra = prev.filter(
          (m) => !msgs.some((f) => f.role === m.role && f.text === m.text),
        );
        return [...msgs, ...extra];
      });
      scrollToBottom();
      // Opening the conversation counts as reading its replies.
      void markClassInquiriesReadAction(classId).then(() => {
        window.dispatchEvent(new Event("inquiry-badge-refresh"));
      });
    }

    void loadHistory();
    window.addEventListener("focus", loadHistory);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", loadHistory);
    };
  }, [classId, open]);

  React.useEffect(() => {
    scrollToBottom();
  }, [messages]);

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
    if (value.length < 1 || loading) return;

    const userMsg: Message = {
      id: crypto.randomUUID(),
      role: "user",
      text: value,
      createdAt: new Date().toISOString(),
      canEdit: true,
    };
    setMessages((prev) => [...prev, userMsg]);
    setQuestion("");
    setLoading(true);
    scrollToBottom();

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
        unavailable?: boolean;
        messageId?: string | null;
        error?: string;
      };

      if (!response.ok) {
        setMessages((prev) => [
          ...prev,
          { id: crypto.randomUUID(), role: "system", text: data.error ?? "Something went wrong." },
        ]);
        return;
      }

      // Attach the persisted message id to the just-sent bubble so it can be edited.
      if (data.messageId) {
        const dbId = data.messageId;
        setMessages((prev) => {
          let patched = false;
          return prev.map((m) => {
            if (!patched && m.role === "user" && m.text === value && !m.dbId) {
              patched = true;
              return { ...m, dbId };
            }
            return m;
          });
        });
      }

      const answerText = typeof data.answer === "string" ? data.answer : null;
      if (answerText) {
        setMessages((prev) => [
          ...prev,
          { id: crypto.randomUUID(), role: "assistant", text: answerText },
        ]);
      } else if (data.unavailable) {
        setMessages((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            role: "system",
            text: "The assistant is unavailable right now. Please try again later.",
          },
        ]);
      } else if (data.escalated) {
        setMessages((prev) => [
          ...prev,
          { id: crypto.randomUUID(), role: "system", text: ESCALATED },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          { id: crypto.randomUUID(), role: "system", text: "Could not answer right now. Please try again." },
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        { id: crypto.randomUUID(), role: "system", text: "Could not reach the assistant. Please try again." },
      ]);
    } finally {
      setLoading(false);
      scrollToBottom();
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
        <div className="fixed right-0 top-0 z-50 h-full w-[400px] flex flex-col border-l border-line bg-white shadow-[0_24px_70px_rgba(12,12,13,0.25)]">
          <div className="flex items-center justify-between gap-2 border-b border-line bg-ink/5 px-4 py-3">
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
            {messages.length === 0 && (
              <p className="text-[0.78rem] text-subtle text-center py-8">Ask your first question.</p>
            )}

            {messages.map((m) => (
              <div
                key={m.id}
                className={`max-w-[85%] ${m.role === "user" ? "ml-auto" : "mr-auto"}`}
              >
                {editingId === m.id ? (
                  <form
                    className="grid gap-1.5"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!m.dbId) return;
                      const res = await editMyMessageAction(m.dbId, draft);
                      if (!res.ok) {
                        setMessages((prev) => [
                          ...prev,
                          {
                            id: crypto.randomUUID(),
                            role: "system",
                            text: res.error ?? "Could not update this message.",
                          },
                        ]);
                        return;
                      }
                      setMessages((prev) =>
                        prev.map((x) =>
                          x.id === m.id
                            ? { ...x, text: draft.trim(), editedAt: new Date().toISOString() }
                            : x,
                        ),
                      );
                      setEditingId(null);
                    }}
                  >
                    <Input
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      maxLength={99}
                      autoFocus
                      aria-label="Edit your message"
                    />
                    <div className="flex justify-end gap-1.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-[0.68rem]"
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="submit"
                        size="sm"
                        className="h-6 px-2 text-[0.68rem]"
                        disabled={!draft.trim() || draft.trim().length >= 100}
                      >
                        Save
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div
                    className={`rounded-lg px-3 py-2 text-[0.8rem] leading-relaxed ${
                      m.role === "user"
                        ? "bg-brand text-white"
                        : m.role === "system"
                          ? "bg-danger-soft text-danger"
                          : m.role === "coach"
                            ? "bg-brand/10 border border-brand/20 text-ink"
                            : "bg-page border border-line text-ink"
                    }`}
                  >
                    {m.text}
                  </div>
                )}
                <div
                  className={`mt-0.5 flex items-center gap-2 text-[0.62rem] text-subtle ${
                    m.role === "user" ? "justify-end" : ""
                  }`}
                >
                  <span>
                    {m.role === "user"
                      ? "You"
                      : m.role === "assistant"
                        ? "Assistant"
                        : m.role === "coach"
                          ? "Coach"
                          : "Notice"}
                    {m.editedAt ? " · edited" : ""}
                  </span>
                  {m.role === "user" && m.dbId && m.canEdit && editingId !== m.id ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={loading}
                      className="h-6 px-2 text-[0.62rem] font-medium text-brand hover:bg-brand/10"
                      onClick={() => {
                        setEditingId(m.id);
                        setDraft(m.text);
                      }}
                    >
                      Edit
                    </Button>
                  ) : null}
                </div>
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
                maxLength={99}
                autoFocus
                disabled={loading}
                className="flex-1 text-[0.8rem]"
              />
              <Button
                type="submit"
                disabled={loading || question.trim().length < 1}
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
