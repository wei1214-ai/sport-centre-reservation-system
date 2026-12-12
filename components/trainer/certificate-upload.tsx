"use client";

import * as React from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-fields";
import { useRefresh } from "@/lib/use-refresh";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  addTrainerCertificateAction,
  removeTrainerCertificateAction,
} from "@/lib/trainer-actions";

type Certificate = { name: string; url: string };

const MAX_CERTIFICATE_BYTES = 10 * 1024 * 1024;

/**
 * Certificate list + upload form for the trainer profile page.
 * Client component: file handling and the browser storage client cannot run
 * in the parent Server Component.
 */
export function CertificateUpload({
  trainerId,
  certificates,
}: {
  trainerId: string;
  certificates: Certificate[];
}) {
  const { refresh } = useRefresh();
  const [busy, setBusy] = React.useState("");
  const [name, setName] = React.useState("");

  async function uploadCertificate(file: File) {
    setBusy("upload");
    const supabase = createSupabaseBrowserClient();
    const fileName = `${trainerId}/${Date.now()}-${file.name.replace(/\s+/g, "_")}`;
    const { error } = await supabase.storage
      .from("trainer-certificates")
      .upload(fileName, file, { cacheControl: "3600" });
    if (error) {
      toast.error(error.message);
      setBusy("");
      return;
    }
    const { data } = supabase.storage.from("trainer-certificates").getPublicUrl(fileName);
    const res = await addTrainerCertificateAction({ name: name.trim(), url: data.publicUrl });
    setBusy("");
    if (res.ok) {
      toast.success(res.message ?? "Certificate uploaded");
      setName("");
      refresh();
    } else {
      toast.error(res.error ?? "Failed to save certificate");
    }
  }

  async function removeCertificate(url: string) {
    setBusy(url);
    const res = await removeTrainerCertificateAction(url);
    setBusy("");
    if (res.ok) {
      toast.success(res.message ?? "Certificate removed");
      refresh();
    } else {
      toast.error(res.error ?? "Failed to remove certificate");
    }
  }

  return (
    <div className="surface grid gap-4 p-5">
      <p className="font-medium text-ink">Certificates</p>

      {certificates.length ? (
        <div className="divide-y divide-line rounded-[1.2rem] border border-line bg-surface">
          {certificates.map((certificate) => (
            <div key={certificate.url} className="flex items-center justify-between gap-3 px-4 py-3">
              <a
                href={certificate.url}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 truncate text-[0.85rem] underline underline-offset-4 text-brand hover:text-brand/80"
              >
                {certificate.name}
              </a>
              <Button
                variant="danger"
                size="sm"
                className="shrink-0"
                disabled={busy !== ""}
                onClick={() => void removeCertificate(certificate.url)}
              >
                {busy === certificate.url ? "Removing…" : "Remove"}
              </Button>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-[0.8rem] text-subtle">No certificates yet.</p>
      )}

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
          if (file.size > MAX_CERTIFICATE_BYTES) {
            toast.error("File must not exceed 10 MB.");
            return;
          }
          void uploadCertificate(file);
        }}
        className="grid gap-3 border-t border-line pt-4"
      >
        <Field label="Certificate name" required>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Level 1 Badminton Coaching Certificate"
            maxLength={120}
            disabled={busy !== ""}
          />
        </Field>
        <label className="text-[0.8rem] font-medium text-ink">Certificate file</label>
        <input
          name="certificate"
          type="file"
          disabled={busy !== ""}
          accept="image/*,.pdf"
          className="block w-full text-sm text-ink file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:bg-white/60 file:text-ink hover:file:bg-white"
        />
        <p className="text-[0.72rem] text-subtle">
          Upload your teaching certificate or qualification document. Customers can view them on your class page.
        </p>
        <div>
          <Button type="submit" size="sm" disabled={busy !== ""}>
            {busy === "upload" ? "Uploading…" : "Add certificate"}
          </Button>
        </div>
      </form>
    </div>
  );
}
