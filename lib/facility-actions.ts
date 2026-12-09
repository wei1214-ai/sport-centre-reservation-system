"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { failure, success, type ActionResult } from "@/lib/action-result";
import { requireRole } from "@/lib/auth";
import { FACILITY_STATUSES } from "@/lib/constants";
import {
  combineLocalDateTime,
  formatDayLabel,
  formatTimeOnly,
} from "@/lib/format";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { facilitySchema, zodFieldErrors } from "@/lib/validators";

/**
 * Facility management Server Actions.
 *
 * Reads are public to every signed-in role, but every write re-authenticates
 * through requireRole("admin"). The RLS policies in the SQL migration enforce
 * the same rule at the database level, so a forged request cannot bypass it.
 */

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const statusUpdateSchema = z
  .object({
    status: z.enum(FACILITY_STATUSES, "Select a valid status"),
    maintenanceStart: z.string().regex(DATE_RE, "Choose a start date").optional(),
    maintenanceStartTime: z
      .string()
      .regex(TIME_RE, "Choose a start time")
      .optional(),
    maintenanceEnd: z
      .string()
      .regex(DATE_RE, "Choose an end date")
      .optional(),
    maintenanceEndTime: z.string().regex(TIME_RE, "Choose an end time").optional(),
    maintenanceNote: z
      .string()
      .trim()
      .max(200, "Keep the note under 200 characters")
      .optional()
      .or(z.literal("")),
    unavailableReason: z
      .string()
      .trim()
      .max(200, "Keep the reason under 200 characters")
      .optional()
      .or(z.literal("")),
  })
  .superRefine((value, ctx) => {
    if (value.status === "maintenance") {
      if (!value.maintenanceStart) {
        ctx.addIssue({
          code: "custom",
          path: ["maintenanceStart"],
          message: "Choose a start date",
        });
      }
      if (!value.maintenanceStartTime) {
        ctx.addIssue({
          code: "custom",
          path: ["maintenanceStartTime"],
          message: "Choose a start time",
        });
      }
      if (!value.maintenanceEnd) {
        ctx.addIssue({
          code: "custom",
          path: ["maintenanceEnd"],
          message: "Choose an end date",
        });
      }
      if (!value.maintenanceEndTime) {
        ctx.addIssue({
          code: "custom",
          path: ["maintenanceEndTime"],
          message: "Choose an end time",
        });
      }
      if (
        value.maintenanceStart &&
        value.maintenanceStartTime &&
        value.maintenanceEnd &&
        value.maintenanceEndTime
      ) {
        const startAt = combineLocalDateTime(
          value.maintenanceStart,
          value.maintenanceStartTime,
        );
        const endAt = combineLocalDateTime(
          value.maintenanceEnd,
          value.maintenanceEndTime,
        );

        if (endAt <= startAt) {
          ctx.addIssue({
            code: "custom",
            path: ["maintenanceEndTime"],
            message: "The end time must be after the start time",
          });
        } else if (endAt <= new Date().toISOString()) {
          ctx.addIssue({
            code: "custom",
            path: ["maintenanceEndTime"],
            message: "Choose an end time in the future",
          });
        }
      }
    }

    if (value.status === "unavailable" && !value.unavailableReason?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["unavailableReason"],
        message: "Choose or enter a reason",
      });
    }
  });

export type FacilityStatusInput = z.input<typeof statusUpdateSchema>;

function isRecordId(value: string): boolean {
  return ID_RE.test(value);
}

/**
 * Only URLs produced by our own Storage bucket are accepted. This stops a
 * forged request from pointing the catalogue at an arbitrary external image.
 */
function isAllowedImageUrl(value: string | undefined): boolean {
  const url = value?.trim();
  if (!url) return true;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
  if (!base) return false;
  return url.startsWith(`${base}/storage/v1/object/public/facility-images/`);
}

function friendlyFacilityDb(
  error: { message: string; code?: string },
  action: "created" | "saved" | "updated" | "deleted",
): string {
  const message = (error.message ?? "").toLowerCase();

  if (error.code === "PGRST204" && /image_url/.test(message)) {
    return "Facility photos are not set up yet. Apply supabase/migrations/20261127_facility_images.sql in Supabase, then try again.";
  }

  if (error.code === "PGRST204" && /unavailable_reason/.test(message)) {
    return "Facility status details are not set up yet. Apply supabase/migrations/20261201_facility_status_details.sql in Supabase, then try again.";
  }

  if (
    error.code === "PGRST204" &&
    /opening_time|closing_time|updated_at/.test(message)
  ) {
    return "Facility operating hours are not set up yet. Apply the facility management migration (20261116) in Supabase, then try again.";
  }

  // A CHECK violation names the rule in the raw message, e.g.
  //   new row for relation "facilities" violates check constraint "facilities_status_check"
  // Report the specific field instead of a generic "out of range" sentence.
  if (error.code === "23514") {
    console.error(
      `[facilities] ${action} rejected by check constraint:`,
      error.message,
    );
    if (message.includes("status")) {
      return 'The database does not accept the "unavailable" status yet. Run supabase/migrations/20261116_facility_status_values.sql in Supabase, then try again.';
    }
    if (
      message.includes("hours") ||
      message.includes("opening") ||
      message.includes("closing")
    ) {
      return "Closing time must be later than opening time. Check the operating hours and try again.";
    }
    if (message.includes("capacity")) {
      return "Capacity must be at least 1. Check the capacity and try again.";
    }
    if (
      message.includes("rate") ||
      message.includes("price") ||
      message.includes("hourly")
    ) {
      return "Price per hour must be zero or more. Check the price and try again.";
    }
    return "The facility details are out of range. Check the capacity, price and operating hours.";
  }

  // The status column is a Postgres enum that lacks the new value.
  if (error.code === "22P02" && message.includes("status")) {
    return 'The database status type does not include "unavailable" yet. Run supabase/migrations/20261116_facility_status_values.sql in Supabase, then try again.';
  }

  if (error.code === "23505") {
    return "A facility with these details already exists.";
  }

  // Log the raw database message for the operator, never show it to the user.
  console.error(`[facilities] ${action} failed:`, error.message);
  return `The facility could not be ${action}. Please try again.`;
}

function revalidateFacilityViews(facilityId?: string) {
  revalidatePath("/facilities");
  if (facilityId) revalidatePath(`/facilities/${facilityId}`);
  // Trainer scheduling reads the available-facility list, so keep it fresh.
  revalidatePath("/trainer");
  revalidatePath("/trainer/class-sessions");
  revalidatePath("/trainer/my-classes");
}

function toRow(values: z.infer<typeof facilitySchema>) {
  return {
    name: values.name,
    facility_type: values.facilityType,
    description: values.description || null,
    location: values.location || null,
    capacity: values.capacity,
    hourly_rate: values.hourlyRate,
    // Postgres `time` accepts "HH:MM"; the seconds are added for clarity.
    opening_time: `${values.openingTime}:00`,
    closing_time: `${values.closingTime}:00`,
    status: values.status,
    // Undefined leaves an existing photo untouched; "" clears it explicitly.
    ...(values.imageUrl !== undefined
      ? { image_url: values.imageUrl.trim() || null }
      : {}),
  };
}

/* --------------------------------- Create -------------------------------- */

export async function createFacilityAction(
  input: z.input<typeof facilitySchema>,
): Promise<ActionResult> {
  await requireRole("admin");

  const parsed = facilitySchema.safeParse(input);
  if (!parsed.success) {
    return failure("Check the highlighted fields.", zodFieldErrors(parsed.error));
  }

  if (!isAllowedImageUrl(parsed.data.imageUrl)) {
    return failure("That photo link is not valid. Upload the image again.", {
      imageUrl: "Upload the photo again.",
    });
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .schema("public")
    .from("facilities")
    .insert(toRow(parsed.data))
    .select("id")
    .maybeSingle();

  if (error) return failure(friendlyFacilityDb(error, "created"));
  if (!data) return failure("The facility could not be created. Please try again.");

  revalidateFacilityViews(data.id);
  return success("Facility created");
}

/* --------------------------------- Update -------------------------------- */

export async function updateFacilityAction(
  facilityId: string,
  input: z.input<typeof facilitySchema>,
): Promise<ActionResult> {
  await requireRole("admin");

  if (!isRecordId(facilityId)) return failure("Facility not found.");

  const parsed = facilitySchema.safeParse(input);
  if (!parsed.success) {
    return failure("Check the highlighted fields.", zodFieldErrors(parsed.error));
  }

  if (!isAllowedImageUrl(parsed.data.imageUrl)) {
    return failure("That photo link is not valid. Upload the image again.", {
      imageUrl: "Upload the photo again.",
    });
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .schema("public")
    .from("facilities")
    .update({ ...toRow(parsed.data), updated_at: new Date().toISOString() })
    .eq("id", facilityId)
    .select("id")
    .maybeSingle();

  if (error) return failure(friendlyFacilityDb(error, "saved"));
  // An update that matches no row returns no error, so check explicitly.
  if (!data) return failure("Facility not found. It may have been removed.");

  // Marking a facility available releases any planned maintenance window so
  // customers can book again immediately. Best effort: a leftover window is
  // visible in the schedule and can still be cleared from the Status dialog.
  if (parsed.data.status === "available") {
    const { error: releaseError } = await supabase
      .schema("public")
      .from("facility_maintenance")
      .delete()
      .eq("facility_id", facilityId)
      .gte("end_time", new Date().toISOString());
    if (releaseError) {
      console.error(
        "[facilities] maintenance window could not be released:",
        releaseError.message,
      );
    }
  }

  revalidateFacilityViews(facilityId);
  return success("Facility updated");
}

/* --------------------------------- Status -------------------------------- */

export async function setFacilityStatusAction(
  facilityId: string,
  input: FacilityStatusInput,
): Promise<ActionResult> {
  await requireRole("admin");

  if (!isRecordId(facilityId)) return failure("Facility not found.");

  const parsed = statusUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return failure("Check the highlighted details.", zodFieldErrors(parsed.error));
  }

  const { status } = parsed.data;
  const supabase = await createSupabaseServerClient();
  const now = new Date().toISOString();

  // A facility keeps one planned/active maintenance window at a time. Any
  // status change replaces that plan; windows that already ended stay as
  // history and keep showing in the facility schedule.
  const { error: clearError } = await supabase
    .schema("public")
    .from("facility_maintenance")
    .delete()
    .eq("facility_id", facilityId)
    .gte("end_time", now);

  if (clearError) {
    return failure("The maintenance schedule could not be updated. Please try again.");
  }

  let maintenanceWindowId: string | null = null;
  let maintenanceEnd: string | null = null;

  if (status === "maintenance") {
    const maintenanceStart = combineLocalDateTime(
      parsed.data.maintenanceStart!,
      parsed.data.maintenanceStartTime!,
    );
    maintenanceEnd = combineLocalDateTime(
      parsed.data.maintenanceEnd!,
      parsed.data.maintenanceEndTime!,
    );

    const { data: window, error: windowError } = await supabase
      .schema("public")
      .from("facility_maintenance")
      .insert({
        facility_id: facilityId,
        start_time: maintenanceStart,
        end_time: maintenanceEnd,
        reason: parsed.data.maintenanceNote?.trim() || "Scheduled maintenance",
      })
      .select("id")
      .maybeSingle();

    if (windowError || !window) {
      return failure(
        "The maintenance timeframe could not be saved. Apply supabase/migrations/20261201_facility_status_details.sql in Supabase, then try again.",
      );
    }

    maintenanceWindowId = window.id;
  }

  const { data, error } = await supabase
    .schema("public")
    .from("facilities")
    .update({
      status,
      // The reason only belongs to the unavailable state.
      unavailable_reason:
        status === "unavailable" ? parsed.data.unavailableReason!.trim() : null,
      updated_at: now,
    })
    .eq("id", facilityId)
    .select("id")
    .maybeSingle();

  if (error || !data) {
    // Keep the schedule consistent when the status write is rejected.
    if (maintenanceWindowId) {
      await supabase
        .schema("public")
        .from("facility_maintenance")
        .delete()
        .eq("id", maintenanceWindowId);
    }
    if (error) return failure(friendlyFacilityDb(error, "updated"));
    return failure("Facility not found. It may have been removed.");
  }

  revalidateFacilityViews(facilityId);
  return success(
    status === "available"
      ? "Facility marked available"
      : status === "maintenance"
        ? `Facility under maintenance until ${formatDayLabel(maintenanceEnd)} ${formatTimeOnly(maintenanceEnd)}`
        : "Facility marked unavailable",
  );
}

/* --------------------------------- Delete -------------------------------- */

export async function deleteFacilityAction(facilityId: string): Promise<ActionResult> {
  await requireRole("admin");

  if (!isRecordId(facilityId)) return failure("Facility not found.");

  const supabase = await createSupabaseServerClient();

  // Only facilities that are no longer in use may be removed. Bookings,
  // classes and maintenance history keep the facility referenced, so deleting
  // would either fail or silently orphan important records.
  const [bookingResult, classResult, maintenanceResult] = await Promise.all([
    supabase
      .schema("public")
      .from("facility_bookings")
      .select("id", { count: "exact", head: true })
      .eq("facility_id", facilityId),
    supabase
      .schema("public")
      .from("sports_classes")
      .select("id", { count: "exact", head: true })
      .eq("facility_id", facilityId),
    supabase
      .schema("public")
      .from("facility_maintenance")
      .select("id", { count: "exact", head: true })
      .eq("facility_id", facilityId),
  ]);

  if (bookingResult.error || classResult.error || maintenanceResult.error) {
    return failure(
      "Facility use could not be checked right now. Please try again before deleting it.",
    );
  }

  const reasons: string[] = [];
  if (bookingResult.count) {
    reasons.push(`${bookingResult.count} booking${bookingResult.count === 1 ? "" : "s"}`);
  }
  if (classResult.count) {
    reasons.push(`${classResult.count} class${classResult.count === 1 ? "" : "es"}`);
  }
  if (maintenanceResult.count) {
    reasons.push(
      `${maintenanceResult.count} maintenance record${maintenanceResult.count === 1 ? "" : "s"}`,
    );
  }

  if (reasons.length) {
    return failure(
      `This facility is still linked to ${reasons.join(", ")}. Mark it as under maintenance or unavailable instead of deleting it.`,
    );
  }

  const { data, error } = await supabase
    .schema("public")
    .from("facilities")
    .delete()
    .eq("id", facilityId)
    .select("id")
    .maybeSingle();

  if (error) return failure(friendlyFacilityDb(error, "deleted"));
  if (!data) return failure("Facility not found. It may already have been removed.");

  revalidateFacilityViews();
  return success("Facility deleted");
}
