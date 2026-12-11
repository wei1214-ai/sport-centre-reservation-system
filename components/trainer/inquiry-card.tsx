"use client";

import * as React from "react";
import { MessageSquareDot } from "lucide-react";
import { toast } from "sonner";
import { useForm } from "react-hook-form";
import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/form-fields";
import { SubmitButton } from "@/components/ui/submit-button";
import { StatusPill } from "@/components/shared/status";
import {
  markInquiryReadAction,
  replyToInquiryAction,
  editCoachMessageAction,
} from "@/lib/trainer-actions";
import { useRefresh } from "@/lib/use-refresh";
import { replySchema } from "@/lib/validators";
import { formatDateTime } from "@/lib/format";
import type { InquiryStatus } from "@/types/database";

export type InquiryCardData = {
  id: string;
  subject: string;
  message: string;
  reply: string | null;
  inquiry_status: InquiryStatus;
  source: string;
  read_at: string | null;
  messages: Array<{
    id: string | null;
    role: string;
    text: string;
    createdAt: string | null;
    editedAt: string | null;
    canEdit: boolean;
  }>;
  created_at: string;
  replied_at: string | null;
  classTitle: string | null;
  customerName: string;
  customerEmail: string;
};

export function InquiryCard({ inquiry }: { inquiry: InquiryCardData }) {
  const { isRefreshing, refresh } = useRefresh();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState("");

  const form = useForm<{ reply: string }>({
    resolver: standardSchemaResolver(replySchema.omit({ inquiryId: true })),
    // Replies append to the conversation — never start from the last reply.
    defaultValues: { reply: "" },
  });

  const timeline = inquiry.messages?.length
    ? inquiry.messages
    : [
        {
          id: null,
          role: "customer",
          text: inquiry.message,
          createdAt: inquiry.created_at,
          editedAt: null,
          canEdit: false,
        },
        ...(inquiry.reply
          ? [
              {
                id: null,
                role: inquiry.source === "ai" ? "assistant" : "coach",
                text: inquiry.reply,
                createdAt: inquiry.replied_at,
                editedAt: null,
                canEdit: false,
              },
            ]
          : []),
      ];

  const lastReply = [...timeline].reverse().find((m) => m.role !== "customer");

  const onSubmit = form.handleSubmit(async (values) => {
    setBusy(true);
    const res = await replyToInquiryAction(inquiry.id, values.reply);
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(res.message ?? "Reply sent");
    setOpen(false);
    refresh();
  });

  return (
    <div className="surface flex flex-col gap-2.5 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 truncate text-[0.92rem] font-semibold text-ink">
            {!inquiry.read_at ? (
              <span
                aria-label="Unread"
                className="size-2 shrink-0 rounded-full bg-[#ff3b30]"
              />
            ) : null}
            <span className="truncate">{inquiry.subject}</span>
          </p>
          <p className="mt-0.5 text-[0.75rem] text-subtle">
            {inquiry.classTitle ?? "Class"} · {inquiry.customerName} ·{" "}
            {formatDateTime(inquiry.created_at)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <StatusPill value={inquiry.inquiry_status} />
        </div>
      </div>

      {lastReply ? (
        <p className="rounded-2xl bg-page px-3.5 py-2.5 text-[0.82rem] text-ink">
          <span className="font-semibold">
            {lastReply.role === "assistant" ? "Assistant reply · " : "Your reply · "}
          </span>
          {lastReply.text}
        </p>
      ) : null}

      <div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setOpen(true);
            if (!inquiry.read_at) {
              void markInquiryReadAction(inquiry.id).then((res) => {
                if (res.ok) {
                  window.dispatchEvent(new Event("inquiry-badge-refresh"));
                  refresh();
                }
              });
            }
          }}
        >
          <MessageSquareDot className="size-4" />
          {lastReply ? "View conversation" : "Reply"}
        </Button>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title={inquiry.subject}
          description={`${inquiry.customerName} · ${inquiry.customerEmail}`}
        >
          <div className="grid gap-3.5">
            <div className="grid gap-2">
              {timeline.map((m, idx) => {
                const fromCustomer = m.role === "customer";
                return (
                  <div
                    key={`${m.role}-${idx}`}
                    className={`max-w-[85%] ${fromCustomer ? "ml-auto" : "mr-auto"}`}
                  >
                    {editingId === m.id ? (
                      <form
                        className="grid gap-1.5"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (!m.id) return;
                          setBusy(true);
                          const res = await editCoachMessageAction(m.id, draft);
                          setBusy(false);
                          if (!res.ok) {
                            toast.error(res.error ?? "Could not update this reply.");
                            return;
                          }
                          toast.success("Reply updated");
                          setEditingId(null);
                          refresh();
                        }}
                      >
                        <Textarea
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          maxLength={1000}
                          autoFocus
                          aria-label="Edit your reply"
                        />
                        <div className="flex justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-6 px-2 text-[0.68rem]"
                            disabled={busy}
                            onClick={() => setEditingId(null)}
                          >
                            Cancel
                          </Button>
                          <Button
                            type="submit"
                            size="sm"
                            className="h-6 px-2 text-[0.68rem]"
                            disabled={busy || !draft.trim()}
                          >
                            Save
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <div
                        className={`rounded-lg px-3 py-2 text-[0.85rem] leading-relaxed ${
                          fromCustomer
                            ? "bg-brand text-white"
                            : m.role === "assistant"
                              ? "border border-line bg-page text-ink"
                              : "border border-brand/20 bg-brand/10 text-ink"
                        }`}
                      >
                        {m.text}
                      </div>
                    )}
                    <div
                      className={`mt-0.5 flex items-center gap-2 text-[0.62rem] text-subtle ${
                        fromCustomer ? "justify-end" : ""
                      }`}
                    >
                      <span>
                        {fromCustomer
                          ? inquiry.customerName
                          : m.role === "assistant"
                            ? "Assistant"
                            : "You (coach)"}
                        {m.createdAt ? ` · ${formatDateTime(m.createdAt)}` : ""}
                        {m.editedAt ? " · edited" : ""}
                      </span>
                      {!fromCustomer && m.role === "coach" && m.id && m.canEdit && editingId !== m.id ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={busy}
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
                );
              })}
              {!lastReply ? (
                <p className="text-[0.8rem] text-subtle">Waiting for your reply.</p>
              ) : null}
            </div>

            <form onSubmit={onSubmit} className="grid gap-2">
              <Field label="Reply" required error={form.formState.errors.reply?.message}>
                <Textarea
                  placeholder="Answer the customer's question…"
                  data-error={!!form.formState.errors.reply}
                  {...form.register("reply")}
                />
              </Field>
              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setOpen(false)}
                >
                  Close
                </Button>
                <SubmitButton
                  pendingLabel="Sending…"
                  pending={form.formState.isSubmitting || isRefreshing}
                >
                  Send reply
                </SubmitButton>
              </div>
            </form>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

