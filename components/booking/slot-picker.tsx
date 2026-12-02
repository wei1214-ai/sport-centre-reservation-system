"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect } from "@/components/ui/form-fields";
import { getBusyWindowsAction } from "@/lib/booking-actions";
import { combineLocalDateTime } from "@/lib/format";
import {
  SLOT_MINUTES,
  durationLabel,
  durationOptions,
  minutesToTime,
  windowMinutes,
} from "@/lib/slots";
import { cn } from "@/lib/utils";

export type FacilityOption = {
  id: string;
  name: string;
  hourlyRate: number;
  opening: string; // "08:00:00"
  closing: string; // "23:00:00"
};

export type SlotValue = {
  facilityId: string;
  date: string;
  /** Minutes after midnight (510 = 08:30); null until a start time is chosen. */
  startMin: number | null;
  durationMin: number;
};

type Busy = { start: string; end: string };

/**
 * Facility + date + start time + duration chooser with live availability.
 * Times are in 30-minute steps. Used for new bookings, rescheduling,
 * walk-in bookings and administrator edits.
 */
export function SlotPicker({
  facilities,
  value,
  onChange,
  minDate,
  maxMinutes,
  lockFacility,
  lockDuration,
  excludeBookingId,
  refreshKey = 0,
}: {
  facilities: FacilityOption[];
  value: SlotValue;
  onChange: (next: SlotValue) => void;
  minDate: string;
  maxMinutes: number;
  lockFacility?: boolean;
  lockDuration?: boolean;
  excludeBookingId?: string;
  /** Change this number to reload availability (e.g. after a booking is made). */
  refreshKey?: number;
}) {
  const facility = facilities.find((f) => f.id === value.facilityId);
  const { openMin, closeMin } = facility
    ? windowMinutes(facility.opening, facility.closing)
    : { openMin: 8 * 60, closeMin: 22 * 60 };
  const key = `${value.facilityId}|${value.date}|${refreshKey}`;
  const [loaded, setLoaded] = React.useState<{ key: string; busy: Busy[] } | null>(null);
  const [now] = React.useState(() => Date.now());

  React.useEffect(() => {
    if (!value.facilityId || !value.date) return;
    let cancelled = false;
    getBusyWindowsAction({
      facilityId: value.facilityId,
      date: value.date,
      excludeBookingId,
    }).then((busy) => {
      if (!cancelled) setLoaded({ key, busy });
    });
    return () => {
      cancelled = true;
    };
  }, [key, excludeBookingId, value.facilityId, value.date]);

  const loading = loaded?.key !== key;
  const busy = loading || !loaded ? [] : loaded.busy;

  /** A 30-minute cell is taken if it is in the past or overlaps a busy period. */
  const isTaken = (cellStart: number) => {
    const s = new Date(combineLocalDateTime(value.date, minutesToTime(cellStart))).getTime();
    const e = s + SLOT_MINUTES * 60_000;
    if (s < now) return true;
    return busy.some((b) => new Date(b.start).getTime() < e && new Date(b.end).getTime() > s);
  };

  const cells = Array.from(
    { length: Math.max(Math.floor((closeMin - openMin) / SLOT_MINUTES), 0) },
    (_, i) => openMin + i * SLOT_MINUTES,
  );

  const rangeFree =
    value.startMin !== null &&
    value.startMin + value.durationMin <= closeMin &&
    Array.from({ length: value.durationMin / SLOT_MINUTES }, (_, i) => (value.startMin as number) + i * SLOT_MINUTES).every(
      (m) => !isTaken(m),
    );

  const total = ((facility?.hourlyRate ?? 0) * value.durationMin) / 60;

  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {!lockFacility ? (
          <Field label="Facility">
            <NativeSelect
              value={value.facilityId}
              onChange={(e) => onChange({ ...value, facilityId: e.target.value, startMin: null })}
            >
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        ) : null}
        <Field label="Date">
          <Input
            type="date"
            min={minDate}
            value={value.date}
            onChange={(e) =>
              e.target.value && onChange({ ...value, date: e.target.value, startMin: null })
            }
          />
        </Field>
        {!lockDuration ? (
          <Field label="Duration">
            <NativeSelect
              value={value.durationMin}
              onChange={(e) => onChange({ ...value, durationMin: Number(e.target.value) })}
            >
              {durationOptions(maxMinutes).map((m) => (
                <option key={m} value={m}>
                  {durationLabel(m)}
                </option>
              ))}
            </NativeSelect>
          </Field>
        ) : null}
      </div>

      <div className="grid gap-2">
        <p className="text-[0.8rem] font-medium text-ink">
          Start time{lockDuration ? ` (${durationLabel(value.durationMin)})` : ""}
        </p>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
          {cells.map((m) => {
            const taken = loading || isTaken(m);
            return (
              <Button
                key={m}
                type="button"
                size="sm"
                variant={value.startMin === m ? "brand" : "outline"}
                disabled={taken}
                className={cn("px-0", taken && !loading && "line-through")}
                onClick={() => onChange({ ...value, startMin: m })}
              >
                {minutesToTime(m)}
              </Button>
            );
          })}
        </div>
        <p className="text-[0.75rem] text-subtle">
          {loading
            ? "Checking availability…"
            : "Pick a start time. Struck-through times are booked, in maintenance or past."}
        </p>
        {value.startMin !== null && !rangeFree && !loading ? (
          <p className="text-[0.75rem] font-medium text-danger">
            That start time is not free for the whole duration. Pick another time or a shorter duration.
          </p>
        ) : null}
      </div>

      <p className="text-[0.85rem] text-ink">
        {value.startMin !== null && rangeFree
          ? `${minutesToTime(value.startMin)} – ${minutesToTime(value.startMin + value.durationMin)} · `
          : ""}
        <span className="font-medium">RM {total.toFixed(2)}</span>
      </p>
    </div>
  );
}
