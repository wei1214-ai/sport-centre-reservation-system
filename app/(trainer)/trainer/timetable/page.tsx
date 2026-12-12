import { requireTrainerRecord, listTrainerSessions } from "@/lib/trainer";
import { listMyBookings, todayLocal } from "@/lib/booking";
import { PageHeader } from "@/components/ui/primitives";
import { TimetableView, type TimetableEntry } from "@/components/customer/timetable-view";

export const metadata = { title: "Timetable" };

export default async function TrainerTimetablePage() {
  const { profile, trainer, supabase } = await requireTrainerRecord();

  const [sessions, bookings, facilities] = await Promise.all([
    listTrainerSessions(supabase, trainer.id),
    listMyBookings(supabase, profile.id),
    supabase
      .schema("public")
      .from("facilities")
      .select("id, name, capacity, hourly_rate, status")
      .order("name"),
  ]);

  const facilityNames = new Map(facilities.data?.map((f) => [f.id, f.name]) ?? []);

  const sessionEntries: TimetableEntry[] = sessions.map((s) => ({
    id: s.id,
    kind: "class",
    title: s.classInfo?.title ?? "Class",
    subtitle: "Class session",
    facility:
      (s.bookingFacilityId ? facilityNames.get(s.bookingFacilityId) : undefined) ??
      (s.classInfo?.facility_id ? facilityNames.get(s.classInfo.facility_id) : undefined) ??
      "Venue to be confirmed",
    start: s.start_time,
    end: s.end_time,
    status: s.session_status,
  }));

  const bookingEntries: TimetableEntry[] = bookings.map((b) => ({
    id: b.id,
    kind: "booking",
    title: b.facilityName,
    subtitle: "Facility booking",
    facility: b.facilityName,
    start: b.start_time,
    end: b.end_time,
    status: b.displayStatus,
    reference: b.booking_reference,
  }));

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Timetable"
        subtitle="Your class sessions and facility bookings by week or month. Select an item for details."
      />
      <TimetableView items={[...sessionEntries, ...bookingEntries]} today={todayLocal()} />
    </div>
  );
}
