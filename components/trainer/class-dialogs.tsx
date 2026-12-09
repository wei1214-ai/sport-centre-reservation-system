"use client";

import * as React from "react";
import { useForm } from "react-hook-form";
import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";
import { Plus, Pencil } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Textarea, NativeSelect } from "@/components/ui/form-fields";
import { SubmitButton } from "@/components/ui/submit-button";
import { CLASS_DIFFICULTIES, CLASS_STATUSES, SCHEDULE_BATCH_SIZE, SPORT_TYPES } from "@/lib/constants";
import { localDatePart, perSessionPrice } from "@/lib/format";
import { useRefresh } from "@/lib/use-refresh";
import { buildWeeklyDates, formatScheduleDate, parseCalendarDate } from "@/lib/schedule";
import { cn, formatPrice } from "@/lib/utils";
import { createClassWithSessionsAction, updateClassAction } from "@/lib/trainer-actions";
import { classSchema } from "@/lib/validators";

export type ClassFormValues = {
  title: string;
  sportType: (typeof SPORT_TYPES)[number];
  description: string;
  /** Free-text answers the inquiry assistant may use (equipment, policies…). */
  faqNotes: string;
  difficulty: (typeof CLASS_DIFFICULTIES)[number];
  capacity: number;
  /** Monthly class fee in RM, set by the trainer. */
  fee: number;
  sessionsPerMonth: number;
  status: (typeof CLASS_STATUSES)[number];
};

export type ClassFacilityOption = {
  id: string;
  name: string;
  capacity: number | null;
};

const WEEKDAY_LABELS: Record<number, string> = {
  0: "Sun",
  1: "Mon",
  2: "Tue",
  3: "Wed",
  4: "Thu",
  5: "Fri",
  6: "Sat",
};
/** Monday-first, matching the calendar column order. */
const WEEKDAY_PICK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

export function ClassDialog({
  mode,
  existing,
  facilities = [],
  triggerLabel,
  triggerVariant = "brand",
  triggerSize = "md",
}: {
  mode: "create" | "edit";
  existing?: ClassFormValues & { id: string };
  /** Available venues; required in create mode so the first sessions can book one. */
  facilities?: ClassFacilityOption[];
  triggerLabel: string;
  triggerVariant?: "brand" | "outline" | "subtle";
  triggerSize?: "sm" | "md" | "lg";
}) {
  const { isRefreshing, refresh } = useRefresh();
  const [open, setOpen] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);

  // First-session scheduling (create mode only): one venue, one weekday, one time.
  const today = localDatePart(new Date());
  const [facilityId, setFacilityId] = React.useState(facilities[0]?.id ?? "");
  const [weekday, setWeekday] = React.useState<number | null>(
    parseCalendarDate(today)?.getUTCDay() ?? 1,
  );
  const [startDate, setStartDate] = React.useState(today);
  const [startTime, setStartTime] = React.useState("18:00");
  const [endTime, setEndTime] = React.useState("19:30");

  const scheduleDates = React.useMemo(
    () => buildWeeklyDates(startDate, weekday === null ? [] : [weekday], SCHEDULE_BATCH_SIZE),
    [startDate, weekday],
  );
  const selectedFacility = facilities.find((f) => f.id === facilityId);

  const form = useForm<ClassFormValues>({
    resolver: standardSchemaResolver(classSchema),
    defaultValues: existing
      ? {
          title: existing.title,
          sportType: existing.sportType,
          description: existing.description ?? "",
          faqNotes: existing.faqNotes ?? "",
          difficulty: existing.difficulty,
          capacity: existing.capacity,
          fee: existing.fee,
          sessionsPerMonth: existing.sessionsPerMonth ?? 8,
          status: existing.status,
        }
      : {
          title: "",
          sportType: "Badminton",
          description: "",
          faqNotes: "",
          difficulty: "beginner",
          capacity: 12,
          fee: 160,
          sessionsPerMonth: 8,
          status: "active",
        },
  });

  const watchedFee = form.watch("fee");
  const watchedTimes = form.watch("sessionsPerMonth");
  const perSession =
    typeof watchedFee === "number" && typeof watchedTimes === "number"
      ? perSessionPrice(watchedFee, watchedTimes)
      : 0;

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);

    if (mode === "create") {
      if (!facilityId) {
        setServerError("Choose a facility for the first sessions.");
        return;
      }
      if (scheduleDates.length !== SCHEDULE_BATCH_SIZE) {
        setServerError("Pick a weekday so 4 sessions can be scheduled.");
        return;
      }
      if (endTime <= startTime) {
        setServerError("End time must be after start time.");
        return;
      }
      if (
        selectedFacility?.capacity &&
        typeof values.capacity === "number" &&
        values.capacity > selectedFacility.capacity
      ) {
        setServerError(
          `This facility seats ${selectedFacility.capacity}. Lower the class capacity or pick a bigger facility.`,
        );
        return;
      }
    }

    const res =
      mode === "create"
        ? await createClassWithSessionsAction({
            ...values,
            facilityId,
            occurrences: scheduleDates.map((date) => ({ date, startTime, endTime })),
          })
        : await updateClassAction(existing!.id, values);
    if (!res.ok) {
      setServerError(res.error);
      if (res.fieldErrors) {
        for (const [key, msg] of Object.entries(res.fieldErrors)) {
          form.setError(key as keyof ClassFormValues, { message: msg });
        }
      }
      return;
    }
    toast.success(res.message ?? "Saved");
    setOpen(false);
    form.reset(values);
    refresh();
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setServerError(null);
      }}
    >
      <Button onClick={() => setOpen(true)} variant={triggerVariant} size={triggerSize}>
        {mode === "create" ? <Plus className="size-4" /> : <Pencil className="size-4" />}
        {triggerLabel}
      </Button>
      <DialogContent
        title={mode === "create" ? "New class" : `Edit · ${existing?.title}`}
        description={
          mode === "create"
            ? "Set the class details, venue and first sessions. Creating the class also books the facility for every session."
            : "Update the class details. Fees are monthly; the per-session price is derived automatically."
        }
      >
        <form onSubmit={onSubmit} className="grid gap-3.5" noValidate>
          {serverError ? (
            <p className="rounded-2xl bg-danger-soft px-3.5 py-3 text-[0.8rem] text-danger">
              {serverError}
            </p>
          ) : null}

          <Field label="Class title" required error={form.formState.errors.title?.message}>
            <Input
              placeholder="e.g. Beginner Badminton Class"
              data-error={!!form.formState.errors.title}
              {...form.register("title")}
            />
          </Field>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <Field label="Sport type" required error={form.formState.errors.sportType?.message}>
              <NativeSelect {...form.register("sportType")}>
                {SPORT_TYPES.map((sport) => (
                  <option key={sport} value={sport}>{sport}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Difficulty" required error={form.formState.errors.difficulty?.message}>
              <NativeSelect {...form.register("difficulty")}>
                {CLASS_DIFFICULTIES.map((level) => (
                  <option key={level} value={level}>
                    {level.charAt(0).toUpperCase() + level.slice(1)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field
              label="Capacity"
              required
              error={form.formState.errors.capacity?.message}
            >
              <Input
                type="number"
                min={1}
                data-error={!!form.formState.errors.capacity}
                {...form.register("capacity")}
              />
            </Field>
            <Field label="Status" error={form.formState.errors.status?.message}>
              <NativeSelect {...form.register("status")}>
                {CLASS_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {status.charAt(0).toUpperCase() + status.slice(1)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field
              label="Monthly fee (RM)"
              required
              hint={
                watchedTimes > 0
                  ? `≈ ${formatPrice(perSession)} per session`
                  : undefined
              }
              error={form.formState.errors.fee?.message}
            >
              <Input
                type="number"
                min={0}
                step={0.5}
                data-error={!!form.formState.errors.fee}
                {...form.register("fee")}
              />
            </Field>
            <Field
              label="Sessions per month"
              required
              hint={
                watchedFee > 0 && watchedTimes > 0
                  ? `${formatPrice(watchedFee)}/month · ${formatPrice(perSession)}/session`
                  : "e.g. 8 sessions per month"
              }
              error={form.formState.errors.sessionsPerMonth?.message}
            >
              <Input
                type="number"
                min={1}
                max={31}
                data-error={!!form.formState.errors.sessionsPerMonth}
                {...form.register("sessionsPerMonth")}
              />
            </Field>
            <Field
              label="Description"
              className="sm:col-span-2"
              error={form.formState.errors.description?.message}
            >
              <Textarea
                placeholder="What students will learn, what to bring…"
                {...form.register("description")}
              />
            </Field>
            <Field
              label="FAQ notes (used by the assistant)"
              className="sm:col-span-2"
              hint="Equipment, what to bring, cancellation or refund rules. Students' questions are answered from this text."
              error={form.formState.errors.faqNotes?.message}
            >
              <Textarea
                placeholder="e.g. Rackets and shuttles are provided. Cancel at least 24 hours before a session for a refund."
                {...form.register("faqNotes")}
              />
            </Field>
          </div>

          {mode === "create" ? (
            <div className="grid gap-3 border-t border-line pt-3">
              <p className="eyebrow">First sessions &amp; venue</p>
              <p className="text-[0.78rem] text-subtle">
                Creating this class also books the facility for {SCHEDULE_BATCH_SIZE} weekly
                sessions. If any session cannot be booked, the class is not created.
              </p>

              <Field
                label="Facility"
                required
                hint={
                  selectedFacility
                    ? `seats ${selectedFacility.capacity ?? "—"}`
                    : "Choose the venue to book for every session"
                }
              >
                <NativeSelect value={facilityId} onChange={(e) => setFacilityId(e.target.value)}>
                  {facilities.map((facility) => (
                    <option key={facility.id} value={facility.id}>
                      {facility.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>

              <div className="grid gap-2">
                <span className="text-[0.8rem] font-medium text-ink">
                  Repeat on<span className="ml-0.5 text-danger">*</span>
                </span>
                <div className="grid grid-cols-7 gap-1">
                  {WEEKDAY_PICK_ORDER.map((day) => (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={weekday === day}
                      onClick={() => setWeekday(weekday === day ? null : day)}
                      className={cn(
                        "rounded-full px-3 py-2 text-[0.72rem] font-medium transition-colors",
                        weekday === day
                          ? "bg-ink text-white"
                          : "text-subtle hover:text-ink border border-line bg-white/60",
                      )}
                    >
                      {WEEKDAY_LABELS[day]}
                    </button>
                  ))}
                </div>
              </div>

              <Field label="Starting from" required>
                <DatePicker
                  id="class-start-date"
                  value={startDate}
                  onChange={setStartDate}
                  min={today}
                />
              </Field>

              <div className="grid grid-cols-2 gap-3">
                <Field label="Start time" required>
                  <Input
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                  />
                </Field>
                <Field label="End time" required>
                  <Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
                </Field>
              </div>

              {scheduleDates.length ? (
                <div className="max-h-40 divide-y divide-line overflow-y-auto rounded-[1.2rem] border border-line bg-surface">
                  {scheduleDates.map((date) => (
                    <div
                      key={date}
                      className="flex items-center justify-between gap-3 px-3.5 py-2"
                    >
                      <span className="text-[0.78rem] text-subtle">
                        {formatScheduleDate(date)} · {startTime} – {endTime}
                      </span>
                      <span className="text-[0.78rem] font-medium text-ink">
                        {selectedFacility?.name ?? "—"}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <SubmitButton
              pendingLabel={mode === "create" ? "Creating & booking…" : "Saving…"}
              pending={form.formState.isSubmitting || isRefreshing}
            >
              {mode === "create" ? "Create class" : "Save changes"}
            </SubmitButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
