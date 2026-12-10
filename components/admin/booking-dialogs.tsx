"use client";

import * as React from "react";
import { CalendarPlus, Loader2, Play } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";

import { SlotPicker, type FacilityOption, type SlotValue } from "@/components/booking/slot-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form-fields";
import { ConfirmDialog } from "@/components/ui/tabs-dialog";
import {
  adminCancelBookingAction,
  adminCreateWalkInBookingAction,
  adminUpdateBookingAction,
  runDailyJobsAction,
} from "@/lib/booking-actions";
import { useRefresh } from "@/lib/use-refresh";
import { MAX_BOOKING_MINUTES } from "@/lib/slots";

function ErrorBox({ message }: { message: string | null }) {
  return message ? (
    <p className="rounded-2xl bg-danger-soft px-3.5 py-3 text-[0.8rem] text-danger">{message}</p>
  ) : null;
}

/** F5.13 / F5.14 - book on behalf of a walk-in customer. */
export function WalkInBookingDialog({
  facilities,
  today,
}: {
  facilities: FacilityOption[];
  today: string;
}) {
  const { isRefreshing, refresh } = useRefresh();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [name, setName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [ic, setIc] = React.useState("");
  const [slot, setSlot] = React.useState<SlotValue>({
    facilityId: facilities[0]?.id ?? "",
    date: today,
    startMin: null,
    durationMin: 60,
  });
  const pending = busy || isRefreshing;

  async function submit() {
    if (slot.startMin === null) return setError("Choose a start time.");
    setBusy(true);
    setError(null);
    const res = await adminCreateWalkInBookingAction({
      facilityId: slot.facilityId,
      date: slot.date,
      startMin: slot.startMin,
      durationMin: slot.durationMin,
      name,
      phone,
      ic,
    });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    toast.success(res.message ?? "Booking created");
    setOpen(false);
    setName("");
    setPhone("");
    setIc("");
    setSlot({ ...slot, startMin: null });
    refresh();
  }

  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={!facilities.length}>
        <CalendarPlus className="size-4" />
        Walk-in booking
      </Button>
      <Dialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
        <DialogContent
          title="Walk-in booking"
          description="Book a facility for a customer who is at the centre. Payment is taken at the counter."
        >
          <div className="grid gap-4">
            <ErrorBox message={error} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Customer name" required>
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" />
              </Field>
              <Field label="Phone number" required>
                <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="012-345 6789" />
              </Field>
              <Field label="IC number" required className="sm:col-span-2">
                <Input value={ic} onChange={(e) => setIc(e.target.value)} placeholder="900101-14-1234" />
              </Field>
            </div>
            <SlotPicker
              facilities={facilities}
              value={slot}
              onChange={setSlot}
              minDate={today}
              maxMinutes={MAX_BOOKING_MINUTES}
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
                Close
              </Button>
              <Button onClick={submit} disabled={pending || slot.startMin === null}>
                {pending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    Saving…
                  </>
                ) : (
                  "Create booking"
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** F5.15 / F5.16 - change or cancel a booking. */
export function AdminBookingActions({
  bookingId,
  label,
  facilities,
  initial,
  today,
  editable,
}: {
  bookingId: string;
  label: string;
  facilities: FacilityOption[];
  initial: { facilityId: string; date: string; durationMin: number };
  today: string;
  editable: boolean;
}) {
  const { isRefreshing, refresh } = useRefresh();
  const [editOpen, setEditOpen] = React.useState(false);
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [slot, setSlot] = React.useState<SlotValue>({ ...initial, startMin: null });
  const pending = busy || isRefreshing;

  async function save() {
    if (slot.startMin === null) return;
    setBusy(true);
    setError(null);
    const res = await adminUpdateBookingAction({
      bookingId,
      facilityId: slot.facilityId,
      date: slot.date,
      startMin: slot.startMin,
      durationMin: slot.durationMin,
    });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    toast.success(res.message ?? "Booking updated");
    setEditOpen(false);
    refresh();
  }

  async function cancel() {
    setBusy(true);
    const res = await adminCancelBookingAction(bookingId);
    setBusy(false);
    setCancelOpen(false);
    if (!res.ok) return toast.error(res.error);
    toast.success(res.message ?? "Booking cancelled");
    refresh();
  }

  if (!editable) return <span className="text-[0.75rem] text-subtle">—</span>;

  return (
    <div className="flex items-center gap-2">
      <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}>
        Edit
      </Button>
      <Button size="sm" variant="danger" onClick={() => setCancelOpen(true)}>
        Cancel
      </Button>

      <ConfirmDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Cancel this booking?"
        description={`${label} will be cancelled and the slot released.`}
        confirmLabel={busy ? "Cancelling…" : "Cancel booking"}
        danger
        onConfirm={cancel}
      />

      <Dialog open={editOpen} onOpenChange={(next) => !pending && setEditOpen(next)}>
        <DialogContent title="Edit booking" description={`${label} · change the facility, date or time.`}>
          <div className="grid gap-4">
            <ErrorBox message={error} />
            <SlotPicker
              facilities={facilities}
              value={slot}
              onChange={setSlot}
              minDate={today}
              maxMinutes={MAX_BOOKING_MINUTES}
              excludeBookingId={bookingId}
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setEditOpen(false)} disabled={pending}>
                Close
              </Button>
              <Button onClick={save} disabled={pending || slot.startMin === null}>
                {pending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    Saving…
                  </>
                ) : (
                  "Save changes"
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Runs booking reminders + unpaid-fee removal now (normally run daily). */
export function RunDailyJobsButton() {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const res = await runDailyJobsAction();
          if (!res.ok) toast.error(res.error);
          else toast.success(res.message ?? "Done");
          router.refresh();
        })
      }
    >
      {pending ? (
        <Loader2 className="size-4 animate-spin" />
      ) : (
        <Play className="size-4" />
      )}
      {pending ? "Running…" : "Run daily jobs"}
    </Button>
  );
}
