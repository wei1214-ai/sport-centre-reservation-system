"use client";

import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export const FACILITY_IMAGE_BUCKET = "facility-images";
export const FACILITY_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const FACILITY_IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
type ImageType = (typeof IMAGE_TYPES)[number];

const EXTENSIONS: Record<ImageType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** UUID with a fallback for browsers that only expose it in secure contexts. */
function newObjectId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Client-side guard mirroring the bucket limits. Returns null when valid. */
export function validateFacilityImage(file: File): string | null {
  if (!IMAGE_TYPES.includes(file.type as ImageType)) {
    return "Choose a JPG, PNG or WebP image.";
  }
  if (file.size === 0) {
    return "That file is empty. Choose another image.";
  }
  if (file.size > FACILITY_IMAGE_MAX_BYTES) {
    return "Image must not exceed 5 MB.";
  }
  return null;
}

export type FacilityImageUpload =
  | { ok: true; url: string; path: string }
  | { ok: false; error: string };

/**
 * Uploads a facility photo and returns its public URL.
 *
 * A fresh UUID path is used for every upload, so replacing a photo never
 * serves a stale cached image and the previous object can be deleted safely.
 */
export async function uploadFacilityImage(file: File): Promise<FacilityImageUpload> {
  const invalid = validateFacilityImage(file);
  if (invalid) return { ok: false, error: invalid };

  const extension = EXTENSIONS[file.type as ImageType] ?? "jpg";
  const path = `facilities/${newObjectId()}.${extension}`;

  let supabase;
  try {
    supabase = createSupabaseBrowserClient();
  } catch {
    return {
      ok: false,
      error:
        "Photo storage is not configured. Check the Supabase environment variables and try again.",
    };
  }

  const { error } = await supabase.storage
    .from(FACILITY_IMAGE_BUCKET)
    .upload(path, file, {
      cacheControl: "31536000",
      contentType: file.type,
      upsert: false,
    });

  if (error) return { ok: false, error: friendlyStorageError(error.message) };

  const { data } = supabase.storage.from(FACILITY_IMAGE_BUCKET).getPublicUrl(path);
  return { ok: true, url: data.publicUrl, path };
}

/** Storage object path for a public facility image URL, or null if foreign. */
export function facilityImagePath(url: string | null | undefined): string | null {
  if (!url) return null;
  const marker = `/storage/v1/object/public/${FACILITY_IMAGE_BUCKET}/`;
  const index = url.indexOf(marker);
  if (index === -1) return null;
  const path = decodeURIComponent(url.slice(index + marker.length).split("?")[0] ?? "");
  return path || null;
}

/** Best-effort delete used when a photo is replaced or a save fails. */
export async function removeFacilityImage(url: string | null | undefined): Promise<void> {
  const path = facilityImagePath(url);
  if (!path) return;
  try {
    const supabase = createSupabaseBrowserClient();
    await supabase.storage.from(FACILITY_IMAGE_BUCKET).remove([path]);
  } catch {
    // An orphaned object is harmless; administrators can still replace it.
  }
}

function friendlyStorageError(message: string): string {
  const text = message.toLowerCase();

  if (text.includes("bucket not found")) {
    return "Photo storage is not set up yet. Apply supabase/migrations/20261127_facility_images.sql in Supabase, then try again.";
  }
  if (
    text.includes("row-level security") ||
    text.includes("unauthorized") ||
    text.includes("permission") ||
    text.includes("not allowed")
  ) {
    return "Only administrators can upload facility photos.";
  }
  if (text.includes("too large") || text.includes("maximum allowed size")) {
    return "Image must not exceed 5 MB.";
  }
  if (text.includes("mime") || text.includes("content type")) {
    return "Use a JPG, PNG or WebP image.";
  }

  return "The photo could not be uploaded. Please try again.";
}
