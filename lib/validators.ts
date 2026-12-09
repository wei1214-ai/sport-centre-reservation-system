import { z } from "zod";
import {
  ADMIN_EMAIL_DOMAIN,
  CLASS_DIFFICULTIES,
  FACILITY_STATUSES,
  FACILITY_TYPES,
  FITNESS_LEVELS,
  GENDERS,
  INQUIRY_STATUSES,
  SCHEDULE_BATCH_SIZE,
  SPORT_TYPES,
  USER_ROLES,
} from "@/lib/constants";
import { combineLocalDateTime } from "@/lib/format";

/**
 * Demo rows in this project use UUID-shaped identifiers whose version/variant
 * nibbles are zero, which zod's strict `.uuid()` rejects. Accept any
 * 8-4-4-4-12 hexadecimal identifier instead (Postgres does the same).
 */
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Database row id validated by shape only (see ID_RE above). */
const idString = (message?: string) => z.string().regex(ID_RE, message ?? "Invalid record id");

/** Sized so Supabase public key + forms stay consistent everywhere. */
export const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters")
  .max(72, "Password is too long");

export const roleSchema = z.enum(USER_ROLES);

/** True when the email belongs to the organisation's admin domain. */
export function isAdminEmail(email: string): boolean {
  const domain = email.trim().split("@")[1]?.toLowerCase();
  return domain === ADMIN_EMAIL_DOMAIN;
}

/** Error attached to the email field when an admin uses an address outside the admin domain. */
const ADMIN_EMAIL_MESSAGE = `Administrator accounts must use a @${ADMIN_EMAIL_DOMAIN} email`;

export const loginSchema = z
  .object({
    email: z.string().trim().min(1, "Email is required").email("Enter a valid email"),
    password: z.string().min(1, "Password is required"),
    role: roleSchema,
  })
  .refine((data) => data.role !== "admin" || isAdminEmail(data.email), {
    message: ADMIN_EMAIL_MESSAGE,
    path: ["email"],
  });

/**
 * Malaysian numbers in national (`0…`) or international (`+60…`/`60…`) form.
 * Mobile numbers are 10 digits (`01X` + 7) or 11 digits (`011`/`015` + 8).
 * Landlines are `03` + 8, `04`–`09` + 7, or `08X` + 6 digits.
 */
function isValidMalaysianPhone(value: string) {
  const compact = value.replace(/[\s()-]/g, "");
  if (!/^\+?\d+$/.test(compact)) return false;

  let nsn: string;
  if (compact.startsWith("+60")) {
    nsn = compact.slice(3);
  } else if (compact.startsWith("60")) {
    nsn = compact.slice(2);
  } else if (compact.startsWith("0")) {
    nsn = compact.slice(1);
  } else {
    return false;
  }

  // Mobile: 011/015 use an 8-digit subscriber; other 01X codes use 7.
  if (/^1[15]\d{8}$/.test(nsn)) return true;
  if (/^1[02-46-9]\d{7}$/.test(nsn)) return true;

  // Landline: Klang Valley, other Peninsular codes, then East Malaysia.
  if (/^3\d{8}$/.test(nsn)) return true;
  if (/^8[2-9]\d{6}$/.test(nsn)) return true;
  return /^[4-79]\d{7}$/.test(nsn);
}

/** Real calendar date, not in the future and no more than 120 years old. */
function isValidDateOfBirth(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return false;
  }

  const today = new Date();
  today.setHours(23, 59, 59, 999);
  if (date.getTime() > today.getTime()) return false;

  const oldest = new Date();
  oldest.setFullYear(oldest.getFullYear() - 120);
  oldest.setHours(0, 0, 0, 0);
  return date.getTime() >= oldest.getTime();
}

export const registerSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Enter your full name")
      .max(120, "Name is too long"),
    email: z.string().trim().min(1, "Email is required").email("Enter a valid email"),
    phone: z
      .string()
      .trim()
      .min(1, "Phone number is required")
      .refine(isValidMalaysianPhone, "Enter a valid Malaysian phone number"),
    gender: z.enum(GENDERS, { message: "Select a gender" }),
    dateOfBirth: z
      .string()
      .min(1, "Date of birth is required")
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date")
      .refine(isValidDateOfBirth, "Enter a valid date of birth"),
    role: roleSchema,
    password: passwordSchema,
    confirmPassword: z.string().min(1, "Confirm your password"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  })
  .refine((data) => data.role !== "admin" || isAdminEmail(data.email), {
    message: ADMIN_EMAIL_MESSAGE,
    path: ["email"],
  });

export const forgotPasswordSchema = z.object({
  email: z.string().trim().min(1, "Email is required").email("Enter a valid email"),
});

export const resetPasswordSchema = z
  .object({
    password: passwordSchema,
    confirmPassword: z.string().min(1, "Confirm your password"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

/* ---------------- Customer module schemas ---------------- */

/**
 * Customers can edit their name, contact email, contact phone, gender and date
 * of birth. The contact email is stored on the profile row and used for
 * bookings and account notices; the Supabase sign-in email is separate.
 */
export const customerProfileSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Enter your full name")
    .max(120, "Name is too long"),
  email: z
    .string()
    .trim()
    .min(1, "Contact email is required")
    .max(254, "Email is too long")
    .email("Enter a valid email"),
  phone: z
    .string()
    .trim()
    .max(20, "Phone number is too long")
    .refine(
      (value) => value === "" || isValidMalaysianPhone(value),
      "Enter a valid Malaysian phone number",
    ),
  gender: z.enum(GENDERS).or(z.literal("")),
  dateOfBirth: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date")
    .refine(isValidDateOfBirth, "Enter a valid date of birth")
    .or(z.literal("")),
});

/* ---------------- Admin module schemas ---------------- */

/**
 * Administrators maintain their own name and contact details. Gender and date
 * of birth are not collected for staff accounts, so this is intentionally a
 * smaller field set than the customer profile.
 */
export const adminProfileSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Enter your full name")
    .max(120, "Name is too long"),
  email: z
    .string()
    .trim()
    .min(1, "Contact email is required")
    .max(254, "Email is too long")
    .email("Enter a valid email"),
  phone: z
    .string()
    .trim()
    .max(20, "Phone number is too long")
    .refine(
      (value) => value === "" || isValidMalaysianPhone(value),
      "Enter a valid Malaysian phone number",
    ),
});

/** Optional measurement kept as a string so the form can show an empty field. */
function measurementSchema(min: number, max: number, label: string) {
  return z
    .string()
    .trim()
    .refine(
      (value) =>
        value === "" ||
        (Number.isFinite(Number(value)) && Number(value) >= min && Number(value) <= max),
      `${label} must be between ${min} and ${max}`,
    );
}

export const customerFitnessSchema = z.object({
  heightCm: measurementSchema(50, 250, "Height (cm)"),
  weightKg: measurementSchema(20, 300, "Weight (kg)"),
  fitnessLevel: z.enum(FITNESS_LEVELS).or(z.literal("")),
  fitnessGoals: z
    .string()
    .trim()
    .max(1000, "Keep your goals under 1000 characters")
    .optional()
    .or(z.literal("")),
  medicalConditions: z
    .string()
    .trim()
    .max(1000, "Keep medical notes under 1000 characters")
    .optional()
    .or(z.literal("")),
  emergencyContactName: z
    .string()
    .trim()
    .max(120, "Contact name is too long")
    .optional()
    .or(z.literal("")),
  emergencyContactPhone: z
    .string()
    .trim()
    .max(20, "Phone number is too long")
    .refine(
      (value) => value === "" || isValidMalaysianPhone(value),
      "Enter a valid Malaysian phone number",
    )
    .optional()
    .or(z.literal("")),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password"),
    password: passwordSchema,
    confirmPassword: z.string().min(1, "Confirm your new password"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  })
  .refine((data) => data.currentPassword !== data.password, {
    message: "Choose a password different from your current one",
    path: ["password"],
  });

export const deleteAccountSchema = z.object({
  confirmation: z
    .string()
    .trim()
    .refine((value) => value.toUpperCase() === "DELETE", "Type DELETE to confirm"),
});

/* ---------------- Admin account management schemas ---------------- */

/**
 * Suspending or reactivating a customer/trainer account.
 *
 * A reason is required when suspending so the decision is auditable; it is
 * cleared automatically on reactivation.
 */
export const accountStatusSchema = z
  .object({
    profileId: idString("Invalid account"),
    active: z.boolean(),
    reason: z
      .string()
      .trim()
      .max(300, "Keep the reason under 300 characters"),
  })
  .superRefine((value, ctx) => {
    if (!value.active && value.reason.length < 3) {
      ctx.addIssue({
        code: "custom",
        path: ["reason"],
        message: "Give a short reason (at least 3 characters)",
      });
    }
  });

export type AccountStatusValues = z.infer<typeof accountStatusSchema>;

/* ---------------- Facility module schemas ---------------- */

/** HH:MM in 24-hour form, matching the value of `<input type="time">`. */
const facilityTimeSchema = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a valid time");

export const facilitySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Enter the facility name")
      .max(120, "Facility name is too long"),
    facilityType: z
      .string()
      .trim()
      .min(2, "Select or enter a facility type")
      .max(80, "Facility type is too long"),
    description: z
      .string()
      .trim()
      .max(600, "Keep the description under 600 characters")
      .optional()
      .or(z.literal("")),
    location: z
      .string()
      .trim()
      .max(120, "Location is too long")
      .optional()
      .or(z.literal("")),
    capacity: z.coerce
      .number()
      .int("Capacity must be a whole number")
      .min(1, "Capacity must be at least 1")
      .max(5000, "Capacity is too large"),
    hourlyRate: z.preprocess(
      // A blank input must not silently become 0: the field is required, and 0
      // has to be typed explicitly.
      (value) =>
        typeof value === "string" && value.trim() === "" ? undefined : value,
      z.coerce
        .number({ error: "Enter a price per hour (0 is allowed)" })
        .min(0, "Price per hour must be zero or more")
        .max(100000, "Price per hour is too large"),
    ),
    openingTime: facilityTimeSchema,
    closingTime: facilityTimeSchema,
    status: z.enum(FACILITY_STATUSES, "Select a status"),
    /**
     * Public URL returned by the facility photo upload. Undefined means "leave
     * the existing photo untouched"; an empty string clears it.
     */
    imageUrl: z
      .string()
      .trim()
      .max(2048, "The photo link is too long")
      .optional()
      .or(z.literal("")),
  })
  .superRefine((value, ctx) => {
    if (value.openingTime >= value.closingTime) {
      ctx.addIssue({
        code: "custom",
        path: ["closingTime"],
        message: "Closing time must be after opening time",
      });
    }
  });

export type FacilityFormValues = z.infer<typeof facilitySchema>;

/** Keeps the type list and the form in sync when a legacy type is unknown. */
export function facilityTypeOptions(current?: string | null): string[] {
  const options: string[] = [...FACILITY_TYPES];
  if (current && !options.includes(current)) options.unshift(current);
  return options;
}

/* ---------------- Trainer module schemas ---------------- */

export const classSchema = z.object({
  title: z.string().trim().min(3, "Title is required").max(120, "Title is too long"),
  sportType: z.enum(SPORT_TYPES, "Select a sport"),
  description: z
    .string()
    .trim()
    .max(600, "Keep the description under 600 characters")
    .optional()
    .or(z.literal("")),
  faqNotes: z
    .string()
    .trim()
    .max(600, "Keep the FAQ under 600 characters")
    .optional()
    .or(z.literal("")),
  difficulty: z.enum(CLASS_DIFFICULTIES, "Select a difficulty level"),
  capacity: z.coerce
    .number()
    .int("Capacity must be a whole number")
    .min(1, "Capacity must be at least 1")
    .max(200, "Capacity is too large"),
  /** Monthly class fee in RM (set by the trainer). */
  fee: z.coerce
    .number()
    .min(0, "Monthly fee must be zero or more")
    .max(99999, "Monthly fee is too large"),
  sessionsPerMonth: z.coerce
    .number()
    .int("Sessions per month must be a whole number")
    .min(1, "At least 1 session per month")
    .max(31, "At most 31 sessions per month"),
});

export const sessionSchema = z
  .object({
    classId: idString("Select a class"),
    /** Facility chosen at scheduling time; the session books this venue. */
    facilityId: idString("Select a facility"),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
    startTime: z
      .string()
      .regex(/^\d{2}:\d{2}$/, "Pick a start time"),
    endTime: z
      .string()
      .regex(/^\d{2}:\d{2}$/, "Pick an end time"),
  })
  .superRefine((val, ctx) => {
    if (val.startTime >= val.endTime) {
      ctx.addIssue({
        code: "custom",
        path: ["endTime"],
        message: "End time must be after start time",
      });
    }
  });

export interface SessionWindow {
  classId: string;
  facilityId: string;
  startISO: string;
  endISO: string;
}

/** Builds a UTC window from the local session form values. */
export function sessionWindow(val: z.infer<typeof sessionSchema>): SessionWindow {
  return {
    classId: val.classId,
    facilityId: val.facilityId,
    startISO: combineLocalDateTime(val.date, val.startTime),
    endISO: combineLocalDateTime(val.date, val.endTime),
  };
}

/** Batch scheduling form: either a weekly pattern (weekdays + one time) or
 * hand-picked calendar dates. Every batch is exactly SCHEDULE_BATCH_SIZE
 * sessions (4), and one fixed time applies to the whole batch.
 */
export const sessionBatchFormSchema = z
  .object({
    classId: idString("Select a class"),
    facilityId: idString("Select a facility"),
    mode: z.enum(["weekly", "calendar"]),
    startTime: z
      .string()
      .regex(/^\d{2}:\d{2}$/, "Pick a start time"),
    endTime: z
      .string()
      .regex(/^\d{2}:\d{2}$/, "Pick an end time"),
    /** Anchor date for the weekly pattern (`yyyy-MM-dd`). */
    startDate: z.string(),
    /** 0 = Sunday … 6 = Saturday. */
    weekdays: z.array(z.coerce.number().int().min(0).max(6)),
    /** Hand-picked dates for calendar mode (`yyyy-MM-dd`). */
    dates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a valid date")),
  })
  .superRefine((val, ctx) => {
    if (val.startTime >= val.endTime) {
      ctx.addIssue({
        code: "custom",
        path: ["endTime"],
        message: "End time must be after start time",
      });
    }

    if (val.mode === "weekly") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(val.startDate)) {
        ctx.addIssue({
          code: "custom",
          path: ["startDate"],
          message: "Pick the first date",
        });
      }
      if (!val.weekdays.length) {
        ctx.addIssue({
          code: "custom",
          path: ["weekdays"],
          message: "Pick at least one weekday",
        });
      }
    }

    if (
      val.mode === "calendar" &&
      val.dates.length !== SCHEDULE_BATCH_SIZE
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["dates"],
        message: `Pick exactly ${SCHEDULE_BATCH_SIZE} dates`,
      });
    }
  });

/** One concrete session in a batch — the server only needs date + time. */
export const sessionOccurrenceSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a valid date"),
    startTime: z.string().regex(/^\d{2}:\d{2}$/, "Pick a start time"),
    endTime: z.string().regex(/^\d{2}:\d{2}$/, "Pick an end time"),
  })
  .superRefine((val, ctx) => {
    if (val.startTime >= val.endTime) {
      ctx.addIssue({
        code: "custom",
        path: ["endTime"],
        message: "End time must be after start time",
      });
    }
  });

/** Server action input: the explicit list of sessions to create. */
export const sessionBatchSchema = z.object({
  classId: idString("Select a class"),
  facilityId: idString("Select a facility"),
  occurrences: z
    .array(sessionOccurrenceSchema)
    .length(SCHEDULE_BATCH_SIZE, `Exactly ${SCHEDULE_BATCH_SIZE} sessions are required`),
});

/**
 * New-class flow: class details plus its first batch of sessions at one venue,
 * created in a single action so a class never exists without its bookings.
 */
export const createClassWithSessionsSchema = classSchema.extend({
  facilityId: idString("Select a facility"),
  occurrences: z
    .array(sessionOccurrenceSchema)
    .length(SCHEDULE_BATCH_SIZE, `Exactly ${SCHEDULE_BATCH_SIZE} sessions are required`),
});

export const replySchema = z.object({
  inquiryId: idString(),
  reply: z.string().trim().min(1, "Write a reply").max(1000, "Keep the reply under 1000 characters"),
});

export const inquiryStatusSchema = z.object({
  inquiryId: idString(),
  status: z.enum(INQUIRY_STATUSES),
});

export const trainerProfileSchema = z.object({
  fullName: z.string().trim().min(2, "Name is required").max(120),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s()]{6,20}$/, "Enter a valid phone number")
    .optional()
    .or(z.literal("")),
  specialization: z.string().trim().max(120).optional().or(z.literal("")),
  qualifications: z.string().trim().max(200).optional().or(z.literal("")),
  experienceYears: z.coerce
    .number()
    .int("Whole years only")
    .min(0, "Cannot be negative")
    .max(60, "Experience is too large"),
  bio: z.string().trim().max(600).optional().or(z.literal("")),
  contactEmail: z.string().trim().email("Enter a valid email").or(z.literal("")),
  contactPhone: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s()]{6,20}$/, "Enter a valid phone number")
    .optional()
    .or(z.literal("")),
});

/** Flat field errors for forms. */
export type FieldErrors = Record<string, string>;

export function zodFieldErrors(err: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of err.issues) {
    const key = issue.path.join(".") ?? "form";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}
