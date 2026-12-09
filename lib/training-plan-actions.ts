"use server";

import { revalidatePath } from "next/cache";

import { failure, success, type ActionResult } from "@/lib/action-result";
import { requireRole } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { buildTrainingPlan } from "@/lib/training-plan";
import { calculateAge } from "@/lib/training-plan-config";
import {
  trainingPlanSchema,
  type TrainingPlanFormValues,
} from "@/lib/training-plan-schema";
import { zodFieldErrors } from "@/lib/validators";
import type { Json } from "@/types/database";

function friendlyTrainingPlanDb(error: { message: string; code?: string }) {
  const message = error.message ?? "";
  if (
    error.code === "PGRST204" ||
    /could not find the table|schema cache|does not exist/i.test(message)
  ) {
    return "Training plans are not set up yet. Apply supabase/migrations/20261209_training_plans.sql in Supabase, then try again.";
  }
  if (error.code === "23503") {
    return "Your customer profile could not be found. Please sign in again.";
  }
  console.error("[training-plan] save failed:", message);
  return "The training plan could not be saved. Please try again.";
}

/**
 * F2.1.1.5–8 — builds and stores a personalised plan.
 *
 * The signed-in customer id always comes from requireRole, never from the
 * client. The plan is stored in the existing training_plans table; the JSON
 * payload keeps all generated detail without adding new tables.
 */
export async function generateTrainingPlanAction(
  input: TrainingPlanFormValues,
): Promise<ActionResult> {
  const profile = await requireRole("customer");

  const parsed = trainingPlanSchema.safeParse(input);
  if (!parsed.success) {
    return failure("Check the highlighted fields.", zodFieldErrors(parsed.error));
  }

  // Age is derived from the profile's date of birth. When it is usable, the
  // server's value wins so a forged request can never submit a different age.
  const profileAge = calculateAge(profile.date_of_birth);
  const values: TrainingPlanFormValues = profileAge
    ? { ...parsed.data, age: profileAge }
    : parsed.data;

  const supabase = await createSupabaseServerClient();

  let content;
  try {
    content = await buildTrainingPlan(supabase, profile.id, values);
  } catch (error) {
    console.error("[training-plan] generation failed:", error);
    return failure(
      "Your plan could not be generated right now. Please try again in a moment.",
    );
  }

  const { error } = await supabase
    .schema("public")
    .from("training_plans")
    .insert({
      customer_id: profile.id,
      age: Number(values.age),
      gender: values.gender,
      height_cm: Number(values.heightCm),
      weight_kg: Number(values.weightKg),
      fitness_level: values.fitnessLevel,
      fitness_goal: values.fitnessGoal,
      timeframe_weeks: Number(values.timeframeWeeks),
      plan_content: content as unknown as Json,
    });

  if (error) return failure(friendlyTrainingPlanDb(error));

  revalidatePath("/customer/training-plan");
  revalidatePath("/customer");
  return success("Your personalised training plan is ready");
}
