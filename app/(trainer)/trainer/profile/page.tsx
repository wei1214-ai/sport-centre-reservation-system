import { requireTrainerRecord } from "@/lib/trainer";
import { PageHeader, InitialsAvatar, Pill } from "@/components/ui/primitives";
import {
  TrainerProfileForm,
  type TrainerProfileFormValues,
} from "@/components/trainer/profile-form";
import { relativeFromNow } from "@/lib/format";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { updateTrainerCertificateAction } from "@/lib/trainer-actions";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

export const metadata = { title: "Profile" };

export default async function TrainerProfilePage() {
  const { profile, trainer } = await requireTrainerRecord();
  const supabase = createSupabaseBrowserClient();

  const initial: TrainerProfileFormValues = {
    fullName: profile.full_name,
    phone: profile.phone ?? "",
    specialization: trainer.specialization ?? "",
    qualifications: trainer.qualifications ?? "",
    experienceYears: trainer.experience_years ?? 0,
    bio: trainer.bio ?? "",
    contactEmail: trainer.contact_email ?? "",
    contactPhone: trainer.contact_phone ?? "",
  };

  async function uploadCertificate(file: File) {
    const fileName = `${ctxTrainerId()}/${Date.now()}-${file.name.replace(/\s+/g, "_")}`;
    const { error } = await supabase.storage
      .from("trainer-certificates")
      .upload(fileName, file, { cacheControl: "3600" });
    if (error) {
      toast.error(error.message);
      return;
    }
    const { data } = supabase.storage.from("trainer-certificates").getPublicUrl(fileName);
    const res = await updateTrainerCertificateAction(data.publicUrl);
    if (res.ok) {
      toast.success(res.message ?? "Certificate uploaded");
    } else {
      toast.error(res.error ?? "Failed to save certificate");
    }
  }

  function ctxTrainerId() {
    return trainer.id;
  }

  async function removeCertificate() {
    if (!trainer.certificate_url) return;
    const res = await updateTrainerCertificateAction(null);
    if (res.ok) {
      toast.success(res.message ?? "Certificate removed");
    } else {
      toast.error(res.error ?? "Failed to remove certificate");
    }
  }

  return (
    <div className="grid gap-7">
      <PageHeader
        title="Profile"
        subtitle="Shown to customers when they look at your classes."
        slot={<Pill tone="brandSoft">Trainer</Pill>}
      />

      <div className="surface flex items-center gap-3.5 p-4">
        <InitialsAvatar name={profile.full_name} className="size-12 text-base" />
        <div className="min-w-0">
          <p className="text-[0.95rem] font-semibold text-ink">{profile.full_name}</p>
          <p className="text-[0.76rem] text-subtle">
            {profile.email} · joined {relativeFromNow(profile.created_at)}
          </p>
        </div>
        {trainer.certificate_url && (
          <div className="ml-auto flex flex-col items-end gap-1">
            <a
              href={trainer.certificate_url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[0.8rem] underline underline-offset-4 text-brand hover:text-brand/80"
            >
              View certificate
            </a>
            <Button
              variant="danger"
              size="sm"
              onClick={removeCertificate}
              className="px-2 py-1 text-[0.75rem]"
            >
              Remove
            </Button>
          </div>
        )}
      </div>

      {trainer.certificate_url ? null : (
        <div className="surface p-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const input = e.currentTarget.elements.namedItem("certificate") as HTMLInputElement | null;
              const file = input?.files?.[0];
              if (!file) return;
              if (!file.type.startsWith("image/") && file.type !== "application/pdf") {
                toast.error("Only images or PDF files are allowed.");
                return;
              }
              uploadCertificate(file);
            }}
            className="grid gap-3"
          >
            <div className="grid items-center gap-3">
              <label className="text-[0.8rem] font-medium text-ink">Certificate</label>
              <input
                name="certificate"
                type="file"
                accept="image/*,.pdf"
                className="block w-full text-sm text-ink file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-semibold file:bg-brand file:text-white hover:file:bg-brand/90"
              />
            </div>
            <p className="text-[0.72rem] text-subtle">
              Upload your teaching certificate or qualification document. Customers can view it on your class page.
            </p>
          </form>
        </div>
      )}

      <div className="surface p-5">
        <TrainerProfileForm initial={initial} />
      </div>
    </div>
  );
}
