"use client";

import * as React from "react";
import { Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form-fields";

type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "answer"; text: string }
  | { kind: "escalated" }
  | { kind: "error"; text: string };

/** Asks the class assistant a question; falls back to the trainer's inbox. */
export function AskQuestion({ classId }: { classId: string }) {
  const [question, setQuestion] = React.useState("");
  const [state, setState] = React.useState<State>({ kind: "idle" });

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = question.trim();
    if (value.length < 3) {
      setState({ kind: "error", text: "Write your question first." });
      return;
    }

    setState({ kind: "loading" });
    try {
      const response = await fetch("/api/class-inquiry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ classId, question: value }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        answer?: string | null;
        escalated?: boolean;
        error?: string;
      };

      if (!response.ok) {
        setState({ kind: "error", text: data.error ?? "Something went wrong." });
        return;
      }
      if (typeof data.answer === "string" && data.answer.length > 0) {
        setState({ kind: "answer", text: data.answer });
        setQuestion("");
        return;
      }
      if (data.escalated) {
        setState({ kind: "escalated" });
        setQuestion("");
        return;
      }
      setState({ kind: "error", text: "Could not answer right now. Please try again." });
    } catch {
      setState({ kind: "error", text: "Could not reach the assistant. Please try again." });
    }
  }

  const loading = state.kind === "loading";

  return (
    <section className="surface grid gap-3 p-5">
      <div className="flex items-center gap-2">
        <Sparkles className="size-4 text-brand" aria-hidden />
        <h2 className="section-title">Ask about this class</h2>
      </div>
      <p className="text-[0.78rem] text-subtle">
        Quick answers from this class&apos;s details. Anything the assistant cannot
        answer is sent to the coach.
      </p>

      <form className="grid gap-2" onSubmit={onSubmit}>
        <Textarea
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          maxLength={300}
          disabled={loading}
          placeholder="e.g. Do I need to bring my own racket?"
          aria-label="Your question"
        />
        <div className="flex items-center justify-between gap-3">
          <span className="text-[0.72rem] text-subtle">{question.length}/300</span>
          <Button type="submit" disabled={loading || question.trim().length < 3}>
            {loading ? "Thinking…" : "Ask"}
          </Button>
        </div>
      </form>

      {state.kind === "answer" ? (
        <div className="rounded-[var(--radius-sm)] border border-line bg-page p-3 text-[0.85rem] leading-relaxed text-ink">
          {state.text}
        </div>
      ) : null}

      {state.kind === "escalated" ? (
        <p className="rounded-[var(--radius-sm)] border border-line bg-page p-3 text-[0.82rem] text-subtle">
          I can&apos;t answer that from the class details, so your question has been
          sent to the coach. You will get a notification when they reply — check
          Inquiries in the menu.
        </p>
      ) : null}

      {state.kind === "error" ? (
        <p className="text-[0.78rem] font-medium text-danger">{state.text}</p>
      ) : null}
    </section>
  );
}
