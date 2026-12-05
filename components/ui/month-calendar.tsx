"use client";

import * as React from "react";
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isBefore,
  isSameMonth,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subMonths,
} from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";

const WEEKDAY_LABELS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

function parse(value?: string | null): Date | null {
  if (!value) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return null;
  const date = new Date(year, month - 1, day);
  return Number.isNaN(date.getTime()) ? null : date;
}

function toValue(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

/**
 * Inline multi-date picker used for the "pick calendar days" scheduling mode.
 * Past days are disabled; `max` caps how many dates can be selected.
 */
export function MonthCalendar({
  value,
  onChange,
  min,
  max,
  className,
}: {
  value: string[];
  onChange: (dates: string[]) => void;
  /** Earliest selectable date (`yyyy-MM-dd`). */
  min?: string;
  /** Maximum number of selected dates. */
  max?: number;
  className?: string;
}) {
  const selected = React.useMemo(() => new Set(value), [value]);
  const minDate = React.useMemo(() => parse(min), [min]);
  const [cursor, setCursor] = React.useState<Date>(
    () => parse(value[0]) ?? new Date(),
  );

  const today = startOfDay(new Date());
  const monthStart = startOfMonth(cursor);
  const days = eachDayOfInterval({
    start: startOfWeek(monthStart, { weekStartsOn: 1 }),
    end: endOfWeek(endOfMonth(cursor), { weekStartsOn: 1 }),
  });

  const isDisabled = (day: Date) =>
    Boolean(minDate && isBefore(day, startOfDay(minDate)));

  const atLimit = max !== undefined && selected.size >= max;

  const toggle = (day: Date) => {
    if (isDisabled(day)) return;
    const key = toValue(day);
    if (selected.has(key)) {
      onChange(value.filter((date) => date !== key));
      return;
    }
    if (atLimit) return;
    onChange([...value, key].sort());
  };

  return (
    <div
      className={cn(
        "rounded-[1.35rem] border border-line bg-surface p-3",
        className,
      )}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setCursor((date) => subMonths(date, 1))}
          aria-label="Previous month"
          className="grid size-8 place-items-center rounded-full text-subtle transition-colors hover:bg-ink/[0.055] hover:text-ink"
        >
          <ChevronLeft className="size-4" />
        </button>
        <p className="text-[0.88rem] font-medium text-ink">
          {format(cursor, "MMMM yyyy")}
        </p>
        <button
          type="button"
          onClick={() => setCursor((date) => addMonths(date, 1))}
          aria-label="Next month"
          className="grid size-8 place-items-center rounded-full text-subtle transition-colors hover:bg-ink/[0.055] hover:text-ink"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>

      <div className="grid grid-cols-7 pb-1">
        {WEEKDAY_LABELS.map((label) => (
          <span
            key={label}
            className="grid h-7 place-items-center text-[0.66rem] font-medium tracking-[0.08em] text-subtle uppercase"
          >
            {label}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-y-0.5">
        {days.map((day) => {
          const key = toValue(day);
          const isSelected = selected.has(key);
          const outside = !isSameMonth(day, cursor);
          const disabled = isDisabled(day) || (atLimit && !isSelected);
          return (
            <button
              key={key}
              type="button"
              data-day
              data-selected={isSelected}
              aria-pressed={isSelected}
              aria-label={format(day, "d MMMM yyyy")}
              disabled={disabled}
              onClick={() => toggle(day)}
              className={cn(
                "grid aspect-square place-items-center rounded-full text-[0.82rem] transition-colors",
                isSelected
                  ? "bg-ink font-medium text-white"
                  : "hover:bg-ink/[0.06]",
                outside && !isSelected && "text-subtle/40",
                day.getTime() === today.getTime() &&
                  !isSelected &&
                  "ring-1 ring-ink/25 ring-inset",
                disabled && !isSelected && "pointer-events-none opacity-25",
              )}
            >
              {format(day, "d")}
            </button>
          );
        })}
      </div>

      <div className="mt-2.5 flex items-center justify-between border-t border-line pt-2.5">
        <span className="text-[0.74rem] text-subtle">
          {max !== undefined ? `${selected.size} of ${max} selected` : `${selected.size} selected`}
        </span>
        {selected.size ? (
          <button
            type="button"
            onClick={() => onChange([])}
            className="rounded-full px-2.5 py-1 text-[0.76rem] text-subtle transition-colors hover:bg-ink/[0.055] hover:text-ink"
          >
            Clear
          </button>
        ) : null}
      </div>
    </div>
  );
}
