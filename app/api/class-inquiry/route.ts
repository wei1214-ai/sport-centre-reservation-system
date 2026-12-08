import { NextResponse } from "next/server";

import { getCurrentProfile } from "@/lib/auth";
import { answerClassQuestion } from "@/lib/class-inquiry";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** POST { classId, question } → { answer, escalated }. */
export async function POST(request: Request) {
  const profile = await getCurrentProfile();
  if (!profile) {
    return NextResponse.json({ error: "Sign in to ask a question." }, { status: 401 });
  }
  if (profile.role !== "customer") {
    return NextResponse.json({ error: "Only customers can ask about classes." }, { status: 403 });
  }

  let body: { classId?: unknown; question?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const classId = typeof body.classId === "string" ? body.classId : "";
  const question = typeof body.question === "string" ? body.question.trim() : "";

  if (!classId) {
    return NextResponse.json({ error: "Missing class." }, { status: 400 });
  }
  if (question.length < 3 || question.length > 300) {
    return NextResponse.json(
      { error: "Keep your question between 3 and 300 characters." },
      { status: 400 },
    );
  }

  const supabase = await createSupabaseServerClient();
  const result = await answerClassQuestion({
    supabase,
    classId,
    customerId: profile.id,
    question,
  });

  return NextResponse.json(result);
}
