import { buildInquiryTimeline } from "@/lib/class-inquiry";
import { requireTrainerRecord, listTrainerInquiries, listCustomerProfileLabels } from "@/lib/trainer";
import { PageHeader, EmptyState } from "@/components/ui/primitives";
import { InquiriesList } from "@/components/trainer/inquiries-list";
import type { InquiryCardData } from "@/components/trainer/inquiry-card";

export const metadata = { title: "Inquiries" };

export default async function InquiriesPage() {
  const { profile, trainer, supabase } = await requireTrainerRecord();
  void profile;

  const inquiries = await listTrainerInquiries(supabase, trainer.id);
  const labels = await listCustomerProfileLabels(supabase, inquiries.map((i) => i.customer_id));

  const { data: allMessages } = inquiries.length
    ? await supabase
        .schema("public")
        .from("inquiry_messages")
        .select("id, inquiry_id, sender_role, body, created_at, edited_at")
        .in(
          "inquiry_id",
          inquiries.map((i) => i.id),
        )
        .order("created_at", { ascending: true })
    : { data: [] as Array<{ id: string; inquiry_id: string; sender_role: string; body: string; created_at: string; edited_at: string | null }> };
  const messagesByInquiry = new Map<string, NonNullable<typeof allMessages>>();
  for (const m of allMessages ?? []) {
    const list = messagesByInquiry.get(m.inquiry_id) ?? [];
    list.push(m);
    messagesByInquiry.set(m.inquiry_id, list);
  }

  const data: InquiryCardData[] = inquiries.map((inquiry) => {
    const label = labels.get(inquiry.customer_id);
    return {
      id: inquiry.id,
      subject: inquiry.subject,
      message: inquiry.message,
      reply: inquiry.reply,
      inquiry_status: inquiry.inquiry_status,
      source: inquiry.source,
      read_at: inquiry.read_at,
      messages: buildInquiryTimeline(inquiry, messagesByInquiry.get(inquiry.id)),
      created_at: inquiry.created_at,
      replied_at: inquiry.replied_at,
      classTitle: inquiry.classTitle,
      customerName: label?.full_name ?? "Customer",
      customerEmail: label?.email ?? "",
    };
  });

  return (
    <div className="grid gap-7">
      <PageHeader
        title="Inquiries"
        subtitle="Pre-enrollment questions from customers. Replies notify the customer."
      />
      {data.length ? (
        <InquiriesList inquiries={data} />
      ) : (
        <EmptyState
          className="border-dashed"
          title="No inquiries yet"
          description="When a customer asks about one of your classes before enrolling, the question shows up here."
        />
      )}
    </div>
  );
}
