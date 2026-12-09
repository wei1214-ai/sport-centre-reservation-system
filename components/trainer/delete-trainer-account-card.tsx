"use client";

import * as React from "react";
import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form-fields";
import { deleteTrainerAccountAction } from "@/lib/trainer-actions";

/**
 * Self-service account deletion for trainers (mirrors the customer flow):
 * the user must type DELETE to confirm. In the database this is a soft
 * delete — the profile is anonymised and marked deleted, while classes,
 * sessions and payment history are kept for audit.
 */
export function DeleteTrainerAccountCard() {
  const [open, setOpen] = React.useState(false);
  const [confirmation, setConfirmation] = React.useState("");
  const [pending, startTransition] = React.useTransition();

  const confirmed = confirmation.trim().toUpperCase() === "DELETE";

  function handleDelete(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!confirmed) return;

    startTransition(async () => {
      const res = await deleteTrainerAccountAction();
      if (!res.ok) toast.error(res.error ?? "Could not delete your account.");
    });
  }

  return (
    <div className="surface grid gap-4 p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-danger-soft text-danger">
          <AlertTriangle className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="text-[0.95rem] font-medium text-ink">Delete account</p>
          <p className="mt-1 text-[0.83rem] leading-relaxed text-subtle">
            This is permanent and cannot be undone. Your personal details are
            removed, and you will be signed out.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger/15 bg-danger-soft/60 px-4 py-3.5">
        <p className="max-w-md text-[0.78rem] leading-relaxed text-danger">
          Classes, sessions, enrollments and payments stay in the system for
          audit, linked to an anonymized &ldquo;Deleted trainer&rdquo; profile.
        </p>
        <Button variant="danger" disabled={pending} onClick={() => setOpen(true)}>
          <Trash2 className="size-4" />
          Delete my account
        </Button>
      </div>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setConfirmation("");
        }}
      >
        <DialogContent
          title="Delete your account?"
          description="Your personal data will be removed and you will be signed out immediately. This cannot be undone."
        >
          <ul className="mb-5 grid gap-1.5 text-[0.8rem] leading-relaxed text-subtle">
            <li>• Name, phone, gender, date of birth and photo are cleared.</li>
            <li>• Trainer details, bio and certificate are removed.</li>
            <li>• Classes, sessions, enrollments and payments are retained for audit.</li>
          </ul>

          <form onSubmit={handleDelete} className="grid gap-4">
            <Field label="Type DELETE to confirm" htmlFor="trainerDeleteConfirmation" required>
              <Input
                id="trainerDeleteConfirmation"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                placeholder="DELETE"
                autoComplete="off"
                autoCapitalize="characters"
              />
            </Field>

            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
                disabled={pending}
              >
                Cancel
              </Button>
              <Button type="submit" variant="danger" disabled={!confirmed || pending}>
                {pending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    Deleting…
                  </>
                ) : (
                  "Delete account"
                )}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
