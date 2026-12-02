"use client";

import * as React from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";
import { AlertCircle, Loader2 } from "lucide-react";

import { RolePicker } from "@/components/auth/role-picker";
import { Button } from "@/components/ui/button";
import { Field, Input, PasswordInput } from "@/components/ui/form-fields";
import { ADMIN_EMAIL_DOMAIN } from "@/lib/constants";
import { loginSchema, forgotPasswordSchema, resetPasswordSchema } from "@/lib/validators";
import {
  loginAction,
  forgotPasswordAction,
  updatePasswordAction,
  resendVerificationAction,
  type AuthActionResult,
} from "@/lib/auth-actions";
import type { UserRole } from "@/types/database";

/* --------------------------------- Login ---------------------------------- */

type LoginValues = {
  email: string;
  password: string;
  role: UserRole;
};

export function LoginForm({ nextPath }: { nextPath?: string }) {
  const [result, setResult] = React.useState<AuthActionResult | null>(null);
  const [resend, setResend] = React.useState<{
    status: "idle" | "sending" | "sent" | "error";
    message?: string;
  }>({ status: "idle" });

  const form = useForm<LoginValues>({
    resolver: standardSchemaResolver(loginSchema),
    defaultValues: { email: "", password: "", role: "customer" },
    mode: "onSubmit",
  });

  const role = form.watch("role");
  // `nextPath` is consumed by the server action redirect after sign-in.
  void nextPath;

  const onSubmit = form.handleSubmit(async (values) => {
    setResult(null);
    setResend({ status: "idle" });
    const res = await loginAction({ ...values, role: values.role });
    if (res.ok) return;
    setResult(res);
  });

  const handleResend = async () => {
    if (!result || result.ok) return;
    const email = result.email ?? form.getValues("email");
    setResend({ status: "sending" });
    const res = await resendVerificationAction({ email });
    setResend(
      res.ok
        ? { status: "sent", message: res.message }
        : { status: "error", message: res.error },
    );
  };

  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      {result && !result.ok ? (
        <div className="flex items-start gap-2 rounded-2xl bg-danger-soft px-3.5 py-3 text-[0.82rem] text-danger">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <div className="grid gap-2">
            <span>{result.error}</span>
            {result.unverified ? (
              <>
                <Button
                  type="button"
                  variant="subtle"
                  size="sm"
                  className="justify-self-start"
                  onClick={handleResend}
                  disabled={
                    resend.status === "sending" || resend.status === "sent"
                  }
                >
                  {resend.status === "sending" ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin" />
                      Sending…
                    </>
                  ) : resend.status === "sent" ? (
                    "Verification email sent"
                  ) : (
                    "Resend verification email"
                  )}
                </Button>
                {resend.message ? (
                  <span
                    className={
                      resend.status === "error"
                        ? "text-danger"
                        : "text-success"
                    }
                  >
                    {resend.message}
                  </span>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="grid gap-2">
        <span className="eyebrow">I am signing in as</span>
        <RolePicker value={role} compact onChange={(r) => form.setValue("role", r)} />
      </div>

      <Field label="Email" required error={form.formState.errors.email?.message}>
        <Input
          type="email"
          autoComplete="email"
          placeholder={role === "admin" ? `you@${ADMIN_EMAIL_DOMAIN}` : "you@example.com"}
          data-error={!!form.formState.errors.email}
          {...form.register("email")}
        />
        {role === "admin" && !form.formState.errors.email ? (
          <p className="text-[0.75rem] text-subtle">
            Administrator accounts must use a @{ADMIN_EMAIL_DOMAIN} email.
          </p>
        ) : null}
      </Field>

      <Field label="Password" required error={form.formState.errors.password?.message}>
        <PasswordInput
          autoComplete="current-password"
          placeholder="Your password"
          data-error={!!form.formState.errors.password}
          {...form.register("password")}
        />
      </Field>

      <div className="flex items-center justify-between">
        <Link
          href="/forgot-password"
          className="text-[0.8rem] font-medium text-ink hover:text-subtle"
        >
          Forgot password?
        </Link>
        <Link
          href="/register"
          className="text-[0.8rem] font-medium text-subtle hover:text-ink"
        >
          Create account
        </Link>
      </div>

      <Button type="submit" size="lg" disabled={form.formState.isSubmitting}>
        {form.formState.isSubmitting ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            Signing in…
          </>
        ) : (
          "Sign in"
        )}
      </Button>
    </form>
  );
}

/* ------------------------------ Forgot password ------------------------------ */

export function ForgotPasswordForm() {
  const [result, setResult] = React.useState<AuthActionResult | null>(null);

  const form = useForm<{ email: string }>({
    resolver: standardSchemaResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setResult(null);
    const res = await forgotPasswordAction(values);
    setResult(res);
  });

  if (result?.ok) {
    return (
      <div className="rounded-2xl bg-success-soft px-4 py-3.5 text-[0.85rem] text-success">
        {result.message}
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      {result && !result.ok ? (
        <div className="flex items-start gap-2 rounded-2xl bg-danger-soft px-3.5 py-3 text-[0.82rem] text-danger">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{result.error}</span>
        </div>
      ) : null}
      <Field label="Email" required error={form.formState.errors.email?.message}>
        <Input
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          data-error={!!form.formState.errors.email}
          {...form.register("email")}
        />
      </Field>
      <Button type="submit" size="lg" disabled={form.formState.isSubmitting}>
        {form.formState.isSubmitting ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            Sending…
          </>
        ) : (
          "Send reset link"
        )}
      </Button>
      <Link href="/login" className="text-center text-[0.8rem] text-subtle hover:text-ink">
        Back to sign in
      </Link>
    </form>
  );
}

/* ------------------------------ Reset password ------------------------------ */

export function ResetPasswordForm() {
  const [result, setResult] = React.useState<AuthActionResult | null>(null);

  const form = useForm<{ password: string; confirmPassword: string }>({
    resolver: standardSchemaResolver(resetPasswordSchema),
    defaultValues: { password: "", confirmPassword: "" },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setResult(null);
    const res = await updatePasswordAction(values);
    if (res.ok) return;
    setResult(res);
  });

  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      {result && !result.ok ? (
        <div className="flex items-start gap-2 rounded-2xl bg-danger-soft px-3.5 py-3 text-[0.82rem] text-danger">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{result.error}</span>
        </div>
      ) : null}
      <Field label="New password" required error={form.formState.errors.password?.message}>
        <PasswordInput
          autoComplete="new-password"
          placeholder="At least 8 characters"
          data-error={!!form.formState.errors.password}
          {...form.register("password")}
        />
      </Field>
      <Field label="Confirm new password" required error={form.formState.errors.confirmPassword?.message}>
        <PasswordInput
          autoComplete="new-password"
          data-error={!!form.formState.errors.confirmPassword}
          {...form.register("confirmPassword")}
        />
      </Field>
      <Button type="submit" size="lg" disabled={form.formState.isSubmitting}>
        {form.formState.isSubmitting ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            Updating…
          </>
        ) : (
          "Set new password"
        )}
      </Button>
    </form>
  );
}
