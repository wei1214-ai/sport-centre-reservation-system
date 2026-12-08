import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { format } from "date-fns";
import { TZDate } from "@date-fns/tz";

import { DISPLAY_TIMEZONE } from "@/lib/format";

/**
 * Sends tomorrow's booking / class reminders through Brevo.
 *
 * Two entry points:
 *   runDailyReminders()            — Vercel cron, every day at 09:00 MYT
 *   sendBookingReminderIfSoon(id)  — called right after a customer books,
 *                                    but only when the slot starts within 24h
 *                                    (so a booking made after the cron run is
 *                                    not left without a reminder).
 *
 * Both paths write to public.email_reminders so a reminder for the same
 * recipient and the same booking/session is sent at most once.
 */

const SENDER_NAME = "Unity Sportsplex";
const SENDER_EMAIL = process.env.REMINDER_SENDER_EMAIL ?? "unitysportsplex@gmail.com";

/** Brevo's free plan allows 300 emails/day; leave headroom for auth mail. */
const MAX_EMAILS_PER_RUN = 80;

type Admin = SupabaseClient;
type ReminderKind = "booking" | "class_session";

type ProfileLite = { id: string; email: string | null; full_name: string | null };
type FacilityLite = { id: string; name: string };
type BookingLite = {
  id: string;
  customer_id: string;
  facility_id: string;
  start_time: string;
  booking_reference: string;
};
type SessionLite = { id: string; class_id: string; start_time: string };
type ClassLite = { id: string; title: string };
type EnrollmentLite = { class_id: string; customer_id: string };

export type ReminderSummary = {
  ok: boolean;
  bookings: { sent: number; skipped: number; failed: number };
  classes: { sent: number; skipped: number; failed: number };
  errors: string[];
  reason?: string;
};

/* --------------------------------- Setup ---------------------------------- */

function getAdmin(): Admin | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;

  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** UTC bounds of "tomorrow" in the centre's timezone, as ISO strings. */
function tomorrowWindow() {
  const now = new TZDate(Date.now(), DISPLAY_TIMEZONE);
  const start = new TZDate(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    DISPLAY_TIMEZONE,
  );
  const end = new TZDate(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 2,
    0,
    0,
    0,
    DISPLAY_TIMEZONE,
  );
  return {
    startISO: new Date(start.getTime()).toISOString(),
    endISO: new Date(end.getTime()).toISOString(),
  };
}

function formatWhen(iso: string, pattern = "EEEE d MMMM yyyy, h:mm a") {
  return format(new TZDate(new Date(iso), DISPLAY_TIMEZONE), pattern);
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* --------------------------------- Email ---------------------------------- */

async function sendEmail(to: string, subject: string, html: string) {
  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey) throw new Error("BREVO_API_KEY is not set");

  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": apiKey,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      sender: { name: SENDER_NAME, email: SENDER_EMAIL },
      to: [{ email: to }],
      subject,
      htmlContent: html,
    }),
  });

  if (!res.ok) {
    const detail = (await res.text()).slice(0, 200);
    throw new Error(`Brevo ${res.status}: ${detail}`);
  }
}

function layout(title: string, greeting: string, lines: string[]) {
  const body = lines
    .map(
      (line) =>
        `<p style="margin:8px 0;color:#4a4740;font-size:14px;line-height:1.6">${line}</p>`,
    )
    .join("");

  return `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#f6f5f0;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" style="max-width:520px;background:#ffffff;border-radius:16px">
            <tr>
              <td style="padding:28px">
                <p style="margin:0 0 4px;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#8a8578">Unity Sportsplex</p>
                <h1 style="margin:0 0 16px;font-size:20px;color:#16150f">${escapeHtml(title)}</h1>
                <p style="margin:8px 0;color:#4a4740;font-size:14px;line-height:1.6">${greeting}</p>
                ${body}
                <p style="margin:20px 0 0;color:#8a8578;font-size:12px;line-height:1.5">
                  This is an automated reminder. Please do not reply to this email.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function firstName(profile: ProfileLite) {
  const name = profile.full_name?.trim() || profile.email?.split("@")[0] || "there";
  return escapeHtml(name.split(/\s+/)[0] ?? name);
}

function bookingEmail(
  profile: ProfileLite,
  facilityName: string,
  booking: Pick<BookingLite, "start_time" | "booking_reference">,
) {
  const subject = `Reminder: your booking tomorrow at ${formatWhen(booking.start_time, "h:mm a")}`;
  const html = layout(
    `Your booking at ${escapeHtml(facilityName)} is tomorrow`,
    `Hi ${firstName(profile)},`,
    [
      `This is a reminder for your booking at <strong>${escapeHtml(facilityName)}</strong>.`,
      `<strong>When:</strong> ${formatWhen(booking.start_time)}`,
      `<strong>Booking reference:</strong> ${escapeHtml(booking.booking_reference)}`,
      `If you can no longer make it, please cancel it from <em>My bookings</em> so the slot is released for someone else.`,
    ],
  );
  return { subject, html };
}

function classEmail(profile: ProfileLite, title: string, startISO: string) {
  const subject = `Reminder: ${title} tomorrow at ${formatWhen(startISO, "h:mm a")}`;
  const html = layout(
    `${escapeHtml(title)} is tomorrow`,
    `Hi ${firstName(profile)},`,
    [
      `This is a reminder for your class <strong>${escapeHtml(title)}</strong>.`,
      `<strong>When:</strong> ${formatWhen(startISO)}`,
      `Please arrive about 10 minutes early so the session can start on time.`,
    ],
  );
  return { subject, html };
}

/* ------------------------------- Dedupe log ------------------------------- */

async function sentKeys(admin: Admin, kind: ReminderKind, targetIds: string[]) {
  if (targetIds.length === 0) return new Set<string>();

  const { data } = await admin
    .schema("public")
    .from("email_reminders")
    .select("target_id, customer_id")
    .eq("kind", kind)
    .in("target_id", targetIds);

  const rows = (data ?? []) as { target_id: string; customer_id: string }[];
  return new Set(rows.map((row) => `${row.target_id}:${row.customer_id}`));
}

async function markSent(
  admin: Admin,
  kind: ReminderKind,
  targetId: string,
  customerId: string,
) {
  // A concurrent send may have inserted the same pair; ignore the conflict.
  await admin
    .schema("public")
    .from("email_reminders")
    .insert({ kind, target_id: targetId, customer_id: customerId })
    .then(
      () => undefined,
      () => undefined,
    );
}

/* --------------------------------- Lookups -------------------------------- */

async function profilesById(admin: Admin, ids: string[]) {
  if (ids.length === 0) return new Map<string, ProfileLite>();

  const { data } = await admin
    .schema("public")
    .from("user_profiles")
    .select("id, email, full_name")
    .in("id", ids);

  const rows = (data ?? []) as ProfileLite[];
  return new Map(rows.map((row) => [row.id, row]));
}

async function facilitiesById(admin: Admin, ids: string[]) {
  if (ids.length === 0) return new Map<string, string>();

  const { data } = await admin
    .schema("public")
    .from("facilities")
    .select("id, name")
    .in("id", ids);

  const rows = (data ?? []) as FacilityLite[];
  return new Map(rows.map((row) => [row.id, row.name]));
}

/* --------------------------------- Runner --------------------------------- */

function emptySummary(): ReminderSummary {
  return {
    ok: true,
    bookings: { sent: 0, skipped: 0, failed: 0 },
    classes: { sent: 0, skipped: 0, failed: 0 },
    errors: [],
  };
}

export async function runDailyReminders(): Promise<ReminderSummary> {
  const summary = emptySummary();
  const admin = getAdmin();

  if (!admin) {
    return {
      ...summary,
      ok: false,
      reason:
        "SUPABASE_SECRET_KEY (service role key) is not set, so reminders cannot be sent.",
    };
  }

  const { startISO, endISO } = tomorrowWindow();
  let budget = MAX_EMAILS_PER_RUN;

  /* ------------------------------ Bookings ------------------------------- */

  const { data: bookings, error: bookingError } = await admin
    .schema("public")
    .from("facility_bookings")
    .select("id, customer_id, facility_id, start_time, booking_reference")
    .eq("status", "confirmed")
    // Trainer/session bookings are covered by the class reminder instead.
    .is("session_id", null)
    .gte("start_time", startISO)
    .lt("start_time", endISO)
    .order("start_time", { ascending: true });

  if (bookingError) summary.errors.push(`bookings: ${bookingError.message}`);

  const bookingRows = (bookings ?? []) as BookingLite[];
  const facilities = await facilitiesById(
    admin,
    [...new Set(bookingRows.map((row) => row.facility_id))],
  );
  const bookingProfiles = await profilesById(
    admin,
    [...new Set(bookingRows.map((row) => row.customer_id))],
  );
  const bookingSent = await sentKeys(
    admin,
    "booking",
    bookingRows.map((row) => row.id),
  );

  for (const booking of bookingRows) {
    const key = `${booking.id}:${booking.customer_id}`;
    const profile = bookingProfiles.get(booking.customer_id);

    if (bookingSent.has(key) || !profile?.email) {
      summary.bookings.skipped += 1;
      continue;
    }
    if (budget <= 0) {
      summary.bookings.skipped += 1;
      continue;
    }

    try {
      const facilityName = facilities.get(booking.facility_id) ?? "your facility";
      const { subject, html } = bookingEmail(profile, facilityName, booking);
      await sendEmail(profile.email, subject, html);
      await markSent(admin, "booking", booking.id, booking.customer_id);
      summary.bookings.sent += 1;
      budget -= 1;
    } catch (error) {
      summary.bookings.failed += 1;
      summary.errors.push(
        `booking ${booking.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /* ---------------------------- Class sessions --------------------------- */

  const { data: sessions, error: sessionError } = await admin
    .schema("public")
    .from("class_sessions")
    .select("id, class_id, start_time")
    .eq("session_status", "scheduled")
    .gte("start_time", startISO)
    .lt("start_time", endISO)
    .order("start_time", { ascending: true });

  if (sessionError) summary.errors.push(`sessions: ${sessionError.message}`);

  const sessionRows = (sessions ?? []) as SessionLite[];

  if (sessionRows.length > 0) {
    const classIds = [...new Set(sessionRows.map((row) => row.class_id))];

    const [{ data: classes }, { data: enrollments }] = await Promise.all([
      admin.schema("public").from("sports_classes").select("id, title").in("id", classIds),
      admin
        .schema("public")
        .from("class_enrollments")
        .select("class_id, customer_id")
        .in("class_id", classIds)
        .eq("status", "active"),
    ]);

    const classRows = (classes ?? []) as ClassLite[];
    const enrollmentRows = (enrollments ?? []) as EnrollmentLite[];

    const classTitles = new Map(classRows.map((row) => [row.id, row.title] as const));
    const enrolledByClass = new Map<string, string[]>();

    for (const enrollment of enrollmentRows) {
      const list = enrolledByClass.get(enrollment.class_id) ?? [];
      list.push(enrollment.customer_id);
      enrolledByClass.set(enrollment.class_id, list);
    }

    const classProfiles = await profilesById(
      admin,
      [...new Set(enrollmentRows.map((row) => row.customer_id))],
    );
    const classSent = await sentKeys(
      admin,
      "class_session",
      sessionRows.map((row) => row.id),
    );

    for (const session of sessionRows) {
      const title = classTitles.get(session.class_id) ?? "your class";
      const customers = enrolledByClass.get(session.class_id) ?? [];

      for (const customerId of customers) {
        const key = `${session.id}:${customerId}`;
        const profile = classProfiles.get(customerId);

        if (classSent.has(key) || !profile?.email) {
          summary.classes.skipped += 1;
          continue;
        }
        if (budget <= 0) {
          summary.classes.skipped += 1;
          continue;
        }

        try {
          const { subject, html } = classEmail(profile, title, session.start_time);
          await sendEmail(profile.email, subject, html);
          await markSent(admin, "class_session", session.id, customerId);
          summary.classes.sent += 1;
          budget -= 1;
        } catch (error) {
          summary.classes.failed += 1;
          summary.errors.push(
            `session ${session.id}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }
  }

  summary.ok = summary.errors.length === 0;
  return summary;
}

/**
 * Sends an immediate reminder for a booking that starts within 24 hours.
 *
 * Called right after a booking is paid, so customers who book after the 09:00
 * cron run still receive a reminder. Failures are swallowed: a reminder must
 * never break a confirmed booking.
 */
export async function sendBookingReminderIfSoon(bookingId: string): Promise<void> {
  const admin = getAdmin();
  if (!admin) return;

  const { data } = await admin
    .schema("public")
    .from("facility_bookings")
    .select(
      "id, customer_id, facility_id, start_time, booking_reference, status, session_id",
    )
    .eq("id", bookingId)
    .maybeSingle();

  const booking = data as
    | (BookingLite & { status: string; session_id: string | null })
    | null;

  if (!booking || booking.status !== "confirmed" || booking.session_id) return;

  const startMs = new Date(booking.start_time).getTime();
  const lead = startMs - Date.now();
  // Already started, or far enough away that the daily cron will cover it.
  if (lead <= 0 || lead > 24 * 60 * 60 * 1000) return;

  const { data: existing } = await admin
    .schema("public")
    .from("email_reminders")
    .select("id")
    .eq("kind", "booking")
    .eq("target_id", booking.id)
    .eq("customer_id", booking.customer_id)
    .maybeSingle();
  if (existing) return;

  const profiles = await profilesById(admin, [booking.customer_id]);
  const profile = profiles.get(booking.customer_id);
  if (!profile?.email) return;

  const facilities = await facilitiesById(admin, [booking.facility_id]);
  const facilityName = facilities.get(booking.facility_id) ?? "your facility";

  const { subject, html } = bookingEmail(profile, facilityName, booking);
  await sendEmail(profile.email, subject, html);
  await markSent(admin, "booking", booking.id, booking.customer_id);
}
