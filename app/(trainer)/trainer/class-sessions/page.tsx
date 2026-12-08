import { requireTrainerRecord, listTrainerSessions, listTrainerClasses } from "@/lib/trainer";
import { PageHeader, EmptyState, Pill } from "@/components/ui/primitives";
import { ClassSessionsList, type SessionRowData } from "@/components/trainer/class-sessions-list";
import { SessionDialog } from "@/components/trainer/session-dialogs";

export const metadata = { title: "Class sessions" };

export default async function ClassSessionsPage() {
  const { trainer, supabase } = await requireTrainerRecord();

  const [classes, allSessions, facilities] = await Promise.all([
    listTrainerClasses(supabase, trainer.id),
    listTrainerSessions(supabase, trainer.id),
    supabase.schema("public").from("facilities").select("id, name, capacity, hourly_rate, status").eq("status", "available").order("name"),
  ]);

  const sessionGroups = {
    upcoming: allSessions.filter((s) => s.session_status === "scheduled" && new Date(s.end_time) >= new Date()),
    past: allSessions.filter((s) => s.session_status === "scheduled" && new Date(s.end_time) < new Date()),
    cancelled: allSessions.filter((s) => s.session_status === "cancelled"),
  };

  const facilityNames = new Map(facilities.data?.map((f) => [f.id, f.name]) ?? []);
  const facilityOptions = (facilities.data ?? []).map((f) => ({
    id: f.id,
    name: f.name,
    capacity: f.capacity,
    hourlyRate: f.hourly_rate,
  }));
  const activeClasses = classes
    .filter((c) => c.status === "active")
    .map((c) => ({
      id: c.id,
      title: c.title,
      status: c.status,
      monthlyFee: c.fee,
    }));

  const mapGroup = (rows: Awaited<ReturnType<typeof listTrainerSessions>>): SessionRowData[] =>
    rows.map((row) => ({
      id: row.id,
      start_time: row.start_time,
      end_time: row.end_time,
      session_status: row.session_status,
      classId: row.class_id,
      classTitle: row.classInfo?.title ?? "Class",
      facilityName: row.classInfo?.facility_id
        ? facilityNames.get(row.classInfo.facility_id) ?? null
        : null,
      facilityId: row.bookingFacilityId ?? row.classInfo?.facility_id ?? null,
    }));

  const groups = {
    upcoming: mapGroup(sessionGroups.upcoming),
    past: mapGroup(sessionGroups.past),
    cancelled: mapGroup(sessionGroups.cancelled),
  };

  return (
    <div className="grid gap-7">
      <PageHeader
        title="Class sessions"
        subtitle="Sessions reserve their facility — conflicts with bookings and maintenance are rejected server-side."
        slot={
          activeClasses.length ? (
            <SessionDialog mode="create" classes={activeClasses} facilities={facilityOptions} triggerLabel="Schedule sessions" />
          ) : (
            <Pill tone="neutral">Create a class first</Pill>
          )
        }
      />

      {classes.length ? (
        <ClassSessionsList groups={groups} classOptions={activeClasses} facilities={facilityOptions} />
      ) : (
        <EmptyState
          className="border-dashed"
          title="No classes yet"
          description="Create a class under My Classes, then schedule its sessions here."
        />
      )}
    </div>
  );
}
