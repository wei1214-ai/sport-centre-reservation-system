"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  zodFieldErrors,
  type FieldErrors,
} from "@/lib/validators";
import { roleHome } from "@/lib/auth";
import type { UserRole } from "@/types/database";

export type AuthActionResult =
  | { ok: true; message?: string; needsConfirmation?: boolean; email?: string }
  | {
      ok: false;
      error: string;
      fieldErrors?: FieldErrors;
      /** True when sign-in failed only because the email is not confirmed yet. */
      unverified?: boolean;
      /** Address to resend the verification link to. */
      email?: string;
    };

/**
 * Shown whenever a sign-up is attempted with an email that already has an
 * account. Supabase deliberately hides this when email confirmation is on, so
 * the UI has to explain it clearly.
 */
const EMAIL_TAKEN_MESSAGE =
  "This email is already registered. Sign in or reset your password.";

function friendlyAuthError(message: string): string {
  if (/Invalid login credentials/i.test(message)) {
    return "Email or password is incorrect.";
  }
  if (/#?42P01|relation .* does not exist/i.test(message)) {
    return "Your account record could not be created. Please contact an administrator.";
  }
  if (/too many requests|over_?request/i.test(message)) {
    return "Too many attempts. Please wait a moment and try again.";
  }
  if (/email not confirmed/i.test(message)) {
    return "This email hasn't been confirmed yet. Please check your inbox for the confirmation link.";
  }
  return message;
}

async function getOrigin() {
  const hdrs = await headers();
  const proto = hdrs.get("x-forwarded-proto") ?? "http";
  const host = hdrs.get("host") ?? "localhost:3000";
  return `${proto}://${host}`;
}

/* --------------------------------- Login --------------------------------- */

export async function loginAction(input: {
  email: string;
  password: string;
  role: UserRole;
}): Promise<AuthActionResult> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Check the highlighted fields.", fieldErrors: zodFieldErrors(parsed.error) };
  }

  const supabase = await createSupabaseServerClient();
  const { data: signIn, error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    const unverified =
      error.code === "email_not_confirmed" ||
      /email not confirmed/i.test(error.message);
    return {
      ok: false,
      error: friendlyAuthError(error.message),
      unverified,
      ...(unverified ? { email: parsed.data.email } : {}),
    };
  }

  // Verify the profile exists and belongs to a role account. `signInWithPassword`
  // already returns the authenticated user, so no extra network round-trip.
  if (!signIn.user) {
    return { ok: false, error: "Session could not be established. Please try again." };
  }

  const { data: profile } = await supabase
    .schema("public")
    .from("user_profiles")
    .select("id, role, is_active")
    .eq("auth_user_id", signIn.user.id)
    .maybeSingle();

  if (!profile) {
    await supabase.auth.signOut();
    return {
      ok: false,
      error: "This sign-in has no profile record yet. Please register an account first.",
    };
  }

  if (!profile.is_active) {
    await supabase.auth.signOut();
    return { ok: false, error: "This account is deactivated. Please contact an administrator." };
  }

  // Redirect is based on the ACTUAL profile role, never on client input.
  redirect(roleHome(profile.role));
}

export async function logoutAction(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/login");
}

/* ------------------------------- Verify email ----------------------------- */

/**
 * Re-sends the sign-up confirmation email. Used by the "Resend verification
 * email" action shown when signInWithPassword rejects an unconfirmed address.
 */
export async function resendVerificationAction(input: {
  email: string;
}): Promise<AuthActionResult> {
  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Enter the email address you registered with." };
  }

  const supabase = await createSupabaseServerClient();
  const origin = await getOrigin();
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: parsed.data.email,
    options: { emailRedirectTo: `${origin}/auth/confirm` },
  });

  if (error) {
    if (/already confirmed/i.test(error.message)) {
      return {
        ok: false,
        error: "This email is already confirmed. You can sign in now.",
      };
    }
    if (/too many requests|over_?request|rate limit/i.test(error.message)) {
      return {
        ok: false,
        error: "Too many requests. Please wait a minute, then try again.",
      };
    }
    return { ok: false, error: friendlyAuthError(error.message) };
  }

  return {
    ok: true,
    message: `Verification email sent to ${parsed.data.email}. Check your inbox and spam folder.`,
  };
}

/* -------------------------------- Register -------------------------------- */

export async function registerAction(input: {
  fullName: string;
  email: string;
  phone: string;
  gender: string;
  dateOfBirth: string;
  role: UserRole;
  password: string;
  confirmPassword: string;
}): Promise<AuthActionResult> {
  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Check the highlighted fields.", fieldErrors: zodFieldErrors(parsed.error) };
  }
  const values = parsed.data;

  // Option A: public sign-up can never create an administrator. Admin rows are
  // provisioned by an existing administrator (SQL editor or admin tooling).
  if (values.role === "admin") {
    return {
      ok: false,
      error:
        "Administrator accounts are created by an existing administrator, not through public sign-up.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const origin = await getOrigin();

  const { data, error } = await supabase.auth.signUp({
    email: values.email,
    password: values.password,
    options: {
      emailRedirectTo: `${origin}/auth/confirm`,
      data: {
        full_name: values.fullName,
        role: values.role,
        phone: values.phone || null,
        gender: values.gender || null,
        date_of_birth: values.dateOfBirth || null,
      },
    },
  });

  if (error) {
    if (/already registered|user already exists/i.test(error.message)) {
      return { ok: false, error: EMAIL_TAKEN_MESSAGE };
    }
    return { ok: false, error: friendlyAuthError(error.message) };
  }

  const authUser = data.user;
  if (!authUser) {
    return { ok: false, error: "Registration failed. Please try again." };
  }

  // With email confirmation enabled, Supabase returns a placeholder user (an id
  // that is not in auth.users, and an empty identities array) when the email is
  // already taken. No auth.users row is inserted, so the profile trigger never
  // runs; answer with the real reason instead of a false confirmation prompt.
  if (authUser.identities?.length === 0) {
    return { ok: false, error: EMAIL_TAKEN_MESSAGE };
  }

  // The public.user_profiles row (and the trainers detail row for trainers) is
  // created by the AFTER INSERT trigger on auth.users, synchronously, before
  // this call returns. No client-side insert is needed or permitted: RLS has no
  // INSERT policy on those tables.

  if (!data.session) {
    return {
      ok: true,
      needsConfirmation: true,
      email: values.email,
      message: "Please check your inbox for a confirmation email, then sign in.",
    };
  }

  redirect(roleHome(values.role));
}

/* --------------------------------- Password -------------------------------- */

export async function forgotPasswordAction(input: {
  email: string;
}): Promise<AuthActionResult> {
  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Check the highlighted fields.",
      fieldErrors: zodFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const origin = await getOrigin();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${origin}/auth/confirm?next=${encodeURIComponent("/reset-password")}`,
  });

  if (error) {
    return { ok: false, error: friendlyAuthError(error.message) };
  }

  return {
    ok: true,
    message: "If an account exists for this email, a reset link is on its way.",
  };
}

export async function updatePasswordAction(input: {
  password: string;
  confirmPassword: string;
}): Promise<AuthActionResult> {
  const parsed = resetPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Check the highlighted fields.",
      fieldErrors: zodFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });

  if (error) {
    return { ok: false, error: friendlyAuthError(error.message) };
  }

  redirect("/login?reset=success");
}

/**
 * Exchanges an email confirmation / recovery code for a signed-in session.
 * Used by the /auth/confirm Route Handler.
 */
export async function exchangeCodeForSession(code: string): Promise<Session | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return null;
  return data.session;
}

export type { AuthChangeEvent as SupabaseAuthChangeEvent };
