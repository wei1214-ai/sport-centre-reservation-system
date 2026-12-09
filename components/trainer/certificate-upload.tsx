"use client";

import * as React from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-fields";
import { useRefresh } from "@/lib/use-refresh";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { updateTrainerCertificateAction } from "@/lib/trainer-actions";

/**
 * Certificate upload/remove for the trainer profile page.
 * Client component: file handling and the browser storage client cannot run
 * in the parent Server Component.
 */
export function CertificateUpload({
  trainerId,
  certificateUrl,
  certificateName,
}: {
  trainerId: string;
  certificateUrl: string | null;
  certificateName: string | null;
}) {
  const { refresh } = useRefresh();
  const [busy, setBusy] = React.useState(false);
  const [name, setName] = React.useState(certificateName ?? "");

  async function uploadCertificate(file: File) {
    setBusy(true);
    const supabase = createSupabaseBrowserClient();
    const fileName = `${trainerId}/${Date.now()}-${file.name.replace(/\s+/g, "_")}`;
    const { error } = await supabase.storage
      .from("trainer-certificates")
      .upload(fileName, file, { cacheControl: "3600" });
    if (error) {
      toast.error(error.message);
      setBusy(false);
      return;
    }
    const { data } = supabase.storage.from("trainer-certificates").getPublicUrl(fileName);
    const res = await updateTrainerCertificateAction(data.publicUrl, name.trim());
    setBusy(false);
    if (res.ok) {
      toast.success(res.message ?? "Certificate uploaded");
      refresh();
    } else {
      toast.error(res.error ?? "Failed to save certificate");
    }
  }

  async function removeCertificate() {
    if (!certificateUrl) return;
    setBusy(true);
    const res = await updateTrainerCertificateAction(null, null);
    setBusy(false);
    if (res.ok) {
      toast.success(res.message ?? "Certificate removed");
      refresh();
    } else {
      toast.error(res.error ?? "Failed to remove certificate");
    }
  }

  if (certificateUrl) {
    return (
      <div className="surface flex items-center justify-between gap-3 p-4">
        <a
          href={certificateUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[0.85rem] underline underline-offset-4 text-brand hover:text-brand/80"
        >
          {certificateName || "View certificate"}
        </a>
        <Button variant="danger" size="sm" disabled={busy} onClick={removeCertificate}>
          {busy ? "Removing…" : "Remove certificate"}
        </Button>
      </div>
    );
  }

  return (
    <div className="surface p-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const input = e.currentTarget.elements.namedItem("certificate") as HTMLInputElement | null;
          const file = input?.files?.[0];
          if (!name.trim()) {
            toast.error("Enter the certificate name.");
            return;
          }
          if (!file) return;
          if (!file.type.startsWith("image/") && file.type !== "application/pdf") {
            toast.error("Only images or PDF files are allowed.");
            return;
          }
          void uploadCertificate(file);
        }}
        className="grid gap-3"
      >
        <Field label="Certificate name" required>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Level 1 Badminton Coaching Certificate"
            maxLength={120}
            disabled={busy}
          />
        </Field>
        <label className="text-[0.8rem] font-medium text-ink">Certificate file</label>
        <input
          name="certificate"
          type="file"
          disabled={busy}
          accept="image/*,.pdf"
          className="block w-full text-sm text-ink file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:bg-white/60 file:text-ink hover:file:bg-white"
        />
        <p className="text-[0.72rem] text-subtle">
          Upload your teaching certificate or qualification document. Customers can view it on your class page.
        </p>
        <div>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? "Uploading…" : "Upload certificate"}
          </Button>
        </div>
      </form>
    </div>
  );
}
