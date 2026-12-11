import { NextResponse } from "next/server";

import { getCurrentProfile } from "@/lib/auth";
import { answerClassQuestion, buildInquiryTimeline } from "@/lib/class-inquiry";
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
  if (question.length < 1) {
    return NextResponse.json({ error: "Write a question." }, { status: 400 });
  }
  if (question.length >= 100) {
    return NextResponse.json(
      { error: "Keep your question under 100 characters." },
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

/** GET ?classId=xxx → this customer's inquiry history for that class, oldest first. */
export async function GET(request: Request) {
  const profile = await getCurrentProfile();
  if (!profile) {
    return NextResponse.json({ error: "Sign in to view inquiries." }, { status: 401 });
  }
  if (profile.role !== "customer") {
    return NextResponse.json({ error: "Only customers can view inquiries." }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const classId = searchParams.get("classId") ?? "";
  if (!classId) {
    return NextResponse.json({ error: "Missing class." }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .schema("public")
    .from("class_inquiries")
    .select("id, message, reply, source, inquiry_status, created_at, replied_at")
    .eq("customer_id", profile.id)
    .eq("class_id", classId)
    .order("created_at", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const rows = data ?? [];
  const { data: allMessages } = rows.length
    ? await supabase
        .schema("public")
        .from("inquiry_messages")
        .select("id, inquiry_id, sender_role, body, created_at, edited_at")
        .in(
          "inquiry_id",
          rows.map((row) => row.id),
        )
        .order("created_at", { ascending: true })
    : { data: [] as Array<{ id: string; inquiry_id: string; sender_role: string; body: string; created_at: string; edited_at: string | null }> };
  const messagesByInquiry = new Map<string, NonNullable<typeof allMessages>>();
  for (const m of allMessages ?? []) {
    const list = messagesByInquiry.get(m.inquiry_id) ?? [];
    list.push(m);
    messagesByInquiry.set(m.inquiry_id, list);
  }

  return NextResponse.json(
    rows.map((row) => ({
      id: row.id,
      message: row.message,
      reply: row.reply,
      source: row.source,
      status: row.inquiry_status,
      createdAt: row.created_at,
      repliedAt: row.replied_at,
      messages: buildInquiryTimeline(row, messagesByInquiry.get(row.id)),
    })),
  );
}
