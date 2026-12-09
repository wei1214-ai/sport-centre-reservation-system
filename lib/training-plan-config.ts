/**
 * Shared, client-safe constants and types for the personalised training plan.
 *
 * The generator itself lives in `lib/training-plan.ts` (server-only); this file
 * is imported by the form, the plan view and the Zod schema, so it must never
 * import server-only code.
 */

import { localDatePart } from "@/lib/format";

export const TRAINING_GOALS = [
  "weight_loss",
  "build_muscle",
  "improve_endurance",
  "improve_flexibility",
  "general_fitness",
  "sport_performance",
] as const;

export type TrainingGoal = (typeof TRAINING_GOALS)[number];

export const TRAINING_GOAL_LABELS: Record<TrainingGoal, string> = {
  weight_loss: "Weight loss",
  build_muscle: "Build muscle",
  improve_endurance: "Improve endurance",
  improve_flexibility: "Improve flexibility",
  general_fitness: "General fitness",
  sport_performance: "Sport performance",
};

export const TRAINING_GOAL_DESCRIPTIONS: Record<TrainingGoal, string> = {
  weight_loss: "A mix of cardio, strength and active recovery to burn energy steadily.",
  build_muscle: "Progressive resistance work with enough recovery for muscle growth.",
  improve_endurance: "Steady cardio and interval work to raise stamina over time.",
  improve_flexibility: "Mobility, yoga and controlled strength for easier movement.",
  general_fitness: "A balanced mix of cardio, strength and flexibility for everyday health.",
  sport_performance: "Sport-specific drills, agility and power for your chosen game.",
};

export const TRAINING_PERIODS = ["morning", "afternoon", "evening"] as const;
export type TrainingPeriod = (typeof TRAINING_PERIODS)[number];

export const TRAINING_PERIOD_LABELS: Record<TrainingPeriod, string> = {
  morning: "Morning",
  afternoon: "Afternoon",
  evening: "Evening",
};

/** Suggested one-hour booking window for each preferred period. */
export const TRAINING_PERIOD_WINDOWS: Record<
  TrainingPeriod,
  { start: string; end: string }
> = {
  morning: { start: "09:00", end: "10:00" },
  afternoon: { start: "15:00", end: "16:00" },
  evening: { start: "19:00", end: "20:00" },
};

/** Monday-first order used by the weekday picker and the generator. */
export const WEEKDAY_OPTIONS = [
  { value: "1", label: "Monday", short: "Mon" },
  { value: "2", label: "Tuesday", short: "Tue" },
  { value: "3", label: "Wednesday", short: "Wed" },
  { value: "4", label: "Thursday", short: "Thu" },
  { value: "5", label: "Friday", short: "Fri" },
  { value: "6", label: "Saturday", short: "Sat" },
  { value: "0", label: "Sunday", short: "Sun" },
] as const;

export const WEEKDAY_VALUES = ["0", "1", "2", "3", "4", "5", "6"] as const;

export const WEEKDAY_LABELS: Record<number, string> = {
  0: "Sunday",
  1: "Monday",
  2: "Tuesday",
  3: "Wednesday",
  4: "Thursday",
  5: "Friday",
  6: "Saturday",
};

export const WEEKDAY_SHORT_LABELS: Record<number, string> = {
  0: "Sun",
  1: "Mon",
  2: "Tue",
  3: "Wed",
  4: "Thu",
  5: "Fri",
  6: "Sat",
};

export const WEEKDAY_SORT_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

/* ------------------------------- Plain types ------------------------------ */

export type PlanSession = {
  dayOfWeek: number;
  period: TrainingPeriod;
  startTime: string;
  endTime: string;
  activity: string;
  durationMinutes: number;
  facilityId: string | null;
  facilityName: string | null;
  facilityType: string | null;
};

export type PlanWeek = {
  week: number;
  focus: string;
  sessions: PlanSession[];
};

export type PlanClassRecommendation = {
  id: string;
  title: string;
  sportType: string;
  difficulty: string;
  trainerName: string | null;
  trainerSpecialization: string | null;
  nextSession: string | null;
  seatsLeft: number;
  fee: number;
  reason: string;
};

export type PlanTrainerRecommendation = {
  name: string;
  specialization: string | null;
  classId: string;
  className: string;
  reason: string;
};

export type TrainingPlanSummary = {
  goalLabel: string;
  levelLabel: string;
  bmi: number;
  bmiCategory: string;
  weeklySessions: number;
  monthlySessions: number;
  sessionMinutes: number;
  timeframeWeeks: number;
  blocks: number;
  intensity: string;
  focus: string[];
  preferredPeriodLabels: string[];
  notes: string[];
};

export type TrainingPlanContent = {
  version: 1;
  summary: TrainingPlanSummary;
  weeks: PlanWeek[];
  classes: PlanClassRecommendation[];
  trainers: PlanTrainerRecommendation[];
};

export type TrainingPlanSnapshot = {
  id: string;
  createdAt: string;
  content: TrainingPlanContent;
};

/* --------------------------- Profile helpers ------------------------------ */

/** Whole years between a date-of-birth string and today ("" when unusable). */
export function calculateAge(
  dateOfBirth: string | null | undefined,
  now = new Date(),
): string {
  if (!dateOfBirth) return "";
  const dob = new Date(dateOfBirth);
  if (Number.isNaN(dob.getTime())) return "";

  let age = now.getFullYear() - dob.getFullYear();
  const monthDiff = now.getMonth() - dob.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < dob.getDate())) {
    age -= 1;
  }
  return age >= 13 && age <= 100 ? String(age) : "";
}

/**
 * yyyy-MM-dd of the next occurrence of a weekday, `weekOffset` weeks ahead.
 * Uses today in the centre timezone so facility links open the right date.
 */
export function nextDateForWeekday(dayOfWeek: number, weekOffset = 0): string {
  const [year, month, day] = localDatePart(new Date()).split("-").map(Number);
  const base = new Date(Date.UTC(year, month - 1, day, 12));
  const diff = (dayOfWeek - base.getUTCDay() + 7) % 7;
  base.setUTCDate(base.getUTCDate() + diff + weekOffset * 7);

  const pad = (value: number) => String(value).padStart(2, "0");
  return `${base.getUTCFullYear()}-${pad(base.getUTCMonth() + 1)}-${pad(base.getUTCDate())}`;
}

/** Best-effort mapping from the free-text fitness goal to a plan goal. */
export function inferTrainingGoal(text: string | null | undefined): TrainingGoal {
  const value = (text ?? "").toLowerCase();
  if (/flex|yoga|pilates|stretch|mobility/.test(value)) return "improve_flexibility";
  if (/endurance|stamina|run|cardio|swim/.test(value)) return "improve_endurance";
  if (/muscle|strength|bulk|power/.test(value)) return "build_muscle";
  if (/weight|fat|slim|loss/.test(value)) return "weight_loss";
  if (/badminton|tennis|basketball|futsal|squash|volleyball|sport/.test(value)) {
    return "sport_performance";
  }
  return "general_fitness";
}
