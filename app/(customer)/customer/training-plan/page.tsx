import { Sparkles } from "lucide-react";

import { TrainingPlanGenerator } from "@/components/customer/training-plan-generator";
import { TrainingPlanView } from "@/components/customer/training-plan-view";
import { EmptyState, PageHeader, Pill } from "@/components/ui/primitives";
import { requireRole } from "@/lib/auth";
import { getCustomerFitnessProfile } from "@/lib/customer";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getLatestTrainingPlan } from "@/lib/training-plan";
import { buildTrainingPlanDefaults } from "@/lib/training-plan-schema";

export const metadata = { title: "Training plan" };

/**
 * F2.1.1.5–8 — the customer's Personalised Sport Training Plan Generator.
 * Uses the profile + fitness record to pre-fill the form, then shows the
 * latest stored plan with facility, class and trainer recommendations.
 */
export default async function TrainingPlanPage() {
  const profile = await requireRole("customer");
  const supabase = await createSupabaseServerClient();

  const [fitness, plan] = await Promise.all([
    getCustomerFitnessProfile(profile.id),
    getLatestTrainingPlan(supabase, profile.id),
  ]);

  const initial = buildTrainingPlanDefaults(profile, fitness);

  return (
    <div className="grid gap-7">
      <PageHeader
        title="Personalised training plan"
        subtitle="Turn your profile, goals and preferred training times into a realistic month of exercise, with facilities, classes and trainers picked for you."
        slot={
          <Pill tone="brandSoft">
            <Sparkles className="mr-1 inline size-3.5" />
            Auto-generated
          </Pill>
        }
      />

      <TrainingPlanGenerator
        initial={initial}
        hasPlan={Boolean(plan)}
        ageLocked={initial.age !== ""}
      />

      {plan ? (
        <TrainingPlanView plan={plan} />
      ) : (
        <EmptyState
          icon={<Sparkles className="size-6" />}
          title="Your plan will appear here"
          description="Fill in the form above and generate your first plan. You can regenerate it whenever your goal or schedule changes."
        />
      )}
    </div>
  );
}
