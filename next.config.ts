import type { NextConfig } from "next";

/**
 * Facility photos are served from the Supabase Storage host. Allowing only
 * that host keeps next/image from proxying arbitrary remote URLs.
 */
function supabaseImageHost(): string | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) return null;
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

const imageHost = supabaseImageHost();

const nextConfig: NextConfig = {
  devIndicators: {
    position: "bottom-left",
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  images: imageHost
    ? {
        remotePatterns: [
          {
            protocol: "https",
            hostname: imageHost,
            pathname: "/storage/v1/object/public/facility-images/**",
          },
        ],
      }
    : undefined,
};

export default nextConfig;
