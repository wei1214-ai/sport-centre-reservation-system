"use client";

import * as React from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/tabs-dialog";
import { cancelClassAction } from "@/lib/trainer-actions";
import { useRefresh } from "@/lib/use-refresh";

/**
 * Cancels a whole class (there is no archive / reactivate):
 * all scheduled sessions and their facility bookings are cancelled,
 * active students are refunded per cancelled session and withdrawn.
 */
export function CancelClassButton({
  classId,
  classTitle,
  status,
}: {
  classId: string;
  classTitle?: string;
  status: string;
}) {
  const { isRefreshing, refresh } = useRefresh();
  const [busy, setBusy] = React.useState(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const pending = busy || isRefreshing;

  if (status === "cancelled") return null;

  async function onConfirm() {
    setConfirmOpen(false);
    setBusy(true);
    const res = await cancelClassAction(classId);
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error ?? "Something went wrong");
      return;
    }
    toast.success(res.message ?? "Class cancelled");
    refresh();
  }

  return (
    <>
      <Button
        type="button"
        variant="danger"
        size="sm"
        disabled={pending}
        onClick={() => setConfirmOpen(true)}
      >
        {pending ? "Working…" : "Cancel class"}
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Cancel ${classTitle ?? "this class"}?`}
        description="All upcoming sessions are cancelled and their facility bookings released. Enrolled students are refunded their per-session share for cancelled sessions and withdrawn. This cannot be undone."
        confirmLabel="Cancel class"
        danger
        onConfirm={onConfirm}
      />
    </>
  );
}
