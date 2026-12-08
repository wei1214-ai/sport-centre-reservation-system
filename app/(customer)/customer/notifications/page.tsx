import Link from "next/link";
import { Bell } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/primitives";
import { requireRole } from "@/lib/auth";
import { formatDayLabel } from "@/lib/format";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Notifications" };

export default async function CustomerNotificationsPage() {
  const profile = await requireRole("customer");
  const supabase = await createSupabaseServerClient();

  const { data: notifications } = await supabase
    .schema("public")
    .from("notifications")
    .select("*")
    .eq("user_id", profile.id)
    .order("created_at", { ascending: false })
    .limit(50);

  return (
    <div className="grid gap-7">
      <PageHeader
        title="Notifications"
        subtitle="Coach replies and updates about your account."
        slot={
          <Button asChild variant="outline">
            <Link href="/customer/inquiries">My inquiries</Link>
          </Button>
        }
      />

      {notifications?.length ? (
        <div className="grid gap-2">
          {notifications.map((n) => (
            <article key={n.id} className="surface flex items-start gap-3 p-4">
              <Bell className="mt-0.5 size-4 shrink-0 text-subtle" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-2">
                  <p className="text-[0.88rem] font-medium text-ink">{n.title}</p>
                  <span className="text-[0.7rem] text-subtle">
                    {formatDayLabel(n.created_at)}
                  </span>
                </div>
                <p className="text-[0.82rem] leading-relaxed text-subtle">{n.message}</p>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<Bell className="size-6" />}
          title="No notifications yet"
          description="Messages from your coach and important account updates will appear here."
        />
      )}
    </div>
  );
}
