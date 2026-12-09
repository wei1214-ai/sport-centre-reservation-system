import Link from "next/link";
import { CalendarDays, Dumbbell, Sparkles, Target, Timer, UserRound } from "lucide-react";

import { Button } from "@/components/ui/button";
import { InitialsAvatar, Pill, StatBlock } from "@/components/ui/primitives";
import { formatDayLabel, formatTimeOnly } from "@/lib/format";
import { durationLabel } from "@/lib/slots";
import {
  WEEKDAY_SHORT_LABELS,
  nextDateForWeekday,
  type TrainingPlanSnapshot,
} from "@/lib/training-plan-config";
import { formatPrice } from "@/lib/utils";

/**
 * F2.1.1.5–8 — renders the stored plan. Each suggested slot links straight to
 * the facility booking page for the matching date, and each class/trainer
 * recommendation links to the class detail page.
 */
export function TrainingPlanView({ plan }: { plan: TrainingPlanSnapshot }) {
  const { summary, weeks, classes, trainers } = plan.content;

  return (
    <div className="grid gap-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatBlock
          label="Monthly sessions"
          value={summary.monthlySessions}
          hint={`${summary.weeklySessions} per week`}
          tone="brandSoft"
        />
        <StatBlock
          label="Session length"
          value={`${summary.sessionMinutes} min`}
          hint={summary.intensity}
        />
        <StatBlock
          label="Target"
          value={`${summary.timeframeWeeks} weeks`}
          hint={`${summary.blocks} × 4-week block${summary.blocks === 1 ? "" : "s"}`}
        />
        <StatBlock
          label="BMI"
          value={summary.bmi.toFixed(1)}
          hint={summary.bmiCategory}
        />
      </div>

      <section className="surface grid content-start gap-3 p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="section-title">Your monthly plan</h2>
            <p className="mt-1 text-[0.82rem] leading-relaxed text-subtle">
              {summary.goalLabel} · {summary.levelLabel} level ·{" "}
              {summary.preferredPeriodLabels.join(", ").toLowerCase()} sessions
            </p>
          </div>
          <Pill tone="brandSoft">
            <Sparkles className="mr-1 inline size-3.5" />
            Personalised
          </Pill>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {summary.focus.map((item) => (
            <Pill key={item} tone="neutral">
              {item}
            </Pill>
          ))}
        </div>

        {summary.notes.length ? (
          <ul className="grid gap-1.5 rounded-2xl bg-warning-soft/50 px-3.5 py-3 text-[0.76rem] leading-relaxed text-warning">
            {summary.notes.map((note) => (
              <li key={note} className="flex gap-2">
                <span aria-hidden>•</span>
                {note}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="section-title">Your 4-week schedule</h2>
          <Pill tone="neutral">
            <CalendarDays className="mr-1 inline size-3.5" />
            {summary.monthlySessions} sessions this month
          </Pill>
        </div>

        <div className="grid gap-3.5 lg:grid-cols-2">
          {weeks.map((week) => (
            <div
              key={week.week}
              className="rounded-2xl border border-line bg-page/50 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[0.9rem] font-semibold text-ink">
                  Week {week.week}
                </p>
                <Pill tone="neutral">{week.focus}</Pill>
              </div>

              <ul className="mt-3 grid gap-2">
                {week.sessions.map((session, index) => {
                  const date = nextDateForWeekday(session.dayOfWeek, week.week - 1);
                  return (
                    <li
                      key={`${week.week}-${index}`}
                      className="rounded-xl border border-line bg-white/70 px-3 py-2.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[0.82rem] font-medium text-ink">
                            {session.activity}
                          </p>
                          <p className="mt-0.5 text-[0.73rem] text-subtle">
                            {WEEKDAY_SHORT_LABELS[session.dayOfWeek]}{" "}
                            {formatDayLabel(date)} · {session.startTime}–
                            {session.endTime} · {durationLabel(session.durationMinutes)}
                          </p>
                          {session.facilityName ? (
                            <p className="mt-0.5 text-[0.73rem] text-subtle">
                              {session.facilityName}
                              {session.facilityType
                                ? ` · ${session.facilityType}`
                                : ""}
                            </p>
                          ) : null}
                        </div>

                        {session.facilityId ? (
                          <Button asChild size="sm" variant="outline">
                            <Link
                              href={`/facilities/${session.facilityId}?date=${date}`}
                            >
                              Book slot
                            </Link>
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="surface grid content-start gap-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="section-title">Recommended classes</h2>
          <Pill tone="brandSoft">
            <Dumbbell className="mr-1 inline size-3.5" />
            Matches your goal
          </Pill>
        </div>

        {classes.length ? (
          <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
            {classes.map((item) => (
              <div
                key={item.id}
                className="grid content-between gap-3 rounded-2xl border border-line bg-page/50 p-4"
              >
                <div className="grid gap-1.5">
                  <div className="flex flex-wrap gap-1.5">
                    <Pill tone="brandSoft">{item.sportType}</Pill>
                    <Pill tone="neutral">{item.difficulty}</Pill>
                  </div>
                  <p className="text-[0.95rem] font-medium text-ink">{item.title}</p>
                  <p className="text-[0.76rem] text-subtle">
                    {item.trainerName
                      ? `with ${item.trainerName}`
                      : "Trainer to be announced"}
                  </p>
                  <p className="text-[0.74rem] text-subtle">
                    {item.nextSession
                      ? `Next: ${formatDayLabel(item.nextSession)} ${formatTimeOnly(item.nextSession)}`
                      : "No upcoming sessions"}{" "}
                    · {formatPrice(item.fee)} / month
                  </p>
                  <p className="rounded-xl bg-white/70 px-2.5 py-2 text-[0.72rem] leading-relaxed text-subtle">
                    {item.reason}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <p className="text-[0.72rem] text-subtle">
                    {item.seatsLeft > 0
                      ? `${item.seatsLeft} seat${item.seatsLeft === 1 ? "" : "s"} left`
                      : "Class full"}
                  </p>
                  <Button asChild size="sm">
                    <Link href={`/customer/classes/${item.id}`}>View class</Link>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[0.82rem] leading-relaxed text-subtle">
            No published classes match this goal yet. Your schedule above still
            uses the available facilities, so you can book directly from each
            session.
          </p>
        )}
      </section>

      <section className="surface grid content-start gap-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="section-title">Recommended trainers</h2>
          <Pill tone="neutral">
            <UserRound className="mr-1 inline size-3.5" />
            From your classes
          </Pill>
        </div>

        {trainers.length ? (
          <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {trainers.map((trainer) => (
              <li
                key={trainer.name}
                className="rounded-2xl border border-line bg-page/50 p-3.5"
              >
                <div className="flex items-center gap-2.5">
                  <InitialsAvatar name={trainer.name} />
                  <div className="min-w-0">
                    <p className="truncate text-[0.85rem] font-medium text-ink">
                      {trainer.name}
                    </p>
                    <p className="truncate text-[0.72rem] text-subtle">
                      {trainer.reason}
                    </p>
                  </div>
                </div>
                <Button asChild size="sm" variant="outline" className="mt-3 w-full">
                  <Link href={`/customer/classes/${trainer.classId}`}>
                    View {trainer.className}
                  </Link>
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[0.82rem] leading-relaxed text-subtle">
            Trainer recommendations appear once a matching class with a named
            coach is published.
          </p>
        )}
      </section>

      <p className="flex items-start gap-2 text-[0.73rem] leading-relaxed text-subtle">
        <Target className="mt-0.5 size-3.5 shrink-0" />
        Your plan is a guide, not medical advice. Adjust the intensity to how you
        feel, keep hydrated, and stop if you feel pain.
        <Timer className="mt-0.5 size-3.5 shrink-0" />
      </p>
      <p className="text-[0.72rem] text-subtle">
        Generated {formatDayLabel(plan.createdAt)}. Regenerate any time your
        goals or schedule change.
      </p>
    </div>
  );
}
