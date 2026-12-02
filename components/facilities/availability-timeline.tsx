import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { DaySegment } from "@/lib/booking";
import { minutesToTime, windowMinutes } from "@/lib/slots";
import type { Facility } from "@/types/database";

const STRIPES =
  "repeating-linear-gradient(135deg, rgba(0,0,0,0.07) 0 4px, transparent 4px 9px)";

const DAY_MS = 86_400_000;
const parse = (key: string) => new Date(`${key}T00:00:00Z`);
const addDays = (key: string, n: number) =>
  new Date(parse(key).getTime() + n * DAY_MS).toISOString().slice(0, 10);

type Row = Pick<
  Facility,
  "id" | "name" | "facility_type" | "status" | "opening_time" | "closing_time" | "hourly_rate"
>;

/**
 * Availability timetable: one bar per facility across the day (a Gantt-style chart).
 * Green is free, dark is booked, orange is a class, striped is closed or maintenance.
 * Only times are shown, never who booked.
 */
export function AvailabilityTimeline({
  facilities,
  date,
  today,
  byFacility,
  nowMin,
  query,
  status,
}: {
  facilities: Row[];
  date: string;
  today: string;
  byFacility: Record<string, DaySegment[]>;
  nowMin: number | null;
  query: string;
  status: string;
}) {
  const windows = facilities.map((f) => windowMinutes(f.opening_time, f.closing_time));
  const axisStart = Math.floor(Math.min(...windows.map((w) => w.openMin), 8 * 60) / 60) * 60;
  const axisEnd = Math.ceil(Math.max(...windows.map((w) => w.closeMin), 22 * 60) / 60) * 60;
  const span = axisEnd - axisStart;
  const cells = span / 30;
  const pct = (min: number) => `${((Math.min(Math.max(min, axisStart), axisEnd) - axisStart) / span) * 100}%`;
  const width = (from: number, to: number) =>
    `${((Math.min(Math.max(to, axisStart), axisEnd) - Math.min(Math.max(from, axisStart), axisEnd)) / span) * 100}%`;
  const hours = Array.from({ length: span / 60 + 1 }, (_, i) => axisStart + i * 60);

  const href = (d: string) => {
    const p = new URLSearchParams();
    if (query) p.set("q", query);
    if (status) p.set("status", status);
    if (d !== today) p.set("date", d);
    const s = p.toString();
    return s ? `/facilities?${s}` : "/facilities";
  };

  const gridStyle = {
    backgroundImage: [
      "linear-gradient(to right, rgba(0,0,0,0.16) 1px, transparent 1px)",
      "linear-gradient(to right, rgba(0,0,0,0.06) 1px, transparent 1px)",
    ].join(","),
    backgroundSize: `${(100 / cells) * 2}% 100%, ${100 / cells}% 100%`,
  };

  const dayLabel = parse(date).toLocaleDateString("en-MY", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <section className="surface grid gap-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="section-title">Availability timetable</h2>
          <p className="text-[0.8rem] text-subtle">{dayLabel}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {date > today ? (
            <Button asChild size="sm" variant="outline">
              <Link href={href(addDays(date, -1))} aria-label="Previous day">
                <ChevronLeft className="size-4" />
              </Link>
            </Button>
          ) : null}
          <Button asChild size="sm" variant="outline">
            <Link href={href(today)}>Today</Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href={href(addDays(date, 1))} aria-label="Next day">
              <ChevronRight className="size-4" />
            </Link>
          </Button>
          <form action="/facilities" className="flex items-center gap-2">
            {query ? <input type="hidden" name="q" value={query} /> : null}
            {status ? <input type="hidden" name="status" value={status} /> : null}
            <input
              type="date"
              name="date"
              min={today}
              defaultValue={date}
              className="h-9 rounded-full border border-line bg-white/70 px-3 text-[0.8rem] text-ink"
            />
            <Button type="submit" size="sm" variant="outline">
              Go
            </Button>
          </form>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[0.75rem] text-subtle">
        <Legend color="bg-success-soft border border-success/30" label="Free" />
        <Legend color="bg-ink" label="Booked" />
        <Legend color="bg-energy" label="Class session" />
        <Legend color="bg-warning-soft border border-warning/30" label="Maintenance" striped />
        <Legend color="bg-[#e7e5de]" label="Closed" striped />
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[54rem]">
          {/* hour labels */}
          <div className="flex">
            <div className="w-[10rem] shrink-0" />
            <div className="relative h-5 flex-1">
              {hours.map((m) => (
                <span
                  key={m}
                  className="absolute -translate-x-1/2 text-[0.66rem] text-subtle"
                  style={{ left: pct(m) }}
                >
                  {minutesToTime(m)}
                </span>
              ))}
            </div>
          </div>

          <div className="grid gap-2.5">
            {facilities.map((f, i) => {
              const win = windows[i];
              const unavailable = f.status !== "available";
              return (
                <div key={f.id} className="flex items-center">
                  <Link
                    href={`/facilities/${f.id}${date !== today ? `?date=${date}` : ""}`}
                    className="w-[10rem] shrink-0 pr-3 hover:underline"
                  >
                    <p className="truncate text-[0.85rem] font-medium text-ink">{f.name}</p>
                    <p className="truncate text-[0.7rem] text-subtle">
                      {f.facility_type} · RM {f.hourly_rate.toFixed(0)}/h
                    </p>
                  </Link>

                  <div
                    className="relative h-10 flex-1 overflow-hidden rounded-xl border border-line bg-success-soft"
                    role="img"
                    aria-label={`${f.name} availability on ${dayLabel}`}
                  >
                    <div className="absolute inset-0" style={gridStyle} />

                    {/* closed before opening / after closing */}
                    <div
                      className="absolute inset-y-0 bg-[#e7e5de]"
                      style={{ left: 0, width: width(axisStart, win.openMin), backgroundImage: STRIPES }}
                      title="Closed"
                    />
                    <div
                      className="absolute inset-y-0 bg-[#e7e5de]"
                      style={{ left: pct(win.closeMin), width: width(win.closeMin, axisEnd), backgroundImage: STRIPES }}
                      title="Closed"
                    />

                    {/* booked, class and maintenance periods */}
                    {(byFacility[f.id] ?? []).map((seg, k) => {
                      const text = `${minutesToTime(seg.start)}–${minutesToTime(seg.end % 1440 === 0 && seg.end ? 1440 - 1 : seg.end)}`;
                      const label =
                        seg.kind === "booked" ? "Booked" : seg.kind === "class" ? "Class" : "Maintenance";
                      const tone =
                        seg.kind === "booked"
                          ? "bg-ink text-white"
                          : seg.kind === "class"
                            ? "bg-energy text-white"
                            : "bg-warning-soft text-warning";
                      return (
                        <div
                          key={k}
                          title={`${label} ${text}`}
                          className={`absolute inset-y-1 flex items-center justify-center overflow-hidden rounded-lg px-1 text-[0.66rem] font-medium ${tone}`}
                          style={{
                            left: pct(seg.start),
                            width: width(seg.start, seg.end),
                            backgroundImage: seg.kind === "maintenance" ? STRIPES : undefined,
                          }}
                        >
                          <span className="truncate">{label}</span>
                        </div>
                      );
                    })}

                    {/* whole facility switched off */}
                    {unavailable ? (
                      <div
                        className="absolute inset-0 flex items-center justify-center bg-[#e7e5de]/90 text-[0.72rem] font-medium text-subtle"
                        style={{ backgroundImage: STRIPES }}
                      >
                        {f.status === "maintenance" ? "Under maintenance" : "Unavailable"}
                      </div>
                    ) : null}

                    {/* time that has already passed today */}
                    {nowMin !== null && nowMin > axisStart ? (
                      <div
                        className="absolute inset-y-0 bg-white/60"
                        style={{ left: 0, width: width(axisStart, nowMin) }}
                      />
                    ) : null}
                    {nowMin !== null && nowMin >= axisStart && nowMin <= axisEnd ? (
                      <div
                        className="absolute inset-y-0 w-0.5 bg-danger"
                        style={{ left: pct(nowMin) }}
                        title="Now"
                      />
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <p className="text-[0.74rem] text-subtle">
        Each bar is one facility across the day, in 30-minute steps. Open a facility to book a free time.
      </p>
    </section>
  );
}

function Legend({ color, label, striped }: { color: string; label: string; striped?: boolean }) {
  return (
    <span className="flex items-center gap-1.5">
      <span
        className={`inline-block h-3 w-5 rounded ${color}`}
        style={striped ? { backgroundImage: STRIPES } : undefined}
      />
      {label}
    </span>
  );
}
