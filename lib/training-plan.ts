import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { listBrowsableClasses, type ClassCard } from "@/lib/enrollment";
import { listFacilities } from "@/lib/facilities";
import { localTimePart } from "@/lib/format";
import { minutesToTime, timeToMinutes, windowMinutes } from "@/lib/slots";
import type { TrainingPlanFormValues } from "@/lib/training-plan-schema";
import {
  TRAINING_GOAL_LABELS,
  TRAINING_PERIOD_LABELS,
  TRAINING_PERIOD_WINDOWS,
  WEEKDAY_SORT_ORDER,
  type PlanClassRecommendation,
  type PlanSession,
  type PlanTrainerRecommendation,
  type PlanWeek,
  type TrainingGoal,
  type TrainingPeriod,
  type TrainingPlanContent,
  type TrainingPlanSnapshot,
} from "@/lib/training-plan-config";
import type { Database, Facility, Json } from "@/types/database";

type Client = SupabaseClient<Database>;
type Level = "beginner" | "intermediate" | "advanced";

type GoalProfile = {
  facilityTypes: string[];
  classSports: string[];
  keywords: string[];
  activities: string[];
  focus: string[];
  intensity: string;
};

const GOAL_PROFILES: Record<TrainingGoal, GoalProfile> = {
  weight_loss: {
    facilityTypes: ["Gym", "Fitness Studio", "Swimming Pool", "Badminton Court", "Futsal Court"],
    classSports: ["Fitness", "Swimming", "Badminton", "Futsal", "Kickboxing"],
    keywords: ["weight", "fat", "cardio", "burn", "hiit"],
    activities: ["Cardio intervals", "Full-body strength circuit", "Swim intervals", "Court footwork"],
    focus: ["Cardio", "Full-body strength", "Active recovery"],
    intensity: "Moderate, with one higher-effort session each week",
  },
  build_muscle: {
    facilityTypes: ["Gym", "Fitness Studio", "Swimming Pool"],
    classSports: ["Fitness", "Swimming", "Kickboxing"],
    keywords: ["strength", "muscle", "power", "resistance", "conditioning"],
    activities: ["Upper-body resistance", "Lower-body resistance", "Core and stability", "Swim recovery"],
    focus: ["Progressive strength", "Core control", "Recovery"],
    intensity: "Moderate to high, with 48 hours between strength sessions",
  },
  improve_endurance: {
    facilityTypes: ["Swimming Pool", "Badminton Court", "Futsal Court", "Basketball Court", "Tennis Court"],
    classSports: ["Swimming", "Badminton", "Futsal", "Basketball", "Tennis", "Squash"],
    keywords: ["endurance", "stamina", "cardio", "interval", "conditioning"],
    activities: ["Steady cardio", "Interval swim", "Court sprints", "Long rally practice"],
    focus: ["Aerobic base", "Intervals", "Recovery"],
    intensity: "Moderate, building to short higher-effort intervals",
  },
  improve_flexibility: {
    facilityTypes: ["Fitness Studio", "Multi-Purpose Hall", "Gym"],
    classSports: ["Yoga", "Pilates", "Fitness"],
    keywords: ["flexibility", "mobility", "stretch", "yoga", "pilates", "posture"],
    activities: ["Yoga flow", "Mobility and stretching", "Pilates core", "Light cardio"],
    focus: ["Mobility", "Core control", "Relaxation"],
    intensity: "Low to moderate, never forcing a stretch",
  },
  general_fitness: {
    facilityTypes: [
      "Gym",
      "Fitness Studio",
      "Swimming Pool",
      "Badminton Court",
      "Multi-Purpose Hall",
      "Tennis Court",
    ],
    classSports: ["Fitness", "Swimming", "Badminton", "Yoga", "Pilates", "Tennis"],
    keywords: ["fitness", "health", "strength", "cardio", "mobility"],
    activities: ["Full-body circuit", "Cardio session", "Strength basics", "Flexibility session"],
    focus: ["Cardio", "Strength", "Flexibility"],
    intensity: "Moderate and sustainable",
  },
  sport_performance: {
    facilityTypes: [
      "Badminton Court",
      "Tennis Court",
      "Basketball Court",
      "Futsal Court",
      "Squash Court",
      "Swimming Pool",
    ],
    classSports: ["Badminton", "Tennis", "Basketball", "Futsal", "Squash", "Volleyball", "Table Tennis"],
    keywords: ["sport", "agility", "speed", "power", "drill", "technique"],
    activities: ["Sport-specific drills", "Agility and footwork", "Strength and power", "Recovery swim"],
    focus: ["Technique", "Agility", "Power", "Recovery"],
    intensity: "Moderate to high around your sport sessions",
  },
};

/** Facility type → realistic activities for that venue. */
const FACILITY_ACTIVITIES: Record<string, string[]> = {
  Gym: ["Strength circuit", "Cardio machines", "Core and mobility"],
  "Fitness Studio": ["HIIT circuit", "Yoga and mobility", "Pilates core"],
  "Swimming Pool": ["Swim intervals", "Aqua recovery"],
  "Badminton Court": ["Badminton rally drills", "Court footwork"],
  "Tennis Court": ["Tennis rally practice", "Agility drills"],
  "Futsal Court": ["Court sprints", "Ball control drills"],
  "Basketball Court": ["Court sprints", "Shooting practice"],
  "Table Tennis Court": ["Table tennis rally drills", "Footwork drills"],
  "Squash Court": ["Squash rally drills", "Court sprints"],
  "Multi-Purpose Hall": ["Functional circuit", "Mobility session"],
  Other: ["Functional training", "Cardio session"],
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function levelRank(level: string): number {
  return level === "advanced" ? 2 : level === "intermediate" ? 1 : 0;
}

function normalizeLevel(level: string): Level {
  return level === "advanced" || level === "intermediate" ? level : "beginner";
}

function capitalize(value: string) {
  return value.length ? value[0].toUpperCase() + value.slice(1) : value;
}

function periodForTime(value: string): TrainingPeriod {
  const minutes = timeToMinutes(value);
  if (minutes < 12 * 60) return "morning";
  if (minutes < 17 * 60) return "afternoon";
  return "evening";
}

function pickFacility(
  pool: Facility[],
  period: TrainingPeriod,
  durationMinutes: number,
  seed: number,
): Facility | null {
  if (!pool.length) return null;
  const start = timeToMinutes(TRAINING_PERIOD_WINDOWS[period].start);
  const fitting = pool.filter((facility) => {
    const { openMin, closeMin } = windowMinutes(
      facility.opening_time,
      facility.closing_time,
    );
    return openMin <= start && start + durationMinutes <= closeMin;
  });
  const list = fitting.length ? fitting : pool;
  return list[Math.abs(seed) % list.length];
}

function slotFor(
  period: TrainingPeriod,
  durationMinutes: number,
  facility: Facility | null,
) {
  let start = timeToMinutes(TRAINING_PERIOD_WINDOWS[period].start);
  if (facility) {
    const { openMin, closeMin } = windowMinutes(
      facility.opening_time,
      facility.closing_time,
    );
    if (start < openMin) start = openMin;
    const latest = Math.max(openMin, closeMin - durationMinutes);
    if (start > latest) start = latest;
  }
  return {
    startTime: minutesToTime(start),
    endTime: minutesToTime(start + durationMinutes),
  };
}

function pickActivity(profile: GoalProfile, facility: Facility | null, seed: number) {
  const options = facility
    ? FACILITY_ACTIVITIES[facility.facility_type] ?? profile.activities
    : profile.activities;
  return options[Math.abs(seed) % options.length];
}

function scoreClass(
  card: ClassCard,
  profile: GoalProfile,
  goal: TrainingGoal,
  level: Level,
  periods: TrainingPeriod[],
): { score: number; reason: string } {
  let score = 0;
  const reasons: string[] = [];
  const sport = card.sport_type.toLowerCase();
  const text = `${card.title} ${card.description ?? ""}`.toLowerCase();
  const goalLabel = TRAINING_GOAL_LABELS[goal].toLowerCase();

  if (profile.classSports.some((item) => item.toLowerCase() === sport)) {
    score += 4;
    reasons.push(`matches your ${goalLabel} goal`);
  } else if (profile.keywords.some((word) => text.includes(word) || sport.includes(word))) {
    score += 2;
    reasons.push(`supports your ${goalLabel} goal`);
  }

  if (card.difficulty_level === level) {
    score += 3;
    reasons.push(`fits your ${level} level`);
  } else if (levelRank(card.difficulty_level) < levelRank(level)) {
    score += 1;
    reasons.push("a good stepping stone for your level");
  } else {
    score -= 2;
  }

  if (card.nextSession) {
    const period = periodForTime(localTimePart(card.nextSession));
    if (periods.includes(period)) {
      score += 2;
      reasons.push(`runs in your preferred ${TRAINING_PERIOD_LABELS[period].toLowerCase()}`);
    }
    score += 1;
  }

  if (card.seatsLeft <= 0) score -= 5;

  return {
    score,
    reason: reasons.length
      ? capitalize(reasons.join(", "))
      : "A good all-round match for your plan",
  };
}

function recommendClasses(
  classes: ClassCard[],
  profile: GoalProfile,
  goal: TrainingGoal,
  level: Level,
  periods: TrainingPeriod[],
): PlanClassRecommendation[] {
  return classes
    .map((card) => ({ card, ...scoreClass(card, profile, goal, level, periods) }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        (a.card.nextSession ?? "9999").localeCompare(b.card.nextSession ?? "9999"),
    )
    .slice(0, 3)
    .map(({ card, reason }) => ({
      id: card.id,
      title: card.title,
      sportType: card.sport_type,
      difficulty: card.difficulty_level,
      trainerName: card.trainerName,
      trainerSpecialization: card.specialization,
      nextSession: card.nextSession,
      seatsLeft: card.seatsLeft,
      fee: card.fee,
      reason,
    }));
}

function recommendTrainers(
  classes: PlanClassRecommendation[],
): PlanTrainerRecommendation[] {
  const seen = new Set<string>();
  const trainers: PlanTrainerRecommendation[] = [];
  for (const item of classes) {
    if (!item.trainerName || seen.has(item.trainerName)) continue;
    seen.add(item.trainerName);
    trainers.push({
      name: item.trainerName,
      specialization: item.trainerSpecialization,
      classId: item.id,
      className: item.title,
      reason: item.trainerSpecialization
        ? `Specialises in ${item.trainerSpecialization}`
        : `Coaches ${item.sportType}`,
    });
    if (trainers.length === 3) break;
  }
  return trainers;
}

/**
 * Builds the plan content from the customer's answers and the live catalogue.
 * Deterministic (no external AI), so the same inputs always give a sensible,
 * auditable plan and every recommendation points at a real facility or class.
 */
export async function buildTrainingPlan(
  supabase: Client,
  customerId: string,
  values: TrainingPlanFormValues,
): Promise<TrainingPlanContent> {
  const age = Number(values.age);
  const heightCm = Number(values.heightCm);
  const weightKg = Number(values.weightKg);
  const timeframeWeeks = Number(values.timeframeWeeks);
  const goal = values.fitnessGoal;
  const level = normalizeLevel(values.fitnessLevel);
  const periods = values.preferredPeriods;
  const weekdayRank = new Map<number, number>(
    WEEKDAY_SORT_ORDER.map((day, index) => [day, index] as const),
  );
  const days = values.preferredDays
    .map(Number)
    .sort((a, b) => (weekdayRank.get(a) ?? 99) - (weekdayRank.get(b) ?? 99));
  const goalProfile = GOAL_PROFILES[goal];

  const [{ facilities }, { classes }] = await Promise.all([
    listFacilities(supabase),
    listBrowsableClasses(supabase, customerId, {}, { hideFull: true }),
  ]);

  const available = facilities.filter((facility) => facility.status === "available");
  const preferred = available.filter((facility) =>
    goalProfile.facilityTypes.includes(facility.facility_type),
  );
  const facilityPool = (preferred.length ? preferred : available).slice(0, 6);

  const baseWeekly = level === "beginner" ? 3 : level === "intermediate" ? 4 : 5;
  let recommendedWeekly = baseWeekly;
  if (goal === "weight_loss" || goal === "improve_endurance") recommendedWeekly += 1;
  if (goal === "improve_flexibility") recommendedWeekly -= 1;
  recommendedWeekly = clamp(recommendedWeekly, 2, 6);

  // Never schedule more sessions than the days the customer is willing to train.
  const weeklySessions = Math.max(1, Math.min(recommendedWeekly, days.length));
  const monthlySessions = weeklySessions * 4;
  const sessionMinutes = level === "advanced" ? 90 : 60;
  const weeksToShow = clamp(timeframeWeeks, 1, 4);

  const weeks: PlanWeek[] = [];
  for (let week = 1; week <= weeksToShow; week += 1) {
    const sessions: PlanSession[] = [];
    for (let index = 0; index < weeklySessions; index += 1) {
      const dayOfWeek = days[index % days.length];
      const period = periods[index % periods.length];
      const facility = pickFacility(
        facilityPool,
        period,
        sessionMinutes,
        week + index,
      );
      const slot = slotFor(period, sessionMinutes, facility);
      sessions.push({
        dayOfWeek,
        period,
        startTime: slot.startTime,
        endTime: slot.endTime,
        activity: pickActivity(goalProfile, facility, week + index),
        durationMinutes: sessionMinutes,
        facilityId: facility?.id ?? null,
        facilityName: facility?.name ?? null,
        facilityType: facility?.facility_type ?? null,
      });
    }
    weeks.push({
      week,
      focus: goalProfile.focus[(week - 1) % goalProfile.focus.length],
      sessions,
    });
  }

  const bmi = Math.round((weightKg / (heightCm / 100) ** 2) * 10) / 10;
  const bmiCategory =
    bmi < 18.5
      ? "Below healthy range"
      : bmi < 25
        ? "Healthy range"
        : bmi < 30
          ? "Above healthy range"
          : "High range";

  const notes: string[] = [];
  if (days.length < recommendedWeekly) {
    notes.push(
      `You picked ${days.length} preferred training day${days.length === 1 ? "" : "s"}, so the plan uses ${weeklySessions} session${weeklySessions === 1 ? "" : "s"} per week instead of the recommended ${recommendedWeekly}.`,
    );
  }
  if (level === "beginner") {
    notes.push("Keep at least one rest day between higher-effort sessions and stop if you feel sharp pain.");
  }
  if (age >= 50) {
    notes.push("Warm up for at least 10 minutes and choose low-impact options when your body needs it.");
  } else if (age <= 18) {
    notes.push("Focus on technique and keep sessions supervised until the movements feel easy.");
  }
  if (bmi >= 30) {
    notes.push("Choose low-impact options such as swimming or cycling when your joints feel sore.");
  }
  if (timeframeWeeks > 4) {
    notes.push(
      `The 4-week block above repeats ${Math.ceil(timeframeWeeks / 4)} times to cover your ${timeframeWeeks}-week target.`,
    );
  }
  if (goal === "weight_loss") {
    notes.push("Pair the plan with balanced meals and everyday movement for the best results.");
  }

  const classesRecommended = recommendClasses(
    classes,
    goalProfile,
    goal,
    level,
    periods,
  );

  return {
    version: 1,
    summary: {
      goalLabel: TRAINING_GOAL_LABELS[goal],
      levelLabel: capitalize(level),
      bmi,
      bmiCategory,
      weeklySessions,
      monthlySessions,
      sessionMinutes,
      timeframeWeeks,
      blocks: Math.max(1, Math.ceil(timeframeWeeks / 4)),
      intensity: goalProfile.intensity,
      focus: [...new Set(weeks.flatMap((week) => week.sessions.map((s) => s.activity)))].slice(0, 8),
      preferredPeriodLabels: periods.map((period) => TRAINING_PERIOD_LABELS[period]),
      notes,
    },
    weeks,
    classes: classesRecommended,
    trainers: recommendTrainers(classesRecommended),
  };
}

/** Safely parses the stored JSON so an old/foreign row cannot crash the page. */
function parsePlanContent(value: Json): TrainingPlanContent | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const content = value as unknown as TrainingPlanContent;
  if (
    content.version !== 1 ||
    !content.summary ||
    !Array.isArray(content.weeks) ||
    !Array.isArray(content.classes) ||
    !Array.isArray(content.trainers)
  ) {
    return null;
  }
  return content;
}

/** Latest generated plan for a customer, or null when none has been saved. */
export async function getLatestTrainingPlan(
  supabase: Client,
  customerId: string,
): Promise<TrainingPlanSnapshot | null> {
  const { data } = await supabase
    .schema("public")
    .from("training_plans")
    .select("*")
    .eq("customer_id", customerId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!data) return null;
  const content = parsePlanContent(data.plan_content);
  if (!content) return null;

  return { id: data.id, createdAt: data.created_at, content };
}
