"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { z } from "zod";

import { failure, success, type ActionResult } from "@/lib/action-result";
import {
  classSchema,
  createClassWithSessionsSchema,
  replySchema,
  sessionBatchSchema,
  trainerProfileSchema,
  zodFieldErrors,
} from "@/lib/validators";
import { SCHEDULE_BATCH_SIZE } from "@/lib/constants";
import { combineLocalDateTime, perSessionPrice } from "@/lib/format";
import { shortCalendarDate } from "@/lib/schedule";
import {
  MAX_TRAINER_CERTIFICATES,
  normalizeTrainerCertificates,
  requireTrainerRecord,
} from "@/lib/trainer";
import { deleteAuthUserCompletely } from "@/lib/supabase-admin";

/**
 * Trainer Server Actions.
 *
 * Every action re-authenticates through requireTrainerRecord(): the trainer id
 * comes from the signed-in profile, never from the client, so a trainer can
 * only ever manage their own classes and sessions.
 */

function revalidateTrainerViews() {
  revalidatePath("/trainer");
  revalidatePath("/trainer/my-classes");
  revalidatePath("/trainer/class-sessions");
}

/** Human-friendly database error text. */
function friendlyDb(error: { message: string; code?: string }, entity: string) {
  const msg = error?.message ?? "";
  if (error?.code === "23P01" || msg.includes("exclusion") || msg.includes("conflicting")) {
    return "That facility is already booked for that time.";
  }
  if (msg.includes("duplicate key value")) {
    return `${entity} already exists.`;
  }
  if (msg.includes("violates foreign key constraint")) {
    return `${entity} references a missing record.`;
  }
  if (msg.includes("violates check constraint")) {
    return `The database rejected the data: ${msg}`;
  }
  return `${entity} could not be saved: ${msg}`;
}

async function notifyCustomer(
  supabase: Awaited<ReturnType<typeof requireTrainerRecord>>["supabase"],
  payload: { userId: string; title: string; message: string; type: "general" | "announcement" },
) {
  await supabase.schema("public").from("notifications").insert({
    user_id: payload.userId,
    title: payload.title,
    message: payload.message,
    notification_type: payload.type,
  });
}

/** Cents-safe rounding for money amounts. */
function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

/* ------------------------------ My classes ------------------------------- */

/**
 * One-step creation: class + its first batch of sessions (each with a facility
 * booking). The facility is validated before anything is inserted, and if any
 * session cannot be booked the whole class is rolled back, so a class never
 * exists without its sessions and bookings.
 */
export async function createClassWithSessionsAction(
  input: z.input<typeof createClassWithSessionsSchema>,
): Promise<ActionResult> {
  const ctx = await requireTrainerRecord();
  const parsed = createClassWithSessionsSchema.safeParse(input);
  if (!parsed.success) {
    return failure("Check the form fields.", zodFieldErrors(parsed.error));
  }
  const values = parsed.data;
  const { supabase } = ctx;

  // Validate the venue first, so nothing is created for an unusable facility.
  const { data: facility } = await supabase
    .schema("public")
    .from("facilities")
    .select("id, name, status, capacity")
    .eq("id", values.facilityId)
    .maybeSingle();
  if (!facility || facility.status !== "available") {
    return failure("That facility is not available for booking right now.", {
      facilityId: "That facility is not available for booking right now.",
    });
  }
  if ((facility.capacity ?? 0) > 0 && values.capacity > facility.capacity) {
    return failure(`Class capacity is above the facility limit of ${facility.capacity}.`, {
      capacity: `Must be ${facility.capacity} or less for this facility.`,
      facilityId: `This facility seats ${facility.capacity}.`,
    });
  }

  const { data: createdClass, error } = await supabase
    .schema("public")
    .from("sports_classes")
    .insert({
      trainer_id: ctx.trainer.id,
      facility_id: null,
      title: values.title,
      sport_type: values.sportType,
      description: values.description || null,
      faq_notes: values.faqNotes || null,
      difficulty_level: values.difficulty,
      capacity: values.capacity,
      // `fee` is the MONTHLY class fee in RM (set by the trainer).
      fee: values.fee,
      sessions_per_month: SCHEDULE_BATCH_SIZE,
      status: "active",
    })
    .select("id")
    .maybeSingle();

  if (error || !createdClass) {
    return failure(error ? friendlyDb(error, "Class") : "Class could not be created.");
  }

  const { created, skipped } = await createSessionsForClass(
    ctx,
    createdClass.id,
    values.facilityId,
    values.occurrences,
  );

  if (skipped.length) {
    // Roll back the bookings, sessions and class so nothing half-exists.
    await supabase.schema("public").from("facility_bookings").delete().eq("class_id", createdClass.id);
    await supabase.schema("public").from("class_sessions").delete().eq("class_id", createdClass.id);
    await supabase.schema("public").from("sports_classes").delete().eq("id", createdClass.id);
    const detail = `${skipped.slice(0, 2).join("; ")}${skipped.length > 2 ? ` +${skipped.length - 2} more` : ""}`;
    return failure(`Class was not created: not all sessions could be booked. ${detail}.`);
  }

  revalidateTrainerViews();
  revalidatePath(`/trainer/my-classes/${createdClass.id}`);
  return success(`Class created · ${created.length} sessions booked at ${facility.name}`);
}

export async function updateClassAction(
  classId: string,
  input: z.input<typeof classSchema>,
): Promise<ActionResult> {
  const ctx = await requireTrainerRecord();
  const parsed = classSchema.safeParse(input);
  if (!parsed.success) {
    return failure("Check the form fields.", zodFieldErrors(parsed.error));
  }
  const values = parsed.data;

  const owned = await ctx.supabase
    .schema("public")
    .from("sports_classes")
    .select("id, status, sport_type, difficulty_level, capacity, fee, sessions_per_month")
    .eq("id", classId)
    .eq("trainer_id", ctx.trainer.id)
    .maybeSingle();
  if (!owned.data) return failure("Class not found in your classes.");
  const current = owned.data;

  if (current.status === "cancelled") {
    return failure("Cancelled classes cannot be edited. Create a new class instead.");
  }

  // Sport, difficulty and fee are fixed at creation. Capacity stays editable
  // within the enrolled count and booked-venue limits below; title,
  // description and FAQ notes stay freely editable.
  const [{ count: enrolledCount }, { data: scheduledSessions }] = await Promise.all([
    ctx.supabase
      .schema("public")
      .from("class_enrollments")
      .select("id", { count: "exact", head: true })
      .eq("class_id", classId)
      .eq("status", "active"),
    ctx.supabase
      .schema("public")
      .from("class_sessions")
      .select("id")
      .eq("class_id", classId)
      .eq("session_status", "scheduled")
      .gte("start_time", new Date().toISOString()),
  ]);
  const enrolled = enrolledCount ?? 0;
  const scheduled = scheduledSessions ?? [];

  let minBookedCapacity: number | null = null;
  if (scheduled.length) {
    const { data: bookings } = await ctx.supabase
      .schema("public")
      .from("facility_bookings")
      .select("facility_id")
      .in(
        "session_id",
        scheduled.map((s) => s.id),
      );
    const facilityIds = [...new Set((bookings ?? []).map((b) => b.facility_id))];
    if (facilityIds.length) {
      const { data: venues } = await ctx.supabase
        .schema("public")
        .from("facilities")
        .select("capacity")
        .in("id", facilityIds);
      const caps = (venues ?? []).map((v) => v.capacity).filter((c): c is number => !!c && c > 0);
      if (caps.length) minBookedCapacity = Math.min(...caps);
    }
  }

  // Sport, difficulty and fee are fixed at creation and can never change.
  // Title, capacity, description and FAQ notes remain editable (capacity
  // still has to respect enrolled students and booked venues below).
  const errors: Record<string, string> = {};
  if (values.sportType !== current.sport_type) {
    errors.sportType = "Sport cannot be changed.";
  }
  if (values.difficulty !== current.difficulty_level) {
    errors.difficulty = "Difficulty cannot be changed.";
  }
  if (values.fee !== current.fee) {
    errors.fee = "Fee cannot be changed.";
  }
  if (values.capacity < enrolled) {
    errors.capacity = `Capacity cannot be below the ${enrolled} enrolled student${enrolled === 1 ? "" : "s"}.`;
  } else if (minBookedCapacity !== null && values.capacity > minBookedCapacity) {
    errors.capacity = `Capacity cannot exceed the booked venue limit of ${minBookedCapacity} seats.`;
  }
  if (Object.keys(errors).length) {
    return failure("Some class details are locked.", errors);
  }

  const { error } = await ctx.supabase
    .schema("public")
    .from("sports_classes")
    .update({
      title: values.title,
      sport_type: values.sportType,
      description: values.description || null,
      faq_notes: values.faqNotes || null,
      difficulty_level: values.difficulty,
      capacity: values.capacity,
      fee: values.fee,
      sessions_per_month: SCHEDULE_BATCH_SIZE,
    })
    .eq("id", classId);

  if (error) return failure(friendlyDb(error, "Class"));
  revalidateTrainerViews();
  revalidatePath(`/trainer/my-classes/${classId}`);
  return success("Class updated");
}

/**
 * Cancels a whole class (terminal — there is no reactivate): every scheduled
 * session and its facility booking is cancelled, each active student is
 * refunded their per-session share for every cancelled session, and their
 * enrollment is withdrawn. Payment history rows are kept.
 */
export async function cancelClassAction(classId: string): Promise<ActionResult> {
  const ctx = await requireTrainerRecord();
  const { supabase } = ctx;

  const { data: cls } = await supabase
    .schema("public")
    .from("sports_classes")
    .select("id, status, fee, sessions_per_month")
    .eq("id", classId)
    .eq("trainer_id", ctx.trainer.id)
    .maybeSingle();
  if (!cls) return failure("Class not found in your classes.");
  if (cls.status === "cancelled") return failure("This class is already cancelled.");

  // Claim the cancellation first (conditional update): only the winning
  // request may issue refunds, and new enrollments/sessions stop immediately.
  const nowIso = new Date().toISOString();
  const { data: claimed, error: claimError } = await supabase
    .schema("public")
    .from("sports_classes")
    .update({ status: "cancelled" })
    .eq("id", classId)
    .eq("trainer_id", ctx.trainer.id)
    .eq("status", "active")
    .select("id")
    .maybeSingle();
  if (claimError) return failure(friendlyDb(claimError, "Class"));
  if (!claimed) return failure("This class is already cancelled.");

  const [{ data: sessions }, { data: enrollments }] = await Promise.all([
    supabase
      .schema("public")
      .from("class_sessions")
      .select("id")
      .eq("class_id", classId)
      .eq("session_status", "scheduled")
      .gte("start_time", nowIso),
    supabase
      .schema("public")
      .from("class_enrollments")
      .select("id, customer_id")
      .eq("class_id", classId)
      .eq("status", "active"),
  ]);
  const scheduled = sessions ?? [];
  const activeEnrollments = enrollments ?? [];

  // Refund each active student their per-session share for every cancelled session.
  const sessionPrice = roundMoney(perSessionPrice(cls.fee, cls.sessions_per_month));
  let refunded = 0;
  if (scheduled.length && activeEnrollments.length && sessionPrice > 0) {
    for (let i = 0; i < scheduled.length; i += 1) {
      for (const enrollment of activeEnrollments) {
        const { error: refundError } = await supabase
          .schema("public")
          .from("payments")
          .insert({
            customer_id: enrollment.customer_id,
            enrollment_id: enrollment.id,
            amount: sessionPrice,
            payment_method: "Refund (class cancelled)",
            payment_status: "refunded",
          });
        if (refundError) return failure(friendlyDb(refundError, "Refund"));
        refunded += 1;
      }
    }
  }

  if (scheduled.length) {
    const { error: sessionError } = await supabase
      .schema("public")
      .from("class_sessions")
      .update({ session_status: "cancelled" })
      .eq("class_id", classId)
      .eq("session_status", "scheduled")
      .gte("start_time", nowIso);
    if (sessionError) return failure(friendlyDb(sessionError, "Sessions"));
  }

  const { error: bookingError } = await supabase
    .schema("public")
    .from("facility_bookings")
    .update({ status: "cancelled" })
    .eq("class_id", classId)
    .eq("status", "confirmed")
    .gte("start_time", nowIso);
  if (bookingError) return failure(friendlyDb(bookingError, "Facility bookings"));

  if (activeEnrollments.length) {
    const { error: enrollmentError } = await supabase
      .schema("public")
      .from("class_enrollments")
      .update({ status: "withdrawn" })
      .eq("class_id", classId)
      .eq("status", "active");
    if (enrollmentError) return failure(friendlyDb(enrollmentError, "Enrollments"));
  }

  revalidateTrainerViews();
  revalidatePath(`/trainer/my-classes/${classId}`);
  return success(
    `Class cancelled${refunded ? ` — RM ${(sessionPrice * refunded).toFixed(2)} refunded across ${refunded} session place(s)` : ""}`,
  );
}

/* ----------------------------- Class sessions ----------------------------- */

type SessionOverlapContext = {
  facilityId: string;
  classId: string;
  sessionId?: string;
};

/** Facility rental total for footer display: hourly rate x duration in hours. */
function bookingTotalPrice(hourlyRate: number, startISO: string, endISO: string): number {
  const hours = (new Date(endISO).getTime() - new Date(startISO).getTime()) / 3_600_000;
  return Math.round(hourlyRate * hours * 100) / 100;
}

/**
 * Totally rewritten conflict check for the new model (session = facility booking):
 * - every scheduled session books its facility via facility_bookings, so overlap
 *   with a confirmed booking means the slot is taken;
 * - legacy demo sessions have no booking, so their class.facility_id is checked too;
 * - maintenance windows always block.
 */
async function assertSessionWindowFree(
  ctx: Awaited<ReturnType<typeof requireTrainerRecord>>,
  win: { startISO: string; endISO: string },
  context: SessionOverlapContext,
): Promise<ActionResult | null> {
  const { supabase } = ctx;
  const { startISO, endISO } = win;

  // 1) Facility bookings already covering this window (customers AND trainers).
  let bookingQuery = supabase
    .schema("public")
    .from("facility_bookings")
    .select("id")
    .eq("facility_id", context.facilityId)
    .in("status", ["confirmed", "completed"])
    .lt("start_time", endISO)
    .gt("end_time", startISO);
  if (context.sessionId) {
    bookingQuery = bookingQuery.neq("session_id", context.sessionId);
  }
  const { data: bookingConflicts } = await bookingQuery;
  if (bookingConflicts?.length) {
    return failure("That facility is already booked for that time.");
  }

  // 2) Legacy sessions without a booking row (older demo data only).
  const { data: legacyClasses } = await supabase
    .schema("public")
    .from("sports_classes")
    .select("id")
    .eq("facility_id", context.facilityId);
  const legacyClassIds = legacyClasses?.map((c) => c.id) ?? [];
  if (legacyClassIds.length) {
    let sessionQuery = supabase
      .schema("public")
      .from("class_sessions")
      .select("id")
      .eq("session_status", "scheduled")
      .lt("start_time", endISO)
      .gt("end_time", startISO)
      .in("class_id", legacyClassIds);
    if (context.sessionId) {
      sessionQuery = sessionQuery.neq("id", context.sessionId);
    }
    const { data: sessionConflicts } = await sessionQuery;
    if (sessionConflicts?.length) {
      return failure("Another scheduled session in this facility overlaps that time.");
    }
  }

  // 3) Maintenance windows.
  const { data: maintenanceConflicts } = await supabase
    .schema("public")
    .from("facility_maintenance")
    .select("id")
    .eq("facility_id", context.facilityId)
    .lt("start_time", endISO)
    .gt("end_time", startISO);
  if (maintenanceConflicts?.length) {
    return failure("The facility is under maintenance during that time.");
  }

  return null;
}

/** Inserts one scheduled session plus its facility booking, rolling back on failure. */
async function insertSessionBooking(
  ctx: Awaited<ReturnType<typeof requireTrainerRecord>>,
  params: {
    classId: string;
    facilityId: string;
    hourlyRate: number;
    startISO: string;
    endISO: string;
  },
): Promise<ActionResult | null> {
  const { supabase } = ctx;
  const { data: session, error: sessionError } = await supabase
    .schema("public")
    .from("class_sessions")
    .insert({
      class_id: params.classId,
      start_time: params.startISO,
      end_time: params.endISO,
      session_status: "scheduled",
    })
    .select("id")
    .maybeSingle();
  if (sessionError || !session) {
    return failure(
      sessionError ? friendlyDb(sessionError, "Session") : "Session could not be created.",
    );
  }

  const { error: bookingError } = await supabase
    .schema("public")
    .from("facility_bookings")
    .insert({
      customer_id: null,
      facility_id: params.facilityId,
      class_id: params.classId,
      session_id: session.id,
      start_time: params.startISO,
      end_time: params.endISO,
      total_price: bookingTotalPrice(params.hourlyRate, params.startISO, params.endISO),
      status: "confirmed",
    });

  if (bookingError) {
    // Roll the session back so the two rows never drift apart.
    await supabase.schema("public").from("class_sessions").delete().eq("id", session.id);
    return failure(friendlyDb(bookingError, "Facility booking"));
  }

  return null;
}

/** Resolve class/facility, check overlap, then insert session + facility booking. Returns null on success. */
async function scheduleSingleSession(
  ctx: Awaited<ReturnType<typeof requireTrainerRecord>>,
  params: {
    classId: string;
    facilityId: string;
    startISO: string;
    endISO: string;
  },
): Promise<ActionResult | null> {
  const { supabase } = ctx;
  const { classId, facilityId, startISO, endISO } = params;

  const { data: cls } = await supabase
    .schema("public")
    .from("sports_classes")
    .select("id, status, capacity")
    .eq("id", classId)
    .eq("trainer_id", ctx.trainer.id)
    .maybeSingle();
  if (!cls) return failure("Class not found in your classes.");
  if (cls.status !== "active") {
    return failure("Cancelled classes cannot schedule sessions.");
  }

  const { data: facility } = await supabase
    .schema("public")
    .from("facilities")
    .select("id, status, capacity, hourly_rate")
    .eq("id", facilityId)
    .maybeSingle();
  if (!facility || facility.status !== "available") {
    return failure("That facility is not available for booking right now.");
  }
  if ((facility.capacity ?? 0) > 0 && cls.capacity > facility.capacity!) {
    return failure(`Class capacity is above the facility limit of ${facility.capacity}.`);
  }

  const conflict = await assertSessionWindowFree(ctx, { startISO, endISO }, { facilityId, classId });
  if (conflict) return conflict;

  return insertSessionBooking(ctx, {
    classId,
    facilityId,
    hourlyRate: facility.hourly_rate,
    startISO,
    endISO,
  });
}

/**
 * Creates a batch of sessions from an explicit list of dates (the client turns a
 * weekly pattern or hand-picked dates into exactly 4 occurrences). A date that is
 * already booked, under maintenance or in the past is skipped and reported
 * instead of failing the whole batch.
 */
type TrainerContext = Awaited<ReturnType<typeof requireTrainerRecord>>;

/**
 * Creates every occurrence as a session + facility booking. Past, booked or
 * unavailable dates are reported in `skipped` instead of failing the batch.
 */
async function createSessionsForClass(
  ctx: TrainerContext,
  classId: string,
  facilityId: string,
  inputOccurrences: z.infer<typeof sessionBatchSchema>["occurrences"],
): Promise<{ created: string[]; skipped: string[]; total: number }> {
  // Deduplicate by date (keep the first entry), then sort chronologically.
  const byDate = new Map<string, (typeof inputOccurrences)[number]>();
  for (const occurrence of inputOccurrences) {
    if (!byDate.has(occurrence.date)) byDate.set(occurrence.date, occurrence);
  }
  const occurrences = [...byDate.values()].sort((a, b) =>
    a.date.localeCompare(b.date),
  );

  const created: string[] = [];
  const skipped: string[] = [];
  const now = Date.now();

  for (const occurrence of occurrences) {
    const startISO = combineLocalDateTime(occurrence.date, occurrence.startTime);
    const endISO = combineLocalDateTime(occurrence.date, occurrence.endTime);
    const startTime = new Date(startISO).getTime();

    if (Number.isNaN(startTime) || startTime <= now) {
      skipped.push(`${shortCalendarDate(occurrence.date)} (already past)`);
      continue;
    }

    const insertError = await scheduleSingleSession(ctx, {
      classId,
      facilityId,
      startISO,
      endISO,
    });
    if (insertError) {
      skipped.push(
        `${shortCalendarDate(occurrence.date)} (${(insertError as { error?: string }).error ?? "unavailable"})`,
      );
      continue;
    }

    created.push(occurrence.date);
  }

  return { created, skipped, total: occurrences.length };
}

export async function createSessionBatchAction(
  input: z.input<typeof sessionBatchSchema>,
): Promise<ActionResult> {
  const ctx = await requireTrainerRecord();
  const parsed = sessionBatchSchema.safeParse(input);
  if (!parsed.success) {
    return failure("Check the form fields.", zodFieldErrors(parsed.error));
  }
  const values = parsed.data;

  const { created, skipped, total } = await createSessionsForClass(
    ctx,
    values.classId,
    values.facilityId,
    values.occurrences,
  );

  if (!created.length) {
    return failure(
      `No sessions were created.${skipped.length ? ` ${skipped.slice(0, 2).join("; ")}.` : ""}`,
    );
  }

  revalidateTrainerViews();
  revalidatePath(`/trainer/my-classes/${values.classId}`);

  const note = skipped.length
    ? ` Skipped ${skipped.length}: ${skipped.slice(0, 2).join("; ")}${
        skipped.length > 2 ? ` +${skipped.length - 2} more` : ""
      }.`
    : "";
  return success(`Created ${created.length} of ${total} sessions.${note}`);
}

export async function cancelSessionAction(sessionId: string): Promise<ActionResult> {
  const ctx = await requireTrainerRecord();
  const { data: session } = await ctx.supabase
    .schema("public")
    .from("class_sessions")
    .select("id, class_id, session_status, start_time")
    .eq("id", sessionId)
    .maybeSingle();
  if (!session) return failure("Session not found.");

  const { data: cls } = await ctx.supabase
    .schema("public")
    .from("sports_classes")
    .select("id, fee, sessions_per_month")
    .eq("id", session.class_id)
    .eq("trainer_id", ctx.trainer.id)
    .maybeSingle();
  if (!cls) return failure("Session not found in your classes.");

  // Claim the cancellation first with a conditional update: only the request
  // that flips scheduled -> cancelled may issue refunds, so double-clicks or
  // retries can never refund twice.
  const { data: claimed, error: claimError } = await ctx.supabase
    .schema("public")
    .from("class_sessions")
    .update({ session_status: "cancelled" })
    .eq("id", sessionId)
    .eq("session_status", "scheduled")
    .select("id")
    .maybeSingle();
  if (claimError) return failure(friendlyDb(claimError, "Session"));

  if (!claimed) {
    // Already cancelled (possibly by an earlier partial attempt): make sure
    // its facility booking is cancelled too, but never refund again.
    await ctx.supabase
      .schema("public")
      .from("facility_bookings")
      .update({ status: "cancelled" })
      .eq("session_id", sessionId)
      .eq("status", "confirmed");
    return failure("Only scheduled sessions can be cancelled.");
  }

  // Refund each active enrollee their per-session share — future sessions only;
  // a session that already ran earns no refund.
  const sessionPrice = roundMoney(perSessionPrice(cls.fee, cls.sessions_per_month));
  let refunded = 0;
  if (new Date(session.start_time).getTime() > Date.now()) {
    const { data: enrollments } = await ctx.supabase
      .schema("public")
      .from("class_enrollments")
      .select("id, customer_id")
      .eq("class_id", session.class_id)
      .eq("status", "active");

    for (const enrollment of enrollments ?? []) {
      const { error: refundError } = await ctx.supabase
        .schema("public")
        .from("payments")
        .insert({
          customer_id: enrollment.customer_id,
          enrollment_id: enrollment.id,
          amount: sessionPrice,
          payment_method: "Refund (session cancelled)",
          payment_status: "refunded",
        });
      if (refundError) return failure(friendlyDb(refundError, "Refund"));
      refunded += 1;
    }
  }

  // Cancelling a session also cancels its facility booking.
  const { error: bookingCancelError } = await ctx.supabase
    .schema("public")
    .from("facility_bookings")
    .update({ status: "cancelled" })
    .eq("session_id", sessionId)
    .eq("status", "confirmed");
  if (bookingCancelError) return failure(friendlyDb(bookingCancelError, "Facility booking cancellation"));
  revalidateTrainerViews();
  return success(
    `Session cancelled${refunded ? ` — RM ${sessionPrice.toFixed(2)} refunded to ${refunded} student(s)` : ""}.`,
  );
}

/* ------------------------------- Inquiries -------------------------------- */

/** Marks one inquiry read when the trainer opens its conversation. */
export async function markInquiryReadAction(inquiryId: string): Promise<ActionResult> {
  const ctx = await requireTrainerRecord();

  const { data: inquiry } = await ctx.supabase
    .schema("public")
    .from("class_inquiries")
    .select("id, trainer_id")
    .eq("id", inquiryId)
    .maybeSingle();
  if (!inquiry) return failure("Inquiry not found.");
  if (inquiry.trainer_id !== ctx.trainer.id) {
    return failure("This inquiry is not assigned to you.");
  }

  const { error } = await ctx.supabase
    .schema("public")
    .from("class_inquiries")
    .update({ read_at: new Date().toISOString() })
    .eq("id", inquiryId)
    .is("read_at", null);
  if (error) return failure(friendlyDb(error, "Inquiry"));

  revalidatePath("/trainer/inquiries");
  return success("Marked as read");
}

/**
 * Edits one of the trainer's own coach replies in place (stamped with
 * edited_at so the UI can show "(edited)"). The customer badge relights
 * because customer_read_at is cleared again.
 */
export async function editCoachMessageAction(
  messageId: string,
  body: string,
): Promise<ActionResult> {
  const ctx = await requireTrainerRecord();
  const supabase = ctx.supabase;

  const text = body.trim();
  if (text.length < 1) return failure("Write a reply first.");
  if (text.length > 1000) return failure("Keep the reply under 1000 characters.");

  const { data: message } = await supabase
    .schema("public")
    .from("inquiry_messages")
    .select("id, inquiry_id, sender_role, sender_id")
    .eq("id", messageId)
    .maybeSingle();
  if (!message || message.sender_role !== "coach" || message.sender_id !== ctx.profile.id) {
    return failure("Message not found.");
  }

  const { data: inquiry } = await supabase
    .schema("public")
    .from("class_inquiries")
    .select("id, trainer_id")
    .eq("id", message.inquiry_id)
    .maybeSingle();
  if (!inquiry || inquiry.trainer_id !== ctx.trainer.id) return failure("Inquiry not found.");

  const { data: updated, error } = await supabase
    .schema("public")
    .from("inquiry_messages")
    .update({ body: text, edited_at: new Date().toISOString() })
    .eq("id", messageId)
    .eq("sender_id", ctx.profile.id)
    .select("id")
    .maybeSingle();
  if (error || !updated) return failure(friendlyDb(error ?? { message: "not updated" }, "Message"));

  await supabase
    .schema("public")
    .from("class_inquiries")
    .update({ customer_read_at: null })
    .eq("id", message.inquiry_id);

  revalidatePath("/trainer/inquiries");
  return success("Reply updated");
}

export async function replyToInquiryAction(
  inquiryId: string,
  reply: string,
): Promise<ActionResult> {
  const ctx = await requireTrainerRecord();
  const parsed = replySchema.safeParse({ inquiryId, reply });
  if (!parsed.success) {
    return failure("Write a reply first.", zodFieldErrors(parsed.error));
  }

  const { data: inquiry } = await ctx.supabase
    .schema("public")
    .from("class_inquiries")
    .select("id, trainer_id, customer_id")
    .eq("id", parsed.data.inquiryId)
    .maybeSingle();
  if (!inquiry) return failure("Inquiry not found.");
  if (inquiry.trainer_id !== ctx.trainer.id) {
    return failure("This inquiry is not assigned to you.");
  }

  // Append this reply as a new message so earlier replies stay visible in
  // the conversation instead of being overwritten. Ignored only when the
  // inquiry_messages table has not been migrated yet.
  const { error: messageError } = await ctx.supabase
    .schema("public")
    .from("inquiry_messages")
    .insert({
      inquiry_id: parsed.data.inquiryId,
      sender_role: "coach",
      sender_id: ctx.profile.id,
      body: parsed.data.reply,
    });
  if (messageError && !/does not exist/i.test(messageError.message)) {
    return failure(friendlyDb(messageError, "Reply"));
  }

  // Header is only a status cache now: latest reply lives in the messages.
  // Clear the customer read stamp so the new reply relights their badge.
  const { error } = await ctx.supabase
    .schema("public")
    .from("class_inquiries")
    .update({
      replied_at: new Date().toISOString(),
      inquiry_status: "answered",
      source: "coach",
      customer_read_at: null,
    })
    .eq("id", parsed.data.inquiryId);
  if (error) return failure(friendlyDb(error, "Reply"));

  await notifyCustomer(ctx.supabase, {
    userId: inquiry.customer_id,
    title: "Inquiry answered",
    message: reply,
    type: "general",
  });

  revalidatePath("/trainer/inquiries");
  revalidatePath("/trainer");
  return success("Reply sent");
}

/* --------------------------------- Profile -------------------------------- */

export async function updateTrainerProfileAction(input: {
  fullName: string;
  phone: string;
  specialization: string;
  qualifications: string;
  experienceYears: number;
  bio: string;
  contactEmail: string;
  contactPhone: string;
}): Promise<ActionResult> {
  const ctx = await requireTrainerRecord();
  const parsed = trainerProfileSchema.safeParse(input);
  if (!parsed.success) {
    return failure("Check the form fields.", zodFieldErrors(parsed.error));
  }
  const values = parsed.data;

  const { error: profileError } = await ctx.supabase
    .schema("public")
    .from("user_profiles")
    .update({
      full_name: values.fullName,
      phone: values.phone || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", ctx.profile.id);
  if (profileError) return failure(friendlyDb(profileError, "Profile"));

  const { error: trainerError } = await ctx.supabase
    .schema("public")
    .from("trainers")
    .update({
      specialization: values.specialization || null,
      qualifications: values.qualifications || null,
      experience_years: values.experienceYears,
      bio: values.bio || null,
      contact_email: values.contactEmail || null,
      contact_phone: values.contactPhone || null,
    })
    .eq("id", ctx.trainer.id);
  if (trainerError) return failure(friendlyDb(trainerError, "Profile"));

  revalidatePath("/trainer/profile");
  revalidatePath("/trainer");
  return success("Profile updated");
}

/** Writes the certificate list and keeps the legacy single fields in sync (first entry). */
async function saveTrainerCertificates(
  ctx: Awaited<ReturnType<typeof requireTrainerRecord>>,
  certificates: { name: string; url: string }[],
): Promise<ActionResult> {
  const first = certificates[0] ?? null;
  const { error } = await ctx.supabase
    .schema("public")
    .from("trainers")
    .update({
      certificates,
      certificate_url: first?.url ?? null,
      certificate_name: first?.name ?? null,
    })
    .eq("id", ctx.trainer.id);
  if (error) return failure(friendlyDb(error, "Certificate"));
  revalidatePath("/trainer/profile");
  revalidatePath("/trainer");
  return success("Certificate saved");
}

export async function addTrainerCertificateAction(input: {
  name: string;
  url: string;
}): Promise<ActionResult> {
  const ctx = await requireTrainerRecord();
  const name = input.name?.trim() ?? "";
  const url = input.url?.trim() ?? "";

  if (!name) {
    return failure("Enter the certificate name.", { certificateName: "Enter the certificate name." });
  }
  if (name.length > 120) {
    return failure("Certificate name is too long.", { certificateName: "Keep it under 120 characters." });
  }
  if (!url) {
    return failure("Upload a certificate file first.");
  }
  if (url.length > 2048) {
    return failure("Certificate link is too long.");
  }

  // Only accept files uploaded to this trainer's own storage folder.
  const storageBase = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
  if (
    !storageBase ||
    !url.startsWith(`${storageBase}/storage/v1/object/public/trainer-certificates/${ctx.trainer.id}/`)
  ) {
    return failure("Upload the certificate file again.", {
      certificateUrl: "Upload the certificate file again.",
    });
  }

  const certificates = normalizeTrainerCertificates(ctx.trainer);
  if (certificates.some((c) => c.url === url)) {
    return failure("This certificate is already in your list.");
  }
  if (certificates.length >= MAX_TRAINER_CERTIFICATES) {
    return failure(`You can add up to ${MAX_TRAINER_CERTIFICATES} certificates.`);
  }

  return saveTrainerCertificates(ctx, [...certificates, { name, url }]);
}

export async function removeTrainerCertificateAction(url: string): Promise<ActionResult> {
  const ctx = await requireTrainerRecord();
  const target = url?.trim() ?? "";
  if (!target) return failure("Certificate not found.");

  const certificates = normalizeTrainerCertificates(ctx.trainer).filter((c) => c.url !== target);
  const result = await saveTrainerCertificates(ctx, certificates);
  if (!result.ok) return result;
  return success("Certificate removed");
}

/**
 * Self-service account deletion, soft-delete style (mirrors the customer
 * flow): personal details are cleared and the profile is anonymised with
 * `deleted_at` set, so sign-in is blocked and an administrator cannot
 * reactivate it. Classes, sessions, enrollments and payments stay in the
 * system for audit. Afterwards the Auth identity is also removed (server
 * secret key, when configured) so the email can be registered again.
 */
export async function deleteTrainerAccountAction(): Promise<ActionResult> {
  const ctx = await requireTrainerRecord();
  const { supabase } = ctx;
  const now = new Date().toISOString();

  const { error: notifyError } = await supabase
    .schema("public")
    .from("notifications")
    .delete()
    .eq("user_id", ctx.profile.id);
  if (notifyError) return failure(friendlyDb(notifyError, "Notifications"));

  const { error: trainerError } = await supabase
    .schema("public")
    .from("trainers")
    .update({
      specialization: null,
      qualifications: null,
      bio: null,
      contact_email: null,
      contact_phone: null,
      certificate_url: null,
    })
    .eq("id", ctx.trainer.id);
  if (trainerError) return failure(friendlyDb(trainerError, "Trainer profile"));

  // Best effort: clear the certificate list too (ignored until its column exists).
  await supabase
    .schema("public")
    .from("trainers")
    .update({ certificates: [] })
    .eq("id", ctx.trainer.id);

  const { error } = await supabase
    .schema("public")
    .from("user_profiles")
    .update({
      full_name: "Deleted trainer",
      email: `deleted+${ctx.profile.id}@deleted.invalid`,
      phone: null,
      gender: null,
      date_of_birth: null,
      avatar_url: null,
      is_active: false,
      deleted_at: now,
      suspended_at: null,
      suspended_reason: null,
      suspended_by: null,
      updated_at: now,
    })
    .eq("id", ctx.profile.id)
    .eq("role", "trainer");
  if (error) return failure(friendlyDb(error, "Account"));

  // Remove the Auth identity too (best effort; needs the server secret key)
  // so the email is free to register again as a fresh account.
  await deleteAuthUserCompletely(ctx.profile.auth_user_id);

  await supabase.auth.signOut();
  redirect("/login?deleted=1");
}
