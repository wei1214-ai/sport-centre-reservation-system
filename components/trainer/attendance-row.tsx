"use client";

import * as React from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { markAttendanceAction } from "@/lib/trainer-actions";
import { useRefresh } from "@/lib/use-refresh";
import { cn } from "@/lib/utils";
import type { AttendanceStatus } from "@/types/database";

const OPTIONS: Array<{ key: AttendanceStatus | "not_marked"; label: string }> = [
  { key: "present", label: "Present" },
  { key: "late", label: "Late" },
  { key: "absent", label: "Absent" },
  { key: "not_marked", label: "Not marked" },
];

const currentTone: Record<string, string> = {
  present: "bg-success-soft text-success",
  late: "bg-warning-soft text-warning",
  absent: "bg-danger-soft text-danger",
};

export function AttendanceRow({
  sessionId,
  enrollmentId,
  name,
  email,
  current,
}: {
  sessionId: string;
  enrollmentId: string;
  name: string;
  email: string;
  current: AttendanceStatus | "not_marked";
}) {
  const { isRefreshing, refresh } = useRefresh();
  const [busy, setBusy] = React.useState(false);
  const [optimistic, setOptimistic] = React.useState<AttendanceStatus | "not_marked">(current);
  const pending = busy || isRefreshing;

  const pick = async (next: AttendanceStatus | "not_marked") => {
    setBusy(true);
    const previous = optimistic;
    setOptimistic(next);
    const res = await markAttendanceAction({ sessionId, enrollmentId, status: next });
    setBusy(false);
    if (!res.ok) {
      setOptimistic(previous);
      toast.error(res.error);
      return;
    }
    toast.success(
      next === "not_marked" ? "Attendance cleared" : `Marked as ${next}`,
    );
    refresh();
  };

  const label =
    optimistic === "not_marked" ? "Not marked" : optimistic.charAt(0).toUpperCase() + optimistic.slice(1);

  return (
    <div className="surface flex items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="truncate text-[0.88rem] font-semibold text-ink">{name}</p>
        <p className="truncate text-[0.72rem] text-subtle">{email}</p>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            disabled={pending}
            className="gap-2 enabled:gap-2"
          >
            <span
              className={cn(
                "inline-flex min-w-20 items-center justify-center rounded-full px-2 py-0.5 text-[0.72rem] font-semibold",
                currentTone[optimistic] ?? "bg-page text-subtle",
              )}
            >
              {label}
            </span>
            {pending ? (
              <Loader2 className="size-3.5 animate-spin text-subtle" />
            ) : (
              <ChevronDown className="size-3.5 text-subtle" />
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>Attendance</DropdownMenuLabel>
          {OPTIONS.map((option) => (
            <DropdownMenuItem
              key={option.key}
              active={optimistic === option.key}
              danger={option.key === "absent"}
              onSelect={() => pick(option.key)}
            >
              {option.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
