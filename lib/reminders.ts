import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import {
  bookingEmail,
  classEmail,
  startsByEndOfTomorrow,
  tomorrowWindow,
  type Place,
  type ProfileLite,
} from "@/lib/reminder-email";

/**
 * Sends booking / class reminders through Brevo.
 *
 * Entry points:
 *   runDailyReminders()            - Vercel cron, every day at 09:00 MYT: emails
 *                                    for everything that starts tomorrow.
 *   sendBookingReminderIfSoon(id)  - called right after a customer books: emails
 *                                    at once when the slot starts today or
 *                                    tomorrow, because the 09:00 run for that day
 *                                    has already passed (or will not cover it).
 *   refreshBookingReminder(id)     - called after a booking is rescheduled: the
 *                                    old reminder no longer applies, so it is
 *                                    cleared and the new time is checked again.
 *
 * Every send is written to public.email_reminders, so one recipient receives at
 * most one reminder per booking / session (until the booking moves).
 * Bookings made by an administrator for a walk-in customer are never emailed.
 */

const SENDER_NAME = "Unity Sportsplex";
const SENDER_EMAIL = process.env.REMINDER_SENDER_EMAIL ?? "unitysportsplex@gmail.com";

/** Brevo's free plan allows 300 emails/day; leave headroom for auth mail. */
const MAX_EMAILS_PER_RUN = 80;

type Admin = SupabaseClient;
type ReminderKind = "booking" | "class_session";

type BookingLite = {
  id: string;
  customer_id: string;
  facility_id: string;
  start_time: string;
  end_time: string;
  booking_reference: string;
};
type SessionLite = { id: string; class_id: string; start_time: string; end_time: string };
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
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;

  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/* --------------------------------- Email ---------------------------------- */

async function sendEmail(to: string, content: { subject: string; html: string; text: string }) {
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
      subject: content.subject,
      htmlContent: content.html,
      // A plain-text version helps the message avoid spam filters.
      textContent: content.text,
    }),
  });

  if (!res.ok) {
    const detail = (await res.text()).slice(0, 200);
    throw new Error(`Brevo ${res.status}: ${detail}`);
  }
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

async function markSent(admin: Admin, kind: ReminderKind, targetId: string, customerId: string) {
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
  if (ids.length === 0) return new Map<string, Place>();

  const { data } = await admin
    .schema("public")
    .from("facilities")
    .select("id, name, location")
    .in("id", ids);

  const rows = (data ?? []) as { id: string; name: string; location: string | null }[];
  return new Map(rows.map((row) => [row.id, { name: row.name, location: row.location }]));
}

/** Where each class session takes place (the facility booked for the session). */
async function placesBySession(admin: Admin, sessionIds: string[]) {
  const result = new Map<string, Place>();
  if (sessionIds.length === 0) return result;

  const { data } = await admin
    .schema("public")
    .from("facility_bookings")
    .select("session_id, facility_id")
    .in("session_id", sessionIds)
    .eq("status", "confirmed");

  const rows = (data ?? []) as { session_id: string; facility_id: string }[];
  const facilities = await facilitiesById(admin, [...new Set(rows.map((r) => r.facility_id))]);
  rows.forEach((row) => {
    const place = facilities.get(row.facility_id);
    if (place) result.set(row.session_id, place);
  });
  return result;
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
      reason: "SUPABASE_SECRET_KEY (service role key) is not set, so reminders cannot be sent.",
    };
  }

  const { startISO, endISO } = tomorrowWindow();
  let budget = MAX_EMAILS_PER_RUN;

  /* ------------------------------ Bookings ------------------------------- */

  const { data: bookings, error: bookingError } = await admin
    .schema("public")
    .from("facility_bookings")
    .select("id, customer_id, facility_id, start_time, end_time, booking_reference")
    .eq("status", "confirmed")
    // Trainer/session bookings are covered by the class reminder instead.
    .is("session_id", null)
    // Walk-in bookings belong to the administrator's account, not a customer.
    .is("walk_in_name", null)
    .gte("start_time", startISO)
    .lt("start_time", endISO)
    .order("start_time", { ascending: true });

  if (bookingError) summary.errors.push(`bookings: ${bookingError.message}`);

  const bookingRows = (bookings ?? []) as BookingLite[];
  const facilities = await facilitiesById(admin, [
    ...new Set(bookingRows.map((row) => row.facility_id)),
  ]);
  const bookingProfiles = await profilesById(admin, [
    ...new Set(bookingRows.map((row) => row.customer_id)),
  ]);
  const bookingSent = await sentKeys(
    admin,
    "booking",
    bookingRows.map((row) => row.id),
  );

  for (const booking of bookingRows) {
    const key = `${booking.id}:${booking.customer_id}`;
    const profile = bookingProfiles.get(booking.customer_id);

    if (bookingSent.has(key) || !profile?.email || budget <= 0) {
      summary.bookings.skipped += 1;
      continue;
    }

    try {
      await sendEmail(profile.email, bookingEmail(profile, facilities.get(booking.facility_id), booking));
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
    .select("id, class_id, start_time, end_time")
    .eq("session_status", "scheduled")
    .gte("start_time", startISO)
    .lt("start_time", endISO)
    .order("start_time", { ascending: true });

  if (sessionError) summary.errors.push(`sessions: ${sessionError.message}`);

  const sessionRows = (sessions ?? []) as SessionLite[];

  if (sessionRows.length > 0) {
    const classIds = [...new Set(sessionRows.map((row) => row.class_id))];

    const [{ data: classes }, { data: enrollments }, places] = await Promise.all([
      admin.schema("public").from("sports_classes").select("id, title").in("id", classIds),
      admin
        .schema("public")
        .from("class_enrollments")
        .select("class_id, customer_id")
        .in("class_id", classIds)
        .eq("status", "active"),
      placesBySession(
        admin,
        sessionRows.map((row) => row.id),
      ),
    ]);

    const classTitles = new Map(((classes ?? []) as ClassLite[]).map((row) => [row.id, row.title] as const));
    const enrollmentRows = (enrollments ?? []) as EnrollmentLite[];
    const enrolledByClass = new Map<string, string[]>();

    for (const enrollment of enrollmentRows) {
      const list = enrolledByClass.get(enrollment.class_id) ?? [];
      list.push(enrollment.customer_id);
      enrolledByClass.set(enrollment.class_id, list);
    }

    const classProfiles = await profilesById(admin, [
      ...new Set(enrollmentRows.map((row) => row.customer_id)),
    ]);
    const classSent = await sentKeys(
      admin,
      "class_session",
      sessionRows.map((row) => row.id),
    );

    for (const session of sessionRows) {
      const title = classTitles.get(session.class_id) ?? "your class";

      for (const customerId of enrolledByClass.get(session.class_id) ?? []) {
        const key = `${session.id}:${customerId}`;
        const profile = classProfiles.get(customerId);

        if (classSent.has(key) || !profile?.email || budget <= 0) {
          summary.classes.skipped += 1;
          continue;
        }

        try {
          await sendEmail(profile.email, classEmail(profile, title, session, places.get(session.id)));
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
 * Sends an immediate reminder for a booking that starts today or tomorrow.
 *
 * Called right after a booking is paid. Without this, a customer who books
 * after the 09:00 run for a slot later today or tomorrow would never be
 * emailed: today's run is over and tomorrow's run looks at the day after.
 * Walk-in bookings are skipped. Throws on failure, so callers must catch.
 */
export async function sendBookingReminderIfSoon(bookingId: string): Promise<void> {
  const admin = getAdmin();
  if (!admin) return;

  const { data } = await admin
    .schema("public")
    .from("facility_bookings")
    .select(
      "id, customer_id, facility_id, start_time, end_time, booking_reference, status, session_id, walk_in_name",
    )
    .eq("id", bookingId)
    .maybeSingle();

  const booking = data as
    | (BookingLite & { status: string; session_id: string | null; walk_in_name: string | null })
    | null;

  if (!booking || booking.status !== "confirmed" || booking.session_id || booking.walk_in_name) return;
  // Already started, or far enough ahead that a later daily run will cover it.
  if (!startsByEndOfTomorrow(booking.start_time)) return;

  const { data: existing } = await admin
    .schema("public")
    .from("email_reminders")
    .select("id")
    .eq("kind", "booking")
    .eq("target_id", booking.id)
    .eq("customer_id", booking.customer_id)
    .maybeSingle();
  if (existing) return;

  const profile = (await profilesById(admin, [booking.customer_id])).get(booking.customer_id);
  if (!profile?.email) return;

  const place = (await facilitiesById(admin, [booking.facility_id])).get(booking.facility_id);

  await sendEmail(profile.email, bookingEmail(profile, place, booking));
  await markSent(admin, "booking", booking.id, booking.customer_id);
}

/**
 * Call after a booking has been moved to a new date or time. The reminder that
 * was already sent was for the old time, so it is cleared and the booking is
 * checked again: it is emailed now if it starts today or tomorrow, otherwise
 * the daily run picks it up on the right day. Throws on failure.
 */
export async function refreshBookingReminder(bookingId: string): Promise<void> {
  const admin = getAdmin();
  if (!admin) return;

  await admin
    .schema("public")
    .from("email_reminders")
    .delete()
    .eq("kind", "booking")
    .eq("target_id", bookingId);

  await sendBookingReminderIfSoon(bookingId);
}
