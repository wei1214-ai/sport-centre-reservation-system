import { z } from "zod";

import { FITNESS_LEVELS, GENDERS } from "@/lib/constants";
import {
  TRAINING_GOALS,
  TRAINING_PERIODS,
  WEEKDAY_VALUES,
  calculateAge,
  inferTrainingGoal,
} from "@/lib/training-plan-config";

/**
 * Validation for the personalised training plan generator.
 *
 * Numeric values are kept as strings (like the other customer forms) so the
 * browser inputs stay simple; the Server Action converts them after the schema
 * has accepted them. Every rule has a human-readable message shown under the
 * field.
 */

function numberText(min: number, max: number, label: string, whole = false) {
  return z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .refine((value) => Number.isFinite(Number(value)), `${label} must be a number`)
    .refine(
      (value) => !whole || Number.isInteger(Number(value)),
      `${label} must be a whole number`,
    )
    .refine(
      (value) => Number(value) >= min && Number(value) <= max,
      `${label} must be between ${min} and ${max}`,
    );
}

/** Positive measurement strictly below `maxExclusive` (height <300, weight <500). */
function positiveUnder(label: string, maxExclusive: number) {
  return z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .refine(
      (value) => Number.isFinite(Number(value)) && Number(value) > 0 && Number(value) < maxExclusive,
      `${label} must be greater than 0 and less than ${maxExclusive}`,
    );
}

export const trainingPlanSchema = z
  .object({
    age: numberText(1, 120, "Age", true),
    gender: z.enum(GENDERS).or(z.literal("")),
    heightCm: positiveUnder("Height (cm)", 300),
    weightKg: positiveUnder("Weight (kg)", 500),
    fitnessLevel: z.enum(FITNESS_LEVELS).or(z.literal("")),
    fitnessGoal: z.enum(TRAINING_GOALS, "Choose a fitness goal"),
    timeframeWeeks: numberText(2, 52, "Target timeframe", true),
    preferredPeriods: z
      .array(z.enum(TRAINING_PERIODS), "Choose at least one preferred time of day")
      .min(1, "Pick at least one preferred time of day")
      .max(3, "Pick at most 3 preferred times of day"),
    preferredDays: z
      .array(z.enum(WEEKDAY_VALUES), "Choose at least one preferred day")
      .min(1, "Pick at least one preferred day")
      .max(7, "Pick at most 7 preferred days"),
    notes: z
      .string()
      .trim()
      .max(300, "Notes must not exceed 300 characters")
      .optional()
      .or(z.literal("")),
  })
  .superRefine((value, ctx) => {
    if (new Set(value.preferredPeriods).size !== value.preferredPeriods.length) {
      ctx.addIssue({
        code: "custom",
        path: ["preferredPeriods"],
        message: "Pick each time of day only once",
      });
    }
    if (new Set(value.preferredDays).size !== value.preferredDays.length) {
      ctx.addIssue({
        code: "custom",
        path: ["preferredDays"],
        message: "Pick each day only once",
      });
    }
    if (!value.gender) {
      ctx.addIssue({
        code: "custom",
        path: ["gender"],
        message: "Select a gender",
      });
    }
    if (!value.fitnessLevel) {
      ctx.addIssue({
        code: "custom",
        path: ["fitnessLevel"],
        message: "Select your fitness level",
      });
    }
  });

export type TrainingPlanFormValues = z.infer<typeof trainingPlanSchema>;

type ProfileDefaults = {
  gender: string | null;
  date_of_birth: string | null;
};

type FitnessDefaults = {
  height_cm: number | null;
  weight_kg: number | null;
  fitness_level: string | null;
  fitness_goals: string | null;
} | null;

/** Pre-fills the generator from the customer's profile and fitness record. */
export function buildTrainingPlanDefaults(
  profile: ProfileDefaults,
  fitness: FitnessDefaults,
): TrainingPlanFormValues {
  const gender =
    profile.gender === "Male" || profile.gender === "Female" ? profile.gender : "";
  const level =
    fitness?.fitness_level === "beginner" ||
    fitness?.fitness_level === "intermediate" ||
    fitness?.fitness_level === "advanced"
      ? fitness.fitness_level
      : "";

  return {
    age: calculateAge(profile.date_of_birth),
    gender,
    heightCm: fitness?.height_cm != null ? String(fitness.height_cm) : "",
    weightKg: fitness?.weight_kg != null ? String(fitness.weight_kg) : "",
    fitnessLevel: level,
    fitnessGoal: inferTrainingGoal(fitness?.fitness_goals),
    timeframeWeeks: "8",
    preferredPeriods: ["evening"],
    preferredDays: ["1", "3", "5"],
    notes: "",
  };
}
