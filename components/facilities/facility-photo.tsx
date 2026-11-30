import Image from "next/image";
import { Building2 } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Facility photo with a themed placeholder.
 *
 * The parent element must be positioned (usually `relative`) because the image
 * fills it. Used by the catalogue card, the detail hero and the admin dialog
 * preview.
 */
export function FacilityPhoto({
  src,
  name,
  type,
  sizes,
  priority = false,
  zoomOnHover = false,
  className,
}: {
  src: string | null | undefined;
  name: string;
  type?: string | null;
  sizes: string;
  priority?: boolean;
  zoomOnHover?: boolean;
  className?: string;
}) {
  if (src) {
    return (
      <Image
        src={src}
        alt={type ? `${name} — ${type}` : name}
        fill
        sizes={sizes}
        priority={priority}
        className={cn(
          "object-cover",
          zoomOnHover && "transition-transform duration-500 group-hover:scale-[1.03]",
          className,
        )}
      />
    );
  }

  return (
    <div
      className={cn(
        "absolute inset-0 grid place-items-center bg-[linear-gradient(135deg,#e7efff,#f0e6ff)] text-ink/35",
        className,
      )}
    >
      <span className="flex flex-col items-center gap-1.5">
        <Building2 className="size-9" strokeWidth={1.5} />
        <span className="text-[0.66rem] font-medium uppercase tracking-[0.14em]">
          {type || "Facility"}
        </span>
      </span>
    </div>
  );
}
