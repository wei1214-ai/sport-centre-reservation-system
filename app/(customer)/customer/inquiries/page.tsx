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
                <StatusPill value={inquiry.status} />
              </div>

              <p className="rounded-[var(--radius-sm)] border border-line bg-page p-3 text-[0.85rem] leading-relaxed text-ink">
                {inquiry.message}
              </p>

              {inquiry.reply ? (
                <div className="grid gap-1">
                  <p className="text-[0.72rem] font-medium uppercase tracking-wide text-subtle">
                    {inquiry.source === "ai" ? "Assistant reply" : "Coach reply"}
                  </p>
                  <p className="text-[0.85rem] leading-relaxed text-ink">{inquiry.reply}</p>
                </div>
              ) : (
                <p className="text-[0.8rem] text-subtle">
                  Waiting for the coach to reply. You will get a notification when they do.
                </p>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
