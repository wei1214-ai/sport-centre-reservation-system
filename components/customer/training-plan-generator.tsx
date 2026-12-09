"use client";

import * as React from "react";
import Link from "next/link";
import { Controller, useForm } from "react-hook-form";
import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";

import {
  Field,
  Input,
  NativeSelect,
  Textarea,
} from "@/components/ui/form-fields";
import { Pill } from "@/components/ui/primitives";
import { SubmitButton } from "@/components/ui/submit-button";
import { FITNESS_LEVELS, GENDERS } from "@/lib/constants";
import { generateTrainingPlanAction } from "@/lib/training-plan-actions";
import {
  TRAINING_GOALS,
  TRAINING_GOAL_LABELS,
  TRAINING_PERIODS,
  TRAINING_PERIOD_LABELS,
  WEEKDAY_OPTIONS,
} from "@/lib/training-plan-config";
import {
  trainingPlanSchema,
  type TrainingPlanFormValues,
} from "@/lib/training-plan-schema";
import { useRefresh } from "@/lib/use-refresh";
import { cn } from "@/lib/utils";

const LEVEL_LABELS: Record<(typeof FITNESS_LEVELS)[number], string> = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
};

const PERIOD_HINTS: Record<(typeof TRAINING_PERIODS)[number], string> = {
  morning: "Before noon",
  afternoon: "Noon to 5 pm",
  evening: "After 5 pm",
};

function ChoiceChip({
  checked,
  onChange,
  onBlur,
  children,
}: {
  checked: boolean;
  onChange: () => void;
  onBlur?: () => void;
  children: React.ReactNode;
}) {
  return (
    <label
      className={cn(
        "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-[0.78rem] font-medium transition-colors",
        checked
          ? "border-ink bg-ink text-white"
          : "border-line bg-white/70 text-subtle hover:border-ink/15 hover:bg-white hover:text-ink",
      )}
    >
      <input
        type="checkbox"
        className="sr-only"
        checked={checked}
        onChange={onChange}
        onBlur={onBlur}
      />
      {children}
    </label>
  );
}

export function TrainingPlanGenerator({
  initial,
  hasPlan,
  ageLocked,
}: {
  initial: TrainingPlanFormValues;
  hasPlan: boolean;
  /** True when the profile date of birth supplied the age. */
  ageLocked: boolean;
}) {
  const { isRefreshing, refresh } = useRefresh();
  const [serverError, setServerError] = React.useState<string | null>(null);

  const form = useForm<TrainingPlanFormValues>({
    resolver: standardSchemaResolver(trainingPlanSchema),
    defaultValues: initial,
    mode: "onSubmit",
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    const res = await generateTrainingPlanAction(values);

    if (!res.ok) {
      setServerError(res.error);
      if (res.fieldErrors) {
        for (const [key, message] of Object.entries(res.fieldErrors)) {
          form.setError(key as keyof TrainingPlanFormValues, { message });
        }
      }
      toast.error(res.error);
      return;
    }

    toast.success(res.message ?? "Your training plan is ready");
    refresh();
  });

  const pending = form.formState.isSubmitting || isRefreshing;

  return (
    <section className="surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h2 className="section-title">Build your plan</h2>
          <p className="mt-1 text-[0.83rem] leading-relaxed text-subtle">
            We use your age, body details, fitness level, goal and preferred
            training times to build a realistic month of exercise. Your profile
            details are filled in already — adjust anything before generating.
            Your age stays in sync with the date of birth in your profile.
          </p>
        </div>
        <Pill tone="brandSoft">
          <Sparkles className="mr-1 inline size-3.5" />
          {hasPlan ? "Regenerate" : "New plan"}
        </Pill>
      </div>

      {serverError ? (
        <p className="mt-4 rounded-2xl bg-danger-soft px-3.5 py-3 text-[0.8rem] text-danger">
          {serverError}
        </p>
      ) : null}

      <form onSubmit={onSubmit} className="mt-4 grid gap-4" noValidate>
        <div className="grid items-start gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          <Field
            label="Age"
            required
            hint={
              ageLocked ? (
                <>
                  Calculated from the date of birth in your profile.{" "}
                  <Link
                    href="/customer/profile"
                    className="underline underline-offset-2 transition-colors hover:text-ink"
                  >
                    Update in profile
                  </Link>
                </>
              ) : (
                <>
                  Add your date of birth in{" "}
                  <Link
                    href="/customer/profile"
                    className="underline underline-offset-2 transition-colors hover:text-ink"
                  >
                    My profile
                  </Link>{" "}
                  to calculate this automatically.
                </>
              )
            }
            error={form.formState.errors.age?.message}
          >
            <Input
              type={ageLocked ? "text" : "number"}
              inputMode="numeric"
              min={13}
              max={100}
              placeholder="e.g. 24"
              readOnly={ageLocked}
              aria-readonly={ageLocked || undefined}
              className={
                ageLocked
                  ? "cursor-not-allowed bg-page/70 text-subtle focus:border-line"
                  : undefined
              }
              data-error={!!form.formState.errors.age}
              {...form.register("age")}
            />
          </Field>

          <Field label="Gender" required error={form.formState.errors.gender?.message}>
            <NativeSelect
              data-error={!!form.formState.errors.gender}
              {...form.register("gender")}
            >
              <option value="">Select gender</option>
              {GENDERS.map((gender) => (
                <option key={gender} value={gender}>
                  {gender}
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field
            label="Fitness level"
            required
            error={form.formState.errors.fitnessLevel?.message}
          >
            <NativeSelect
              data-error={!!form.formState.errors.fitnessLevel}
              {...form.register("fitnessLevel")}
            >
              <option value="">Select your level</option>
              {FITNESS_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {LEVEL_LABELS[level]}
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field
            label="Height (cm)"
            required
            error={form.formState.errors.heightCm?.message}
          >
            <Input
              type="number"
              inputMode="decimal"
              min={100}
              max={250}
              step="0.1"
              placeholder="e.g. 172"
              data-error={!!form.formState.errors.heightCm}
              {...form.register("heightCm")}
            />
          </Field>

          <Field
            label="Weight (kg)"
            required
            error={form.formState.errors.weightKg?.message}
          >
            <Input
              type="number"
              inputMode="decimal"
              min={30}
              max={300}
              step="0.1"
              placeholder="e.g. 68"
              data-error={!!form.formState.errors.weightKg}
              {...form.register("weightKg")}
            />
          </Field>

          <Field
            label="Target timeframe (weeks)"
            required
            hint="2–52 weeks. Plans show a 4-week block."
            error={form.formState.errors.timeframeWeeks?.message}
          >
            <Input
              type="number"
              inputMode="numeric"
              min={2}
              max={52}
              placeholder="e.g. 8"
              data-error={!!form.formState.errors.timeframeWeeks}
              {...form.register("timeframeWeeks")}
            />
          </Field>

          <Field
            label="Fitness goal"
            required
            className="sm:col-span-2 lg:col-span-3"
            error={form.formState.errors.fitnessGoal?.message}
          >
            <NativeSelect
              data-error={!!form.formState.errors.fitnessGoal}
              {...form.register("fitnessGoal")}
            >
              {TRAINING_GOALS.map((goal) => (
                <option key={goal} value={goal}>
                  {TRAINING_GOAL_LABELS[goal]}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>

        <div className="grid items-start gap-3.5 rounded-2xl border border-line bg-page/50 p-3.5 sm:grid-cols-2">
          <Field
            label="Preferred time of day"
            required
            error={form.formState.errors.preferredPeriods?.message}
          >
            <Controller
              control={form.control}
              name="preferredPeriods"
              render={({ field }) => (
                <div className="flex flex-wrap gap-2">
                  {TRAINING_PERIODS.map((period) => {
                    const checked = field.value.includes(period);
                    return (
                      <ChoiceChip
                        key={period}
                        checked={checked}
                        onBlur={field.onBlur}
                        onChange={() =>
                          field.onChange(
                            checked
                              ? field.value.filter((value) => value !== period)
                              : [...field.value, period],
                          )
                        }
                      >
                        {TRAINING_PERIOD_LABELS[period]}
                        <span className="font-normal opacity-70">
                          · {PERIOD_HINTS[period]}
                        </span>
                      </ChoiceChip>
                    );
                  })}
                </div>
              )}
            />
          </Field>

          <Field
            label="Preferred days"
            required
            error={form.formState.errors.preferredDays?.message}
          >
            <Controller
              control={form.control}
              name="preferredDays"
              render={({ field }) => (
                <div className="flex flex-wrap gap-2">
                  {WEEKDAY_OPTIONS.map((day) => {
                    const checked = field.value.includes(day.value);
                    return (
                      <ChoiceChip
                        key={day.value}
                        checked={checked}
                        onBlur={field.onBlur}
                        onChange={() =>
                          field.onChange(
                            checked
                              ? field.value.filter((value) => value !== day.value)
                              : [...field.value, day.value],
                          )
                        }
                      >
                        {day.short}
                      </ChoiceChip>
                    );
                  })}
                </div>
              )}
            />
          </Field>
        </div>

        <Field
          label="Anything else we should know?"
          hint="Optional. Medical conditions, injuries or a preference we should respect."
          error={form.formState.errors.notes?.message}
        >
          <Textarea
            placeholder="e.g. I have a old knee injury and prefer low-impact sessions."
            maxLength={300}
            data-error={!!form.formState.errors.notes}
            {...form.register("notes")}
          />
        </Field>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[0.73rem] leading-relaxed text-subtle">
            Your plan is a guide, not medical advice. Stop if you feel pain.
          </p>
          <SubmitButton pending={pending} pendingLabel="Building your plan…">
            <Sparkles className="size-4" />
            {hasPlan ? "Regenerate plan" : "Generate my plan"}
          </SubmitButton>
        </div>
      </form>
    </section>
  );
}
