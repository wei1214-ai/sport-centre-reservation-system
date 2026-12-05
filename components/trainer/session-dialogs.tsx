"use client";

import * as React from "react";
import { Controller, useForm } from "react-hook-form";
import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";
import { CalendarPlus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, NativeSelect } from "@/components/ui/form-fields";
import { MonthCalendar } from "@/components/ui/month-calendar";
import { SubmitButton } from "@/components/ui/submit-button";
import { ConfirmDialog } from "@/components/ui/tabs-dialog";
import { createSessionBatchAction } from "@/lib/trainer-actions";
import { useRefresh } from "@/lib/use-refresh";
import { SCHEDULE_BATCH_SIZE } from "@/lib/constants";
import { sessionBatchFormSchema } from "@/lib/validators";
import { localDatePart } from "@/lib/format";
import {
  buildWeeklyDates,
  formatScheduleDate,
  parseCalendarDate,
} from "@/lib/schedule";
import { cn, formatPrice } from "@/lib/utils";

type ClassOption = {
  id: string;
  title: string;
  status: string;
  /** Monthly class fee, shown instead of the facility's hourly rate. */
  monthlyFee?: number;
};
type FacilityOption = {
  id: string;
  name: string;
  capacity: number | null;
  hourlyRate: number;
};

type BatchFormValues = {
  classId: string;
  facilityId: string;
  mode: "weekly" | "calendar";
  startDate: string;
  weekdays: number[];
  dates: string[];
  startTime: string;
  endTime: string;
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

type SessionDialogProps = {
  mode: "create";
  classes: ClassOption[];
  /** Available facilities (status = available). The trainer picks one to book. */
  facilities: FacilityOption[];
  defaultClassId?: string;
  defaultFacilityId?: string;
  triggerLabel: string;
  triggerVariant?: "brand" | "outline" | "subtle" | "ghost";
  triggerSize?: "sm" | "md" | "lg";
};

export function SessionDialog(props: SessionDialogProps) {
  return <CreateSessionsDialog {...props} />;
}

/* --------------------------- Create (batch) ------------------------------ */

function CreateSessionsDialog({
  classes,
  facilities,
  defaultClassId,
  defaultFacilityId,
  triggerLabel,
  triggerVariant = "brand",
  triggerSize = "md",
}: SessionDialogProps) {
  const { isRefreshing, refresh } = useRefresh();
  const [open, setOpen] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = React.useState(false);

  const initialClassId = defaultClassId ?? classes[0]?.id ?? "";
  const today = localDatePart(new Date());
  const todayWeekday = parseCalendarDate(today)?.getUTCDay() ?? 1;

  const form = useForm<BatchFormValues>({
    resolver: standardSchemaResolver(sessionBatchFormSchema),
    defaultValues: {
      classId: initialClassId,
      facilityId: defaultFacilityId ?? facilities[0]?.id ?? "",
      mode: "weekly",
      startDate: today,
      weekdays: [todayWeekday],
      dates: [],
      startTime: "18:00",
      endTime: "19:30",
    },
  });

  const mode = form.watch("mode");
  const classId = form.watch("classId");
  const selectedClass = classes.find((c) => c.id === classId);
  const startDate = form.watch("startDate");
  const weekdays = form.watch("weekdays");
  const dates = form.watch("dates");
  const startTime = form.watch("startTime");
  const endTime = form.watch("endTime");
  const selectedFacility = facilities.find((f) => f.id === form.watch("facilityId"));

  // Exactly SCHEDULE_BATCH_SIZE dates, always shown in full below.
  const scheduleDates = React.useMemo(
    () =>
      mode === "weekly"
        ? buildWeeklyDates(startDate, weekdays, SCHEDULE_BATCH_SIZE)
        : [...new Set(dates)].sort(),
    [mode, startDate, weekdays, dates],
  );

  const toggleWeekday = (day: number) => {
    const current = form.getValues("weekdays");
    const next = current.includes(day)
      ? current.filter((value) => value !== day)
      : [...current, day];
    form.setValue("weekdays", next, { shouldValidate: form.formState.isSubmitted });
  };

  // Step 1: validate the form, then ask the user to confirm before creating.
  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    if (scheduleDates.length !== SCHEDULE_BATCH_SIZE) {
      setServerError(
        values.mode === "weekly"
          ? "Pick at least one weekday so 4 sessions can be scheduled."
          : `Pick exactly ${SCHEDULE_BATCH_SIZE} dates.`,
      );
      return;
    }
    if (values.endTime <= values.startTime) {
      setServerError("End time must be after start time.");
      return;
    }
    setConfirmOpen(true);
  });

  // Step 2: create the sessions after the user confirms.
  const confirmCreate = async () => {
    setConfirmOpen(false);
    setServerError(null);
    const values = form.getValues();
    const res = await createSessionBatchAction({
      classId: values.classId,
      facilityId: values.facilityId,
      occurrences: scheduleDates.map((date) => ({
        date,
        startTime: values.startTime,
        endTime: values.endTime,
      })),
    });
    if (!res.ok) {
      setServerError(res.error);
      return;
    }
    toast.success(res.message ?? "Sessions scheduled");
    setOpen(false);
    form.setValue("dates", []);
    refresh();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setServerError(null);
      }}
    >
      <Button onClick={() => setOpen(true)} variant={triggerVariant} size={triggerSize}>
        <CalendarPlus className="size-4" />
        {triggerLabel}
      </Button>
      <DialogContent
        title="Schedule sessions"
        description={`Every batch creates exactly ${SCHEDULE_BATCH_SIZE} sessions at one fixed time. Repeat them weekly or pick the dates yourself.`}
      >
        <form onSubmit={onSubmit} className="grid gap-3.5" noValidate>
          {serverError ? (
            <p className="rounded-2xl bg-danger-soft px-3.5 py-3 text-[0.8rem] text-danger">
              {serverError}
            </p>
          ) : null}

          <Field
            label="Class"
            required
            hint={
              selectedClass?.monthlyFee !== undefined
                ? `${formatPrice(selectedClass.monthlyFee)}/month`
                : undefined
            }
            error={form.formState.errors.classId?.message}
          >
            <Controller
              control={form.control}
              name="classId"
              render={({ field }) => (
                <NativeSelect
                  name={field.name}
                  ref={field.ref}
                  value={field.value}
                  onBlur={field.onBlur}
                  onChange={(event) => field.onChange(event)}
                >
                  {classes
                    .filter((c) => c.status === "active")
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                </NativeSelect>
              )}
            />
          </Field>

          <Field
            label="Facility"
            required
            hint={
              selectedFacility
                ? `seats ${selectedFacility.capacity ?? "—"}`
                : "Choose the venue to book for every session"
            }
            error={form.formState.errors.facilityId?.message}
          >
            <NativeSelect {...form.register("facilityId")}>
              {facilities.map((facility) => (
                <option key={facility.id} value={facility.id}>
                  {facility.name}
                </option>
              ))}
            </NativeSelect>
          </Field>

          <div className="grid gap-2">
            <span className="eyebrow">Schedule by</span>
            <div
              className="grid grid-cols-2 gap-1 rounded-full bg-[#eeece6] p-1"
              role="radiogroup"
              aria-label="Scheduling mode"
            >
              {(
                [
                  { value: "weekly", label: "Every week" },
                  { value: "calendar", label: "Pick dates" },
                ] as const
              ).map((option) => {
                const active = mode === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() =>
                      form.setValue("mode", option.value, {
                        shouldValidate: form.formState.isSubmitted,
                      })
                    }
                    className={cn(
                      "rounded-full px-3 py-2 text-[0.8rem] font-medium transition-all",
                      active
                        ? "bg-ink text-white shadow-[0_6px_18px_rgba(12,12,13,0.16)]"
                        : "text-subtle hover:text-ink",
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          {mode === "weekly" ? (
            <>
              <div className="grid gap-2">
                <span className="text-[0.8rem] font-medium text-ink">
                  Repeat on<span className="ml-0.5 text-danger">*</span>
                </span>
                <div className="grid grid-cols-7 gap-1">
                  {WEEKDAY_PICK_ORDER.map((day) => {
                    const active = weekdays.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleWeekday(day)}
                        className={cn(
                          "rounded-full py-2 text-[0.72rem] font-medium transition-colors",
                          active
                            ? "bg-ink text-white"
                            : "bg-[#eeece6] text-subtle hover:text-ink",
                        )}
                      >
                        {WEEKDAY_LABELS[day]}
                      </button>
                    );
                  })}
                </div>
                {form.formState.errors.weekdays?.message ? (
                  <p className="text-[0.72rem] font-medium text-danger">
                    {form.formState.errors.weekdays.message}
                  </p>
                ) : null}
              </div>

              <Field
                label="Starting from"
                required
                error={form.formState.errors.startDate?.message}
              >
                <Controller
                  control={form.control}
                  name="startDate"
                  render={({ field }) => (
                    <DatePicker
                      id="session-start-date"
                      value={field.value}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      min={today}
                      data-error={!!form.formState.errors.startDate}
                    />
                  )}
                />
              </Field>
            </>
          ) : (
            <div className="grid gap-2">
              <MonthCalendar
                value={dates}
                onChange={(next) =>
                  form.setValue("dates", next, {
                    shouldValidate: form.formState.isSubmitted,
                  })
                }
                min={today}
                max={SCHEDULE_BATCH_SIZE}
              />
              {form.formState.errors.dates?.message ? (
                <p className="text-[0.72rem] font-medium text-danger">
                  {form.formState.errors.dates.message}
                </p>
              ) : null}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Start time"
              required
              error={form.formState.errors.startTime?.message}
            >
              <Input
                type="time"
                data-error={!!form.formState.errors.startTime}
                {...form.register("startTime")}
              />
            </Field>
            <Field
              label="End time"
              required
              error={form.formState.errors.endTime?.message}
            >
              <Input
                type="time"
                data-error={!!form.formState.errors.endTime}
                {...form.register("endTime")}
              />
            </Field>
          </div>

          <div className="grid gap-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="eyebrow">Sessions</span>
              <span className="text-[0.72rem] text-subtle">
                {scheduleDates.length} of {SCHEDULE_BATCH_SIZE}
              </span>
            </div>
            {scheduleDates.length ? (
              <div className="max-h-64 divide-y divide-line overflow-y-auto rounded-[1.2rem] border border-line bg-surface">
                {scheduleDates.map((date) => (
                  <div
                    key={date}
                    className="flex items-center justify-between gap-3 px-3.5 py-2"
                  >
                    <span className="shrink-0 text-[0.78rem] font-medium text-ink">
                      {formatScheduleDate(date)}
                    </span>
                    <span className="text-[0.78rem] text-subtle">
                      {startTime} – {endTime}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="rounded-2xl bg-white/60 px-3.5 py-3 text-[0.78rem] text-subtle">
                {mode === "weekly"
                  ? `Pick at least one weekday to see all ${SCHEDULE_BATCH_SIZE} sessions.`
                  : `Pick exactly ${SCHEDULE_BATCH_SIZE} dates to see every session.`}
              </p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <SubmitButton
              pendingLabel="Booking facilities…"
              pending={form.formState.isSubmitting || isRefreshing}
            >
              Review & create
            </SubmitButton>
          </div>
        </form>
      </DialogContent>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Confirm these sessions?"
        description={`${scheduleDates.length} sessions, ${startTime}–${endTime}. Once created they cannot be changed.`}
        confirmLabel="Confirm & create"
        onConfirm={confirmCreate}
      />
    </Dialog>
  );
}