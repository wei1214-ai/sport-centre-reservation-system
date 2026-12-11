import Link from "next/link";
import { MessageSquareText } from "lucide-react";

import { StatusPill } from "@/components/shared/status";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/primitives";
import { requireRole } from "@/lib/auth";
import { listMyInquiries } from "@/lib/class-inquiry";
import { formatDayLabel } from "@/lib/format";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Inquiries" };

export default async function CustomerInquiriesPage() {
  const profile = await requireRole("customer");
  const supabase = await createSupabaseServerClient();
  const inquiries = await listMyInquiries(supabase, profile.id);

  return (
    <div className="grid gap-7">
      <PageHeader
        title="Inquiries"
        subtitle="Questions you asked about a class, and the coach's replies."
        slot={
          <Button asChild variant="outline">
            <Link href="/customer/classes">Ask about a class</Link>
          </Button>
        }
      />

      {inquiries.length === 0 ? (
        <EmptyState
          icon={<MessageSquareText className="size-6" />}
          title="No questions yet"
          description="Open a class and use “Ask about this class” — anything the assistant cannot answer is sent to the coach."
        />
      ) : (
        <div className="grid gap-3">
          {inquiries.map((inquiry) => (
            <article key={inquiry.id} className="surface grid gap-3 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <Link
                    href={`/customer/classes/${inquiry.classId}`}
                    className="text-[0.95rem] font-medium text-ink hover:underline"
                  >
                    {inquiry.classTitle ?? "Class"}
                  </Link>
                  <p className="text-[0.72rem] text-subtle">
                    Asked {formatDayLabel(inquiry.createdAt)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {inquiry.reply && !inquiry.customerReadAt ? (
                    <span
                      aria-label="Unread reply"
                      className="size-2 rounded-full bg-[#ff3b30]"
                    />
                  ) : null}
                  <StatusPill value={inquiry.status} />
                </div>
              </div>

              <p className="rounded-[var(--radius-sm)] border border-line bg-page p-3 text-[0.85rem] leading-relaxed text-ink">
                {inquiry.message}
              </p>

              {inquiry.messages.filter((m) => m.role !== "customer").length ? (
                <div className="grid gap-2">
                  {inquiry.messages
                    .filter((m) => m.role !== "customer")
                    .map((m, idx) => (
                      <div key={`${m.role}-${idx}`} className="mr-auto max-w-[85%]">
                        <div
                          className={`rounded-lg px-3 py-2 text-[0.85rem] leading-relaxed text-ink ${
                            m.role === "assistant"
                              ? "border border-line bg-page"
                              : "border border-brand/20 bg-brand/10"
                          }`}
                        >
                          {m.text}
                        </div>
                        <span className="mt-0.5 block text-[0.62rem] text-subtle">
                          {m.role === "assistant" ? "Assistant" : "Coach"}
                          {m.editedAt ? " · edited" : ""}
                        </span>
                      </div>
                    ))}
                </div>
              ) : inquiry.reply ? (
                <div className="grid gap-1">
                  <p className="text-[0.72rem] font-medium uppercase tracking-wide text-subtle">
                    {inquiry.source === "ai" ? "Assistant reply" : "Coach reply"}
                  </p>
                  <p className="text-[0.85rem] leading-relaxed text-ink">{inquiry.reply}</p>
                </div>
              ) : (
                <p className="text-[0.8rem] text-subtle">
                  Waiting for the coach to reply.
                </p>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
