"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

import { createSupabaseBrowserClient } from "@/lib/supabase/client";

/**
 * Red count badge (iMessage-style) showing how many customer inquiries are
 * still open and unread for this trainer. Opening the inbox marks them read
 * (see the inquiries page), which clears the badge. Polls every 30s and
 * refetches on navigation, since layouts stay mounted across page changes.
 */
export function InquiryBadge({ trainerId }: { trainerId: string }) {
  const pathname = usePathname();
  const [count, setCount] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;

    async function load() {
      const supabase = createSupabaseBrowserClient();
      const openQuery = () =>
        supabase
          .schema("public")
          .from("class_inquiries")
          .select("id", { count: "exact", head: true })
          .eq("trainer_id", trainerId)
          .eq("inquiry_status", "open");
      const first = await openQuery().is("read_at", null);
      let open = first.count;
      if (first.error) {
        // read_at column not migrated yet — fall back to counting all open.
        open = (await openQuery()).count;
      }
      if (!cancelled) setCount(open ?? 0);
    }

    void load();
    const interval = window.setInterval(load, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [trainerId, pathname]);

  if (!count) return null;

  return (
    <span
      aria-label={`${count} open inquiries`}
      className="grid h-5 min-w-5 place-items-center rounded-full bg-[#ff3b30] px-1 text-[0.65rem] font-bold leading-none text-white"
    >
      {count > 10 ? "10+" : count}
    </span>
  );
}
