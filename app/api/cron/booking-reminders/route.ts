import { NextResponse } from "next/server";

import { runDailyReminders } from "@/lib/reminders";

/**
 * Daily reminder job. Vercel Cron calls this at 01:00 UTC (09:00 Malaysia time)
 * and sends `Authorization: Bearer <CRON_SECRET>` when CRON_SECRET is set.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json(
      { ok: false, error: "CRON_SECRET is not configured." },
      { status: 503 },
    );
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const summary = await runDailyReminders();
  return NextResponse.json(summary, { status: summary.ok ? 200 : 500 });
}
