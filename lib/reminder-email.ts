import { format } from "date-fns";
import { TZDate } from "@date-fns/tz";

import { DISPLAY_TIMEZONE } from "@/lib/format";

/**
 * Pure helpers for the reminder emails: wording, dates and the rules for who
 * gets a reminder when. Kept free of network and database code so they can be
 * tested on their own.
 */

export type ProfileLite = { id: string; email: string | null; full_name: string | null };
export type Place = { name: string; location: string | null };
export type EmailContent = { subject: string; html: string; text: string };

/* --------------------------------- Helpers -------------------------------- */

/** Public address of the site, used for the timetable link in every email. */
export function siteUrl(): string {
  const configured =
    process.env.SITE_URL ??
    process.env.NEXT_PUBLIC_SITE_URL ??
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : undefined) ??
    "http://localhost:3000";
  return configured.replace(/\/+$/, "");
}

export const timetableUrl = () => `${siteUrl()}/customer/timetable`;

export function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const local = (iso: string) => new TZDate(new Date(iso), DISPLAY_TIMEZONE);

export function formatWhen(iso: string, pattern = "EEEE d MMMM yyyy, h:mm a") {
  return format(local(iso), pattern);
}

/** "Friday 12 December 2026, 8:30 AM – 10:00 AM" */
export function formatRange(startISO: string, endISO?: string | null) {
  const start = local(startISO);
  if (!endISO) return format(start, "EEEE d MMMM yyyy, h:mm a");
  const end = local(endISO);
  const sameDay = format(start, "yyyy-MM-dd") === format(end, "yyyy-MM-dd");
  return sameDay
    ? `${format(start, "EEEE d MMMM yyyy, h:mm a")} – ${format(end, "h:mm a")}`
    : `${format(start, "EEEE d MMMM yyyy, h:mm a")} – ${format(end, "EEEE d MMMM, h:mm a")}`;
}

/** "today", "tomorrow" or a short date, in the centre's timezone. */
export function dayWord(startISO: string, nowMs = Date.now()) {
  const start = format(local(startISO), "yyyy-MM-dd");
  const today = new TZDate(nowMs, DISPLAY_TIMEZONE);
  const key = (offset: number) =>
    format(
      new TZDate(today.getFullYear(), today.getMonth(), today.getDate() + offset, 12, DISPLAY_TIMEZONE),
      "yyyy-MM-dd",
    );
  if (start === key(0)) return "today";
  if (start === key(1)) return "tomorrow";
  return `on ${format(local(startISO), "EEEE d MMMM")}`;
}

export const placeText = (place: Place | undefined | null) =>
  place ? (place.location ? `${place.name} · ${place.location}` : place.name) : null;

/* ------------------------------ Reminder rules ----------------------------- */

/** UTC bounds of "tomorrow" in the centre's timezone, as ISO strings. */
export function tomorrowWindow(nowMs = Date.now()) {
  const now = new TZDate(nowMs, DISPLAY_TIMEZONE);
  const day = (offset: number) =>
    new TZDate(now.getFullYear(), now.getMonth(), now.getDate() + offset, 0, 0, 0, DISPLAY_TIMEZONE);
  return {
    startISO: new Date(day(1).getTime()).toISOString(),
    endISO: new Date(day(2).getTime()).toISOString(),
  };
}

/**
 * True when a slot is still ahead and starts today or tomorrow. Those are the
 * bookings that the daily 09:00 run can no longer (or does not yet) cover, so
 * they get their email right away. The send log prevents any duplicate.
 */
export function startsByEndOfTomorrow(startISO: string, nowMs = Date.now()) {
  const startMs = new Date(startISO).getTime();
  return startMs > nowMs && startMs < new Date(tomorrowWindow(nowMs).endISO).getTime();
}

/* ---------------------------------- Layout -------------------------------- */

export function htmlToText(html: string) {
  return html
    .replace(/<\/(p|h1|tr)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function layout(title: string, greeting: string, lines: string[], cta: { label: string; url: string }) {
  const body = lines
    .map(
      (line) =>
        `<p style="margin:8px 0;color:#4a4740;font-size:14px;line-height:1.6">${line}</p>`,
    )
    .join("");
  const url = escapeHtml(cta.url);

  const html = `<!doctype html>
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
                <table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0 8px">
                  <tr>
                    <td style="border-radius:999px;background:#16150f">
                      <a href="${url}" style="display:inline-block;padding:12px 24px;color:#ffffff;font-size:14px;font-weight:600;text-decoration:none">${escapeHtml(cta.label)}</a>
                    </td>
                  </tr>
                </table>
                <p style="margin:8px 0;color:#8a8578;font-size:12px;line-height:1.5">Button not working? Copy this link into your browser:<br>${url}</p>
                <p style="margin:16px 0 0;color:#8a8578;font-size:12px;line-height:1.5">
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

  const text = `${htmlToText(`<h1>${escapeHtml(title)}</h1><p>${greeting}</p>${body}`)}\n\n${cta.label}: ${cta.url}\n\nThis is an automated reminder. Please do not reply to this email.`;
  return { html, text };
}

function firstName(profile: ProfileLite) {
  const name = profile.full_name?.trim() || profile.email?.split("@")[0] || "there";
  return escapeHtml(name.split(/\s+/)[0] ?? name);
}

/* --------------------------------- Messages -------------------------------- */

export function bookingEmail(
  profile: ProfileLite,
  place: Place | undefined,
  booking: { start_time: string; end_time?: string | null; booking_reference: string },
  nowMs = Date.now(),
): EmailContent {
  const facility = place?.name ?? "your facility";
  const when = dayWord(booking.start_time, nowMs);
  const where = placeText(place);
  const lines = [
    `This is a reminder for your booking at <strong>${escapeHtml(facility)}</strong>.`,
    `<strong>When:</strong> ${formatRange(booking.start_time, booking.end_time)}`,
    ...(where ? [`<strong>Where:</strong> ${escapeHtml(where)}`] : []),
    `<strong>Booking reference:</strong> ${escapeHtml(booking.booking_reference)}`,
    `Need to change plans? Open <em>My bookings</em> to reschedule or cancel, so the slot is released for someone else.`,
  ];
  const { html, text } = layout(
    `Your booking at ${facility} is ${when}`,
    `Hi ${firstName(profile)},`,
    lines,
    { label: "View my timetable", url: timetableUrl() },
  );
  return {
    subject: `Reminder: your booking ${when} at ${formatWhen(booking.start_time, "h:mm a")}`,
    html,
    text,
  };
}

export function classEmail(
  profile: ProfileLite,
  title: string,
  session: { start_time: string; end_time?: string | null },
  place: Place | undefined,
  nowMs = Date.now(),
): EmailContent {
  const when = dayWord(session.start_time, nowMs);
  const where = placeText(place);
  const lines = [
    `This is a reminder for your class <strong>${escapeHtml(title)}</strong>.`,
    `<strong>When:</strong> ${formatRange(session.start_time, session.end_time)}`,
    ...(where ? [`<strong>Where:</strong> ${escapeHtml(where)}`] : []),
    `Please arrive about 10 minutes early so the session can start on time.`,
  ];
  const { html, text } = layout(`${title} is ${when}`, `Hi ${firstName(profile)},`, lines, {
    label: "View my timetable",
    url: timetableUrl(),
  });
  return {
    subject: `Reminder: ${title} ${when} at ${formatWhen(session.start_time, "h:mm a")}`,
    html,
    text,
  };
}
