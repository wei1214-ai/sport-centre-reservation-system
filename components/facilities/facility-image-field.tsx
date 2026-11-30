"use client";

import * as React from "react";
import Image from "next/image";
import { Building2, ImagePlus, Trash2, Undo2 } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { Field } from "@/components/ui/form-fields";
import {
  FACILITY_IMAGE_ACCEPT,
  validateFacilityImage,
} from "@/lib/facility-image";
import { cn } from "@/lib/utils";

/**
 * Photo picker for the facility dialog.
 *
 * The selected File is kept by the dialog and uploaded only on submit, so a
 * cancelled edit never leaves an object in Storage. Drag-and-drop and the file
 * picker share the same validation rules as the Storage bucket.
 */
export function FacilityImageField({
  existingUrl,
  file,
  remove,
  error,
  disabled,
  onSelect,
  onRemove,
  onRestore,
  onError,
}: {
  existingUrl: string;
  file: File | null;
  remove: boolean;
  error?: string | null;
  disabled?: boolean;
  onSelect: (file: File) => void;
  onRemove: () => void;
  onRestore: () => void;
  onError: (message: string | null) => void;
}) {
  const inputId = React.useId();
  const [dragging, setDragging] = React.useState(false);
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);
  const previewToken = React.useRef(0);

  const preview = file ? previewUrl : remove ? null : existingUrl || null;

  function accept(next: File | undefined | null) {
    if (!next || disabled) return;
    const invalid = validateFacilityImage(next);
    if (invalid) {
      onError(invalid);
      return;
    }
    onError(null);
    onSelect(next);

    // Read the picked file into a data URL for the preview. No object URL is
    // created, so there is nothing to revoke when the dialog closes.
    const token = ++previewToken.current;
    setPreviewUrl(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (token === previewToken.current && typeof reader.result === "string") {
        setPreviewUrl(reader.result);
      }
    };
    reader.onerror = () => {
      if (token === previewToken.current) setPreviewUrl(null);
    };
    reader.readAsDataURL(next);
  }

  return (
    <Field
      label="Facility photo"
      htmlFor={inputId}
      hint="JPG, PNG or WebP · up to 5 MB. Shown on the facility list and the details page."
      error={error ?? undefined}
    >
      <div
        onDragOver={(event) => {
          if (disabled) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          if (disabled) return;
          event.preventDefault();
          setDragging(false);
          accept(event.dataTransfer.files?.[0]);
        }}
        className={cn(
          "grid gap-3 rounded-[var(--radius-md)] border border-dashed border-line bg-page/40 p-3 transition-colors",
          dragging && "border-ink/30 bg-white",
          disabled && "opacity-60",
        )}
      >
        <div className="relative aspect-[16/9] w-full overflow-hidden rounded-[var(--radius-sm)] border border-line bg-[linear-gradient(135deg,#e7efff,#f0e6ff)]">
          {preview ? (
            <Image
              src={preview}
              alt="Facility photo preview"
              fill
              unoptimized
              sizes="(max-width: 640px) 100vw, 32rem"
              className="object-cover"
            />
          ) : (
            <span className="absolute inset-0 grid place-items-center text-ink/35">
              <span className="flex flex-col items-center gap-1.5">
                <Building2 className="size-8" strokeWidth={1.5} />
                <span className="text-[0.66rem] font-medium uppercase tracking-[0.14em]">
                  No photo yet
                </span>
              </span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor={inputId}
            className={cn(
              buttonVariants({ variant: "outline", size: "sm" }),
              "cursor-pointer",
              disabled && "pointer-events-none opacity-50",
            )}
          >
            <ImagePlus className="size-4" />
            {preview ? "Replace photo" : "Choose photo"}
          </label>
          <input
            id={inputId}
            type="file"
            accept={FACILITY_IMAGE_ACCEPT}
            className="sr-only"
            disabled={disabled}
            onChange={(event) => {
              accept(event.target.files?.[0]);
              // Allow choosing the same file again after a validation error.
              event.target.value = "";
            }}
          />
          {remove ? (
            <button
              type="button"
              onClick={onRestore}
              disabled={disabled}
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              <Undo2 className="size-4" />
              Keep photo
            </button>
          ) : preview || file ? (
            <button
              type="button"
              onClick={onRemove}
              disabled={disabled}
              className={cn(
                buttonVariants({ variant: "ghost", size: "sm" }),
                "text-danger hover:bg-danger-soft hover:text-danger",
              )}
            >
              <Trash2 className="size-4" />
              Remove
            </button>
          ) : null}
          <span className="min-w-0 truncate text-[0.72rem] text-subtle">
            {file
              ? file.name
              : remove
                ? "Photo will be removed when you save"
                : existingUrl
                  ? "Current photo"
                  : "Drag and drop or choose a file"}
          </span>
        </div>
      </div>
    </Field>
  );
}
