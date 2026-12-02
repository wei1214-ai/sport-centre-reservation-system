"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { SlotPicker, type FacilityOption, type SlotValue } from "@/components/booking/slot-picker";
import { Button } from "@/components/ui/button";
import { Field, NativeSelect } from "@/components/ui/form-fields";
import { createBookingAction } from "@/lib/booking-actions";
import { PAYMENT_METHODS } from "@/lib/constants";
import { MAX_BOOKING_MINUTES } from "@/lib/slots";

export function BookingForm({
  facility,
  date,
  minDate,
}: {
  facility: FacilityOption;
  date: string;
  minDate: string;
}) {
  const router = useRouter();
  const [slot, setSlot] = React.useState<SlotValue>({
    facilityId: facility.id,
    date,
    startMin: null,
    durationMin: 60,
  });
  const [method, setMethod] = React.useState<string>(PAYMENT_METHODS[0]);
  const [error, setError] = React.useState<string | null>(null);
  const [reload, setReload] = React.useState(0);
  const [pending, startTransition] = React.useTransition();

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (slot.startMin === null) {
      setError("Choose a start time first.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await createBookingAction({
        facilityId: facility.id,
        date: slot.date,
        startMin: slot.startMin as number,
        durationMin: slot.durationMin,
        paymentMethod: method as (typeof PAYMENT_METHODS)[number],
      });
      setReload((n) => n + 1); // show the new booking (or a clash) in the grid
      if (!res.ok) {
        setError(res.error);
        return;
      }
      toast.success(res.message ?? "Booking confirmed");
      setSlot((s) => ({ ...s, startMin: null }));
      router.refresh();
    });
  };

  return (
    <form onSubmit={onSubmit} className="surface grid gap-5 p-5">
      {error ? (
        <p className="rounded-2xl bg-danger-soft px-3.5 py-3 text-[0.8rem] text-danger">{error}</p>
      ) : null}

      <SlotPicker
        facilities={[facility]}
        value={slot}
        onChange={setSlot}
        minDate={minDate}
        maxMinutes={MAX_BOOKING_MINUTES}
        lockFacility
        refreshKey={reload}
      />

      <Field label="Payment method">
        <NativeSelect value={method} onChange={(e) => setMethod(e.target.value)}>
          {PAYMENT_METHODS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </NativeSelect>
      </Field>

      <div className="flex justify-end border-t border-line pt-4">
        <Button type="submit" disabled={slot.startMin === null || pending}>
          {pending ? "Processing payment…" : "Pay & book"}
        </Button>
      </div>
    </form>
  );
}
