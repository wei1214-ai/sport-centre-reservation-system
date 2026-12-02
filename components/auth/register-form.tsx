"use client";

import * as React from "react";
import Link from "next/link";
import { format, subYears } from "date-fns";
import { Controller, useForm } from "react-hook-form";
import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";
import { AlertCircle, Loader2 } from "lucide-react";

import { RolePicker } from "@/components/auth/role-picker";
import { BackToStepButton, StepIndicator } from "@/components/auth/register-steps";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Field, Input, PasswordInput } from "@/components/ui/form-fields";
import { PhoneInput } from "@/components/ui/phone-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ADMIN_EMAIL_DOMAIN, GENDERS } from "@/lib/constants";
import { registerSchema } from "@/lib/validators";
import { registerAction, type AuthActionResult } from "@/lib/auth-actions";
import type { UserRole } from "@/types/database";

/* -------------------------------- Register -------------------------------- */

type RegisterValues = {
  fullName: string;
  email: string;
  phone: string;
  gender: string;
  dateOfBirth: string;
  role: UserRole;
  password: string;
  confirmPassword: string;
};

export function RegisterForm() {
  const [result, setResult] = React.useState<AuthActionResult | null>(null);
  const [step, setStep] = React.useState<1 | 2>(1);
  const [dobInvalid, setDobInvalid] = React.useState(false);
  const [checking, setChecking] = React.useState(false);
  const dobInvalidRef = React.useRef(false);
  const dobMin = React.useMemo(() => format(subYears(new Date(), 120), "yyyy-MM-dd"), []);
  const dobMax = React.useMemo(() => format(new Date(), "yyyy-MM-dd"), []);

  const handleDobValidity = React.useCallback((valid: boolean) => {
    dobInvalidRef.current = !valid;
    setDobInvalid(!valid);
  }, []);

  const form = useForm<RegisterValues>({
    resolver: standardSchemaResolver(registerSchema),
    shouldUnregister: false,
    defaultValues: {
      fullName: "",
      email: "",
      phone: "",
      gender: "",
      dateOfBirth: "",
      role: "customer",
      password: "",
      confirmPassword: "",
    },
  });

  const role = form.watch("role");

  const goToStepTwo = async () => {
    setResult(null);
    setChecking(true);
    try {
      const valid = await form.trigger([
        "role",
        "fullName",
        "email",
        "password",
        "confirmPassword",
      ]);
      if (valid) {
        dobInvalidRef.current = false;
        setDobInvalid(false);
        setStep(2);
      }
    } finally {
      setChecking(false);
    }
  };

  const onSubmit = form.handleSubmit(async (values) => {
    if (dobInvalidRef.current) {
      setStep(2);
      return;
    }
    setResult(null);
    const res = await registerAction(values);
    if (res.ok) {
      setResult(res);
      return;
    }
    setResult(res);
  });

  if (result?.ok) {
    return (
      <div className="grid gap-3">
        <div className="rounded-2xl bg-success-soft px-4 py-3.5 text-[0.85rem] text-success">
          <p className="font-medium">Almost there — confirm your email</p>
          <p className="mt-1 text-[0.82rem]">{result.message}</p>
        </div>
        <Link href="/login" className="justify-self-start">
          <Button variant="subtle">Back to sign in</Button>
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-3" noValidate>
      {result && !result.ok ? (
        <div className="flex items-start gap-2 rounded-2xl bg-danger-soft px-3.5 py-3 text-[0.82rem] text-danger">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{result.error}</span>
        </div>
      ) : null}

      <StepIndicator step={step} />

      {step === 1 ? (
        <>
          <div className="grid gap-2">
            <span className="eyebrow">Account type</span>
            <RolePicker
              value={role}
              compact
              allowAdmin={false}
              onChange={(r) => form.setValue("role", r)}
            />
            <p className="text-[0.72rem] text-subtle">
              Administrator accounts are provisioned by the centre&apos;s team.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Full name" required className="sm:col-span-2" error={form.formState.errors.fullName?.message}>
              <Input
                autoComplete="name"
                placeholder="e.g. Alex Tan"
                data-error={!!form.formState.errors.fullName}
                {...form.register("fullName")}
              />
            </Field>
            <Field label="Email" required className="sm:col-span-2" error={form.formState.errors.email?.message}>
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
                autoComplete="new-password"
                placeholder="At least 8 characters"
                data-error={!!form.formState.errors.password}
                {...form.register("password")}
              />
            </Field>
            <Field label="Confirm password" required error={form.formState.errors.confirmPassword?.message}>
              <PasswordInput
                autoComplete="new-password"
                data-error={!!form.formState.errors.confirmPassword}
                {...form.register("confirmPassword")}
              />
            </Field>
          </div>

          <Button
            type="button"
            size="lg"
            className="w-full"
            onClick={goToStepTwo}
            disabled={checking}
          >
            {checking ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Checking…
              </>
            ) : (
              "Continue"
            )}
          </Button>
        </>
      ) : (
        <>
          <p className="text-[0.85rem] leading-relaxed text-subtle">
            All fields are required to create your account.
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Phone" htmlFor="phone" required error={form.formState.errors.phone?.message}>
              <Controller
                control={form.control}
                name="phone"
                render={({ field }) => (
                  <PhoneInput
                    id="phone"
                    ref={field.ref}
                    autoComplete="tel"
                    placeholder="e.g. 011-2000 1010"
                    data-error={!!form.formState.errors.phone}
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                  />
                )}
              />
            </Field>
            <Field label="Gender" htmlFor="gender" required error={form.formState.errors.gender?.message}>
              <Controller
                control={form.control}
                name="gender"
                render={({ field }) => (
                  <Select
                    value={field.value || undefined}
                    onValueChange={field.onChange}
                  >
                    <SelectTrigger
                      id="gender"
                      onBlur={field.onBlur}
                      data-error={!!form.formState.errors.gender}
                    >
                      <SelectValue placeholder="Select…" />
                    </SelectTrigger>
                    <SelectContent>
                      {GENDERS.map((gender) => (
                        <SelectItem key={gender} value={gender}>
                          {gender}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
            <Field
              label="Date of birth"
              htmlFor="dateOfBirth"
              required
              error={
                dobInvalid
                  ? "Enter a valid date of birth"
                  : form.formState.errors.dateOfBirth?.message
              }
            >
              <Controller
                control={form.control}
                name="dateOfBirth"
                render={({ field }) => (
                  <DatePicker
                    id="dateOfBirth"
                    value={field.value}
                    onChange={field.onChange}
                    onValidityChange={handleDobValidity}
                    onBlur={field.onBlur}
                    min={dobMin}
                    max={dobMax}
                    data-error={
                      dobInvalid || !!form.formState.errors.dateOfBirth
                    }
                  />
                )}
              />
            </Field>
          </div>

          <div className="flex items-center justify-between gap-2">
            <BackToStepButton onBack={() => setStep(1)} />
            <Button type="submit" size="lg" className="flex-1 sm:flex-none" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Creating account…
                </>
              ) : (
                "Create account"
              )}
            </Button>
          </div>
        </>
      )}

      <p className="text-center text-[0.8rem] text-subtle">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-ink underline decoration-line underline-offset-4 hover:decoration-ink">
          Sign in
        </Link>
      </p>
    </form>
  );
}
