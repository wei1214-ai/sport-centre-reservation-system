import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

/**
 * Removes the Supabase Auth identity for an already-anonymised profile, using
 * the secret (service-role) key which only ever exists on the server.
 *
 * The profile row's `auth_user_id` link is cleared first, so the anonymised
 * audit row (and its bookings/payments) survives the Auth deletion whatever
 * the foreign-key behaviour is. After this, the old email behaves exactly
 * like a never-registered address: sign-in fails as invalid credentials and
 * the email can be registered again as a fresh account.
 *
 * Returns false (soft-delete only) when no secret key is configured, e.g. in
 * a local `.env.local` without it — an administrator can clean up later.
 */
function resolveAdmin(): {
  client: SupabaseClient<Database>;
  url: string;
  key: string;
} | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;

  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  }) as unknown as SupabaseClient<Database>;
  return { client, url, key };
}

/** Shared service-role client for server-only code (null when unconfigured). */
export function getSupabaseAdminClient(): SupabaseClient<Database> | null {
  return resolveAdmin()?.client ?? null;
}

export async function deleteAuthUserCompletely(
  authUserId: string | null | undefined,
): Promise<boolean> {
  if (!authUserId) return false;

  const admin = resolveAdmin();
  if (!admin) return false;

  try {
    await admin.client
      .schema("public")
      .from("user_profiles")
      .update({ auth_user_id: null })
      .eq("auth_user_id", authUserId);

    const response = await fetch(`${admin.url}/auth/v1/admin/users/${authUserId}`, {
      method: "DELETE",
      headers: { apikey: admin.key, Authorization: `Bearer ${admin.key}` },
    });
    return response.ok;
  } catch {
    return false;
  }
}
