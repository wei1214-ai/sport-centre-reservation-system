"use client";

import * as React from "react";
import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";

import { Button, type ButtonProps } from "@/components/ui/button";

type SubmitButtonProps = ButtonProps & {
  pendingLabel?: string;
  /**
   * Explicit pending flag for forms that submit through `onSubmit`
   * (react-hook-form). `useFormStatus` only tracks `<form action={...}>`,
   * so those forms have to pass this or the spinner never appears.
   */
  pending?: boolean;
};

export function SubmitButton({
  children,
  pendingLabel = "Working…",
  pending: pendingProp,
  disabled,
  ...props
}: SubmitButtonProps) {
  const formStatus = useFormStatus();
  const pending = pendingProp ?? formStatus.pending;
  return (
    <Button type="submit" disabled={disabled || pending} {...props}>
      {pending ? (
        <>
          <Loader2 className="size-4 animate-spin" />
          {pendingLabel}
        </>
      ) : (
        children
      )}
    </Button>
  );
}
