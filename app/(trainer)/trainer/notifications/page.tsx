import { EmptyState, PageHeader } from "@/components/ui/primitives";
import { requireTrainerRecord } from "@/lib/trainer";
import { formatDayLabel } from "@/lib/format";

export const metadata = { title: "Notifications" };

export default async function TrainerNotificationsPage() {
  const { profile, trainer, supabase } = await requireTrainerRecord();
  void trainer;

  const { data: notifications } = await supabase
    .schema("public")
    .from("notifications")
    .select("id, title, message, notification_type, is_read, created_at")
    .eq("user_id", profile.id)
    .order("created_at", { ascending: false })
    .limit(50);

  return (
    <div className="grid gap-7">
      <PageHeader
        title="Notifications"
        subtitle="Replies to your inquiries and new class questions."
      />

      {notifications?.length === 0 ? (
        <EmptyState
          icon={<span className="size-6">𕒋</span>}
          title="No notifications yet"
          description="When a student asks about your class, or you send them a reply, it shows up here."
        />
      ) : (
        <div className="grid gap-3">
          {(notifications ?? []).map((n) => (
            <article key={n.id} className="surface grid gap-3 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[0.95rem] font-medium text-ink">{n.title}</p>
                  <p className="text-[0.72rem] text-subtle">
                    {formatDayLabel(n.created_at)}
                  </p>
                </div>
              </div>
              <p className="rounded-[var(--radius-sm)] border border-line bg-page p-3 text-[0.85rem] leading-relaxed text-ink">
                {n.message}
              </p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
