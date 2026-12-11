"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

import { createSupabaseBrowserClient } from "@/lib/supabase/client";

/**
 * Red count badge (iMessage-style) on the Inquiries nav item.
 *
 * Trainer: unread conversations (any status) — clears per conversation when
 * the trainer opens it. Customer: unread replies (assistant or coach) —
 * clears when the class chat drawer is opened. Polls every 30s and
 * refetches on navigation, since layouts stay mounted across page changes.
 * Falls back to the pre-`read_at`/`customer_read_at` counts until those
 * columns are migrated.
 */
export function InquiryBadge({
  trainerId,
  customerId,
}: {
  trainerId?: string;
  customerId?: string;
}) {
  const pathname = usePathname();
  const [count, setCount] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;

    async function load() {
      const supabase = createSupabaseBrowserClient();
      const base = supabase.schema("public").from("class_inquiries");
      let open: number | null = null;

      if (trainerId) {
        const query = () =>
          base
            .select("id", { count: "exact", head: true })
            .eq("trainer_id", trainerId);
        const first = await query().is("read_at", null);
        open = first.count;
        if (first.error) open = (await query()).count;
      } else if (customerId) {
        // Count conversations that actually have an assistant/coach reply
        // (the legacy reply snapshot column is no longer written).
        const query = () =>
          base
            .select("id, inquiry_messages!inner(id)", { count: "exact", head: true })
            .eq("customer_id", customerId)
            .in("inquiry_messages.sender_role", ["assistant", "coach"]);
        const first = await query().is("customer_read_at", null);
        open = first.count;
        if (first.error) open = (await query()).count;
      }

      if (!cancelled) setCount(open ?? 0);
    }

    void load();
    const interval = window.setInterval(load, 30_000);
    const onRefreshEvent = () => void load();
    window.addEventListener("inquiry-badge-refresh", onRefreshEvent);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener("inquiry-badge-refresh", onRefreshEvent);
    };
  }, [trainerId, customerId, pathname]);

  if (!count) return null;

  return (
    <span
      aria-label={`${count} unread inquiries`}
      className="grid h-5 min-w-5 place-items-center rounded-full bg-[#ff3b30] px-1 text-[0.65rem] font-bold leading-none text-white"
    >
      {count > 10 ? "10+" : count}
    </span>
  );
}
