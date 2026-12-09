"use client";

import * as React from "react";
import { Ban, Check, Loader2, MoreHorizontal, Wrench } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, NativeSelect } from "@/components/ui/form-fields";
import { setFacilityStatusAction } from "@/lib/facility-actions";
import { combineLocalDateTime, localDatePart, localTimePart } from "@/lib/format";
import { useRefresh } from "@/lib/use-refresh";
import { cn } from "@/lib/utils";
import type { FacilityStatus } from "@/types/database";

/**
 * Admin control for the facility status.
 *
 * "Under maintenance" asks for the start/end date and time, which is stored in
 * the existing facility_maintenance table so the booking grid blocks those days
 * automatically and the facility reopens when the window ends. "Unavailable"
 * asks for a reason, which is shown to every role on the facility details and
 * card.
 */

const STATUS_OPTIONS: Array<{
  value: FacilityStatus;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    value: "available",
    label: "Available",
    hint: "Open for bookings and trainer sessions.",
    icon: Check,
  },
  {
    value: "maintenance",
    label: "Under maintenance",
    hint: "Temporarily closed between a start and end time.",
    icon: Wrench,
  },
  {
    value: "unavailable",
    label: "Unavailable",
    hint: "Not bookable for a specific reason.",
    icon: Ban,
  },
];

const UNAVAILABLE_REASONS = [
  "Scheduled renovation",
  "Equipment repair",
  "Private event",
  "Seasonal closure",
  "Staff shortage",
  "Others",
] as const;

function addDays(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return localDatePart(date);
}

/** ISO timestamp → yyyy-MM-dd in the centre timezone (for date inputs). */
function dateInput(value: string | null | undefined): string {
  return value ? localDatePart(value) : "";
}

/** ISO timestamp → HH:mm in the centre timezone (for time inputs). */
function timeInput(value: string | null | undefined): string {
  return value ? localTimePart(value) : "";
}

/** Default maintenance time: the current centre time, minute precision. */
function defaultTime(): string {
  return localTimePart(new Date());
}

/** yyyy-MM-dd → dd/mm/yyyy without timezone parsing. */
function formatDateInput(value: string): string {
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

export function FacilityStatusMenu({
  facilityId,
  status,
  unavailableReason,
  maintenance,
}: {
  facilityId: string;
  status: FacilityStatus;
  unavailableReason?: string | null;
  maintenance?: { start: string; end: string; reason: string | null } | null;
}) {
  const { isRefreshing, refresh } = useRefresh();
  const today = localDatePart(new Date());

  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);

  const [selected, setSelected] = React.useState<FacilityStatus>(status);
  const [start, setStart] = React.useState("");
  const [startTime, setStartTime] = React.useState(defaultTime);
  const [end, setEnd] = React.useState("");
  const [endTime, setEndTime] = React.useState(defaultTime);
  const [note, setNote] = React.useState("");
  const [reasonChoice, setReasonChoice] = React.useState("");
  const [customReason, setCustomReason] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  const pending = busy || isRefreshing;

  const reasonIsKnown =
    !!unavailableReason &&
    (UNAVAILABLE_REASONS as readonly string[]).includes(unavailableReason);

  function resetForm() {
    const nowTime = localTimePart(new Date());
    setSelected(status);
    setStart(maintenance ? dateInput(maintenance.start) : today);
    setStartTime(maintenance ? timeInput(maintenance.start) : nowTime);
    setEnd(maintenance ? dateInput(maintenance.end) : addDays(7));
    setEndTime(maintenance ? timeInput(maintenance.end) : nowTime);
    setNote(maintenance?.reason?.trim() ?? "");
    setReasonChoice(
      unavailableReason ? (reasonIsKnown ? unavailableReason : "Others") : "",
    );
    setCustomReason(
      unavailableReason && !reasonIsKnown ? unavailableReason : "",
    );
    setErrors({});
    setServerError(null);
  }

  function clearError(key: string) {
    setErrors((previous) => {
      if (!previous[key]) return previous;
      const next = { ...previous };
      delete next[key];
      return next;
    });
  }

  function validate(): boolean {
    const next: Record<string, string> = {};

    if (selected === "maintenance") {
      if (!start) next.maintenanceStart = "Choose a start date";
      if (!startTime) next.maintenanceStartTime = "Choose a start time";
      if (!end) next.maintenanceEnd = "Choose an end date";
      if (!endTime) next.maintenanceEndTime = "Choose an end time";

      if (start && startTime && end && endTime) {
        const startAt = new Date(combineLocalDateTime(start, startTime)).getTime();
        const endAt = new Date(combineLocalDateTime(end, endTime)).getTime();

        if (endAt <= startAt) {
          next.maintenanceEndTime = "Choose an end time after the start";
        } else if (endAt <= Date.now()) {
          next.maintenanceEndTime = "Choose an end time in the future";
        }
      }
    }

    if (selected === "unavailable") {
      if (!reasonChoice) {
        next.unavailableReason = "Choose a reason";
      } else if (reasonChoice === "Others" && !customReason.trim()) {
        next.unavailableReason = "Enter the reason";
      }
    }

    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!validate()) return;

    setBusy(true);
    setServerError(null);

    const res = await setFacilityStatusAction(facilityId, {
      status: selected,
      ...(selected === "maintenance"
        ? {
            maintenanceStart: start,
            maintenanceStartTime: startTime,
            maintenanceEnd: end,
            maintenanceEndTime: endTime,
            maintenanceNote: note.trim(),
          }
        : {}),
      ...(selected === "unavailable"
        ? {
            unavailableReason:
              reasonChoice === "Others" ? customReason.trim() : reasonChoice,
          }
        : {}),
    });

    setBusy(false);

    if (!res.ok) {
      if (res.fieldErrors) setErrors(res.fieldErrors);
      setServerError(res.error);
      toast.error(res.error);
      return;
    }

    toast.success(res.message ?? "Status updated");
    setOpen(false);
    setErrors({});
    refresh();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setErrors({});
          setServerError(null);
        }
      }}
    >
      <Button
        onClick={() => {
          resetForm();
          setOpen(true);
        }}
        variant="outline"
        size="md"
        aria-label="Facility status"
        disabled={pending}
      >
        {pending ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <MoreHorizontal className="size-4" />
        )}
        Status
      </Button>

      <DialogContent
        className="max-w-xl"
        title="Update facility status"
        description="Choose how this facility is shown to customers and trainers. Maintenance windows and reasons appear on the facility page."
      >
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <div
            role="group"
            aria-label="Facility status"
            className="grid gap-2 sm:grid-cols-3"
          >
            {STATUS_OPTIONS.map((option) => {
              const Icon = option.icon;
              const active = selected === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setSelected(option.value);
                    setErrors({});
                  }}
                  className={cn(
                    "rounded-2xl border p-3 text-left transition-all duration-200",
                    active
                      ? "border-ink/25 bg-white shadow-[0_10px_30px_rgba(12,12,13,0.08)]"
                      : "border-line bg-white/55 hover:border-ink/15 hover:bg-white",
                  )}
                >
                  <span className="flex items-center gap-2 text-[0.84rem] font-medium text-ink">
                    <span
                      className={cn(
                        "grid size-6 shrink-0 place-items-center rounded-full",
                        active ? "bg-ink text-white" : "bg-page text-subtle",
                      )}
                    >
                      <Icon className="size-3.5" />
                    </span>
                    {option.label}
                  </span>
                  <span className="mt-1.5 block text-[0.72rem] leading-relaxed text-subtle">
                    {option.hint}
                  </span>
                </button>
              );
            })}
          </div>

          {selected === "maintenance" ? (
            <div className="grid gap-3 rounded-2xl border border-line bg-page/50 p-3.5">
              <p className="text-[0.78rem] font-medium text-ink">
                Maintenance window
              </p>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Start date" required error={errors.maintenanceStart}>
                  <Input
                    type="date"
                    min={today}
                    value={start}
                    data-error={!!errors.maintenanceStart}
                    onChange={(event) => {
                      setStart(event.target.value);
                      clearError("maintenanceStart");
                      clearError("maintenanceEndTime");
                    }}
                  />
                </Field>

                <Field label="Start time" required error={errors.maintenanceStartTime}>
                  <Input
                    type="time"
                    value={startTime}
                    data-error={!!errors.maintenanceStartTime}
                    onChange={(event) => {
                      setStartTime(event.target.value);
                      clearError("maintenanceStartTime");
                      clearError("maintenanceEndTime");
                    }}
                  />
                </Field>

                <Field label="End date" required error={errors.maintenanceEnd}>
                  <Input
                    type="date"
                    min={start || today}
                    value={end}
                    data-error={!!errors.maintenanceEnd}
                    onChange={(event) => {
                      setEnd(event.target.value);
                      clearError("maintenanceEnd");
                      clearError("maintenanceEndTime");
                    }}
                  />
                </Field>

                <Field label="End time" required error={errors.maintenanceEndTime}>
                  <Input
                    type="time"
                    min={end === start ? startTime : undefined}
                    value={endTime}
                    data-error={!!errors.maintenanceEndTime}
                    onChange={(event) => {
                      setEndTime(event.target.value);
                      clearError("maintenanceEndTime");
                    }}
                  />
                </Field>
              </div>

              <Field
                label="Note for staff"
                hint="Optional. Shown as the title in the facility schedule."
                error={errors.maintenanceNote}
              >
                <Input
                  placeholder="e.g. Court resurfacing"
                  maxLength={200}
                  value={note}
                  onChange={(event) => {
                    setNote(event.target.value);
                    clearError("maintenanceNote");
                  }}
                />
              </Field>

              <p className="text-[0.72rem] leading-relaxed text-subtle">
                {start && startTime && end && endTime
                  ? `Bookings are blocked from ${formatDateInput(start)} ${startTime} to ${formatDateInput(end)} ${endTime}. The facility reopens automatically when the window ends.`
                  : "Choose when the maintenance starts and ends."}{" "}
                Times use the centre&apos;s timezone.
              </p>
            </div>
          ) : null}

          {selected === "unavailable" ? (
            <div className="grid gap-3 rounded-2xl border border-line bg-page/50 p-3.5">
              <Field label="Reason" required>
                <NativeSelect
                  value={reasonChoice}
                  data-error={!!errors.unavailableReason}
                  onChange={(event) => {
                    setReasonChoice(event.target.value);
                    clearError("unavailableReason");
                  }}
                >
                  <option value="">Choose a reason</option>
                  {UNAVAILABLE_REASONS.map((reason) => (
                    <option key={reason} value={reason}>
                      {reason}
                    </option>
                  ))}
                </NativeSelect>
              </Field>

              {reasonChoice === "Others" ? (
                <Field label="Tell us why" required>
                  <Input
                    placeholder="e.g. Flood damage in the changing rooms"
                    maxLength={200}
                    value={customReason}
                    data-error={!!errors.unavailableReason}
                    onChange={(event) => {
                      setCustomReason(event.target.value);
                      clearError("unavailableReason");
                    }}
                  />
                </Field>
              ) : null}

              {errors.unavailableReason ? (
                <p className="text-[0.72rem] font-medium text-danger">
                  {errors.unavailableReason}
                </p>
              ) : (
                <p className="text-[0.72rem] leading-relaxed text-subtle">
                  The reason is shown to customers and trainers on the facility
                  page.
                </p>
              )}
            </div>
          ) : null}

          {selected === "available" ? (
            <p className="rounded-2xl border border-line bg-page/50 px-3.5 py-3 text-[0.76rem] leading-relaxed text-subtle">
              Customers and trainers can book this facility again. Any upcoming
              maintenance window or unavailability reason is cleared.
            </p>
          ) : null}

          {serverError ? (
            <p className="rounded-2xl bg-danger-soft px-3.5 py-3 text-[0.8rem] text-danger">
              {serverError}
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setOpen(false)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Updating…
                </>
              ) : (
                "Update status"
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
