import { z } from "zod";
import {
  ADMIN_EMAIL_DOMAIN,
  CLASS_DIFFICULTIES,
  FACILITY_TYPES,
  FITNESS_LEVELS,
  GENDERS,
  SCHEDULE_BATCH_SIZE,
  SPORT_TYPES,
  USER_ROLES,
} from "@/lib/constants";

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
  // bcrypt only uses the first 72 BYTES, so cap by byte length, not chars.
  .refine((value) => new TextEncoder().encode(value).length <= 72, "Password must not exceed 72 bytes");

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
    email: z.string().trim().min(1, "Email is required").max(254, "Email must not exceed 254 characters").email("Enter a valid email"),
    password: z.string().min(1, "Password is required").max(256, "Password must not exceed 256 characters"),
    role: roleSchema,
  })
  .refine((data) => data.role !== "admin" || isAdminEmail(data.email), {
    message: ADMIN_EMAIL_MESSAGE,
    path: ["email"],
  });

/**
 * Malaysian MOBILE numbers only (national `0…` or international `+60…`/`60…`).
 * `011`/`015` are 11 digits including the trunk 0; all other `01X` mobile
 * prefixes are 10 digits. Landlines are deliberately not accepted.
 */
export function isValidMalaysianPhone(value: string) {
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

  // Mobile only: 011/015 use an 8-digit subscriber; other 01X codes use 7.
  if (/^1[15]\d{8}$/.test(nsn)) return true;
  return /^1[02-46-9]\d{7}$/.test(nsn);
}

/** True for a real yyyy-MM-dd calendar date (rejects e.g. 2026-02-30, which JS Date would silently roll over). */
export function isRealCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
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

/** Person names: non-blank, 1-50 chars, must contain at least one letter. */
function personName(message = "Enter your full name") {
  return z
    .string()
    .trim()
    .min(1, message)
    .max(50, "Name must not exceed 50 characters")
    .refine((value) => /[\p{L}]/u.test(value), "Name must contain at least one letter");
}

export const registerSchema = z
  .object({
    fullName: personName(),
    email: z.string().trim().min(1, "Email is required").max(254, "Email must not exceed 254 characters").email("Enter a valid email"),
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
  email: z.string().trim().min(1, "Email is required").max(254, "Email must not exceed 254 characters").email("Enter a valid email"),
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
  fullName: personName(),
  email: z
    .string()
    .trim()
    .min(1, "Contact email is required")
    .max(254, "Email must not exceed 254 characters")
    .email("Enter a valid email"),
  phone: z
    .string()
    .trim()
    .max(20, "Phone number must not exceed 20 characters")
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
  fullName: personName(),
  email: z
    .string()
    .trim()
    .min(1, "Contact email is required")
    .max(254, "Email must not exceed 254 characters")
    .email("Enter a valid email"),
  phone: z
    .string()
    .trim()
    .max(20, "Phone number must not exceed 20 characters")
    .refine(
      (value) => value === "" || isValidMalaysianPhone(value),
      "Enter a valid Malaysian phone number",
    ),
});

/** Optional measurement kept as a string so the form can show an empty field. Bounds are exclusive: greater than min, less than max. */
function measurementSchema(min: number, max: number, label: string) {
  return z
    .string()
    .trim()
    .refine(
      (value) =>
        value === "" ||
        (Number.isFinite(Number(value)) && Number(value) > min && Number(value) < max),
      `${label} must be greater than ${min} and less than ${max}`,
    );
}

export const customerFitnessSchema = z.object({
  heightCm: measurementSchema(0, 300, "Height (cm)"),
  weightKg: measurementSchema(0, 500, "Weight (kg)"),
  fitnessLevel: z.enum(FITNESS_LEVELS).or(z.literal("")),
  fitnessGoals: z
    .string()
    .trim()
    .max(1000, "Fitness goals must not exceed 1000 characters")
    .optional()
    .or(z.literal("")),
  medicalConditions: z
    .string()
    .trim()
    .max(1000, "Medical conditions must not exceed 1000 characters")
    .optional()
    .or(z.literal("")),
  emergencyContactName: z
    .string()
    .trim()
    .max(50, "Contact name must not exceed 50 characters")
    .refine((value) => value === "" || /[\p{L}]/u.test(value), "Contact name must contain at least one letter")
    .optional()
    .or(z.literal("")),
  emergencyContactPhone: z
    .string()
    .trim()
    .max(20, "Phone number must not exceed 20 characters")
    .refine(
      (value) => value === "" || isValidMalaysianPhone(value),
      "Enter a valid Malaysian phone number",
    )
    .optional()
    .or(z.literal("")),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password").max(256, "Password must not exceed 256 characters"),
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
      .max(300, "Reason must not exceed 300 characters"),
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
      .min(1, "Enter the facility name")
      .max(50, "Facility name must not exceed 50 characters")
      .refine((value) => /[\p{L}]/u.test(value), "Facility name must contain at least one letter"),
    facilityType: z
      .string()
      .trim()
      .min(1, "Select or enter a facility type")
      .max(80, "Facility type must not exceed 80 characters")
      .refine((value) => /[\p{L}]/u.test(value), "Facility type must contain at least one letter"),
    description: z
      .string()
      .trim()
      .max(600, "Description must not exceed 600 characters")
      .optional()
      .or(z.literal("")),
    location: z
      .string()
      .trim()
      .max(120, "Location must not exceed 120 characters")
      .optional()
      .or(z.literal("")),
    capacity: z.coerce
      .number()
      .int("Capacity must be a whole number")
      .min(1, "Capacity must be at least 1")
      .max(5000, "Capacity must not exceed 5000"),
    hourlyRate: z.preprocess(
      // A blank input must not silently become 0: the field is required.
      (value) =>
        typeof value === "string" && value.trim() === "" ? undefined : value,
      z.coerce
        .number({ error: "Price per hour is required" })
        .positive("Price per hour must be greater than 0")
        .max(100000, "Price per hour must not exceed 100000"),
    ),
    openingTime: facilityTimeSchema,
    closingTime: facilityTimeSchema,
    /**
     * Public URL returned by the facility photo upload. Undefined means "leave
     * the existing photo untouched"; an empty string clears it.
     */
    imageUrl: z
      .string()
      .trim()
      .max(2048, "The photo link must not exceed 2048 characters")
      .optional()
      .or(z.literal("")),
  })
  .superRefine((value, ctx) => {
    // "00:00" closing means midnight (24:00), which the slot helpers support.
    const effectiveClose = value.closingTime === "00:00" ? "24:00" : value.closingTime;
    if (value.openingTime >= effectiveClose) {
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
  title: z.string().trim().min(1, "Title is required").max(120, "Title must not exceed 120 characters"),
  sportType: z.enum(SPORT_TYPES, "Select a sport"),
  description: z
    .string()
    .trim()
    .max(600, "Description must not exceed 600 characters")
    .optional()
    .or(z.literal("")),
  faqNotes: z
    .string()
    .trim()
    .max(600, "FAQ notes must not exceed 600 characters")
    .optional()
    .or(z.literal("")),
  difficulty: z.enum(CLASS_DIFFICULTIES, "Select a difficulty level"),
  capacity: z.coerce
    .number()
    .int("Capacity must be a whole number")
    .min(1, "Capacity must be at least 1")
    .max(20, "Capacity cannot exceed 20"),
  /** Monthly class fee in RM (set by the trainer). Required, at most 100000. */
  fee: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.coerce
      .number({ error: "Monthly fee is required" })
      .min(0, "Monthly fee cannot be negative")
      .max(100000, "Monthly fee must not exceed 100000"),
  ),
});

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
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a start time"),
    endTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick an end time"),
    /** Anchor date for the weekly pattern (`yyyy-MM-dd`). */
    startDate: z.string(),
    /** 0 = Sunday … 6 = Saturday. */
    weekdays: z.array(z.coerce.number().int().min(0).max(6)),
    /** Hand-picked dates for calendar mode (`yyyy-MM-dd`). */
    dates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a valid date").refine(isRealCalendarDate, "Pick a valid date")),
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
      if (!isRealCalendarDate(val.startDate)) {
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
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a valid date").refine(isRealCalendarDate, "Pick a valid date"),
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a start time"),
    endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick an end time"),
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
  reply: z.string().trim().min(1, "Write a reply").max(1000, "Reply must not exceed 1000 characters"),
});

export const trainerProfileSchema = z.object({
  fullName: personName("Name is required"),
  phone: z
    .string()
    .trim()
    .max(20, "Phone number must not exceed 20 characters")
    .refine(
      (value) => value === "" || isValidMalaysianPhone(value),
      "Enter a valid Malaysian mobile number",
    )
    .optional()
    .or(z.literal("")),
  specialization: z
    .string()
    .trim()
    .max(120, "Specialization must not exceed 120 characters")
    .optional()
    .or(z.literal("")),
  qualifications: z
    .string()
    .trim()
    .max(200, "Qualifications must not exceed 200 characters")
    .optional()
    .or(z.literal("")),
  experienceYears: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.coerce
      .number({ error: "Experience is required" })
      .int("Experience must be a whole number")
      .min(0, "Experience cannot be negative")
      .max(60, "Experience must not exceed 60 years"),
  ),
  bio: z
    .string()
    .trim()
    .max(600, "Bio must not exceed 600 characters")
    .optional()
    .or(z.literal("")),
  contactEmail: z
    .string()
    .trim()
    .max(254, "Email must not exceed 254 characters")
    .email("Enter a valid email")
    .or(z.literal("")),
  contactPhone: z
    .string()
    .trim()
    .max(20, "Phone number must not exceed 20 characters")
    .refine(
      (value) => value === "" || isValidMalaysianPhone(value),
      "Enter a valid Malaysian mobile number",
    )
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
