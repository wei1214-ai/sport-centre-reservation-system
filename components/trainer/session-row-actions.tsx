"use client";

import * as React from "react";
import { Loader2, MoreHorizontal } from "lucide-react";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConfirmDialog } from "@/components/ui/tabs-dialog";
import { Button } from "@/components/ui/button";
import { cancelSessionAction } from "@/lib/trainer-actions";
import { useRefresh } from "@/lib/use-refresh";

export function SessionRowActions({
  session,
}: {
  session: {
    id: string;
    start_time: string;
    end_time: string;
    session_status: string;
  };
  facilities: { id: string; name: string; capacity: number | null; hourlyRate: number }[];
  facilityId?: string | null;
}) {
  const { isRefreshing, refresh } = useRefresh();
  const [busy, setBusy] = React.useState(false);
  const [confirmCancel, setConfirmCancel] = React.useState(false);
  const pending = busy || isRefreshing;

  const run = async (fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) => {
    setBusy(true);
    const res = await fn();
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error ?? "Something went wrong");
      return;
    }
    toast.success(res.message ?? "Done");
    refresh();
  };

  if (session.session_status !== "scheduled") return null;

  return (
    <div className="flex items-center justify-end gap-1.5">
      <Button
        variant="ghost"
        size="sm"
        className="hidden sm:inline-flex"
        disabled={pending}
        onClick={() => setConfirmCancel(true)}
      >
        {pending ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            Working…
          </>
        ) : (
          "Cancel session"
        )}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="iconSm" aria-label="More actions">
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem
            danger
            icon={<span className="block size-1.5 rounded-full bg-danger" />}
            onSelect={() => setConfirmCancel(true)}
          >
            Cancel session
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title="Cancel this session?"
        description="The session is cancelled and cannot be changed. Enrolled students are refunded their per-session share. This keeps the record for history."
        confirmLabel="Cancel & refund"
        danger
        onConfirm={async () => {
          setConfirmCancel(false);
          await run(() => cancelSessionAction(session.id));
        }}
      />
    </div>
  );
}