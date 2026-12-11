"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { z } from "zod";

import { failure, success, type ActionResult } from "@/lib/action-result";
import { requireRole } from "@/lib/auth";
import { deleteAuthUserCompletely } from "@/lib/supabase-admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  changePasswordSchema,
  customerFitnessSchema,
  customerProfileSchema,
  deleteAccountSchema,
  zodFieldErrors,
} from "@/lib/validators";

/**
 * Customer account Server Actions.
 *
 * Every action re-authenticates through requireRole("customer"), so the
 * profile id always comes from the signed-in session and never from the client.
 */

function friendlyDb(error: { message: string; code?: string }, entity: string) {
  const message = error.message ?? "";
  if (message.includes("duplicate key value")) {
    return `${entity} already exists.`;
  }
  if (message.includes("violates check constraint")) {
    return `The database rejected that ${entity.toLowerCase()}. Please check the values and try again.`;
  }
  return `${entity} could not be saved: ${message}`;
}

/* ----------------------------- Personal details ---------------------------- */

export async function updateCustomerProfileAction(
  input: z.input<typeof customerProfileSchema>,
): Promise<ActionResult> {
  const profile = await requireRole("customer");

  const parsed = customerProfileSchema.safeParse(input);
  if (!parsed.success) {
    return failure("Check the highlighted fields.", zodFieldErrors(parsed.error));
  }

  const values = parsed.data;
  const supabase = await createSupabaseServerClient();

  // The contact email lives on the profile row. The Supabase sign-in email is
  // managed by Auth and is deliberately not changed here.
  const { data, error } = await supabase
    .schema("public")
    .from("user_profiles")
    .update({
      full_name: values.fullName,
      email: values.email,
      phone: values.phone || null,
      gender: values.gender || null,
      date_of_birth: values.dateOfBirth || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", profile.id)
    .select("id")
    .maybeSingle();

  if (error) {
    // 23505 = another profile row already uses this contact email.
    if (error.code === "23505") {
      return failure(
        "That contact email is already used by another account. Please use a different one.",
      );
    }
    return failure(friendlyDb(error, "Profile"));
  }

  // An update that matches no row returns no error, so check explicitly.
  if (!data) {
    return failure("Your profile could not be found. Please sign in again.");
  }

  revalidatePath("/customer/profile");
  revalidatePath("/customer");
  return success("Personal details updated");
}

/* -------------------------------- Fitness --------------------------------- */

export async function updateCustomerFitnessAction(
  input: z.input<typeof customerFitnessSchema>,
): Promise<ActionResult> {
  const profile = await requireRole("customer");

  const parsed = customerFitnessSchema.safeParse(input);
  if (!parsed.success) {
    return failure("Check the highlighted fields.", zodFieldErrors(parsed.error));
  }

  const values = parsed.data;
  const supabase = await createSupabaseServerClient();

  const { error } = await supabase
    .schema("public")
    .from("customer_fitness_profiles")
    .upsert(
      {
        customer_id: profile.id,
        height_cm: values.heightCm === "" ? null : Number(values.heightCm),
        weight_kg: values.weightKg === "" ? null : Number(values.weightKg),
        fitness_level: values.fitnessLevel === "" ? null : values.fitnessLevel,
        fitness_goals: values.fitnessGoals || null,
        medical_conditions: values.medicalConditions || null,
        emergency_contact_name: values.emergencyContactName || null,
        emergency_contact_phone: values.emergencyContactPhone || null,
      },
      { onConflict: "customer_id" },
    );

  if (error) return failure(friendlyDb(error, "Fitness profile"));

  revalidatePath("/customer/profile");
  return success("Fitness details updated");
}

/* -------------------------------- Password -------------------------------- */

export async function changeCustomerPasswordAction(input: {
  currentPassword: string;
  password: string;
  confirmPassword: string;
}): Promise<ActionResult> {
  await requireRole("customer");

  const parsed = changePasswordSchema.safeParse(input);
  if (!parsed.success) {
    return failure("Check the highlighted fields.", zodFieldErrors(parsed.error));
  }

  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  const email = auth.user?.email;

  if (!auth.user || !email) {
    return failure("Your session has expired. Please sign in again.");
  }

  // Confirm the current password before changing it. This also refreshes the
  // session cookies on success.
  const { error: verifyError } = await supabase.auth.signInWithPassword({
    email,
    password: parsed.data.currentPassword,
  });

  if (verifyError) {
    return failure("Your current password is incorrect.");
  }

  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });

  if (error) return failure(error.message);

  return success("Password updated");
}

/**
 * Marks this customer's replies in one class as read (called when the chat
 * drawer opens). Drives the red badge on the customer Inquiries nav item.
 */
export async function markClassInquiriesReadAction(classId: string): Promise<ActionResult> {
  const profile = await requireRole("customer");
  const supabase = await createSupabaseServerClient();

  const { error } = await supabase
    .schema("public")
    .from("class_inquiries")
    .update({ customer_read_at: new Date().toISOString() })
    .eq("customer_id", profile.id)
    .eq("class_id", classId)
    .is("customer_read_at", null);
  if (error) return failure("Could not mark inquiries as read.");

  return success("Marked as read");
}

/**
 * Edits one of the customer's own question messages, as long as nobody has
 * replied to it yet (editing after a reply would strand the answer).
 * The header question/subject are kept in sync.
 */
export async function editMyMessageAction(
  messageId: string,
  body: string,
): Promise<ActionResult> {
  const profile = await requireRole("customer");
  const supabase = await createSupabaseServerClient();

  const text = body.trim();
  if (text.length < 1) return failure("Write a message.");
  if (text.length >= 100) return failure("Keep your message under 100 characters.");

  const { data: message } = await supabase
    .schema("public")
    .from("inquiry_messages")
    .select("id, inquiry_id, sender_role, sender_id")
    .eq("id", messageId)
    .maybeSingle();
  if (!message || message.sender_role !== "customer" || message.sender_id !== profile.id) {
    return failure("Message not found.");
  }

  const { data: inquiry } = await supabase
    .schema("public")
    .from("class_inquiries")
    .select("id, customer_id")
    .eq("id", message.inquiry_id)
    .maybeSingle();
  if (!inquiry || inquiry.customer_id !== profile.id) return failure("Inquiry not found.");

  const { data: reply } = await supabase
    .schema("public")
    .from("inquiry_messages")
    .select("id")
    .eq("inquiry_id", message.inquiry_id)
    .in("sender_role", ["assistant", "coach"])
    .limit(1)
    .maybeSingle();
  if (reply) {
    return failure("This question already has a reply and can't be edited.");
  }

  const now = new Date().toISOString();
  const { data: updated, error } = await supabase
    .schema("public")
    .from("inquiry_messages")
    .update({ body: text, edited_at: now })
    .eq("id", messageId)
    .eq("sender_id", profile.id)
    .select("id")
    .maybeSingle();
  if (error || !updated) return failure("Could not update this message.");

  await supabase
    .schema("public")
    .from("class_inquiries")
    .update({ message: text, subject: text.slice(0, 80) })
    .eq("id", message.inquiry_id);

  revalidatePath("/customer/inquiries");
  revalidatePath("/customer/classes");
  return success("Message updated");
}

/* ------------------------------ Delete account ----------------------------- */

/**
 * Anonymizes the customer and keeps the rows needed for audit.
 *
 * - Personal fields are overwritten and the profile is deactivated.
 * - Fitness, training-plan, notification and inquiry content is removed.
 * - Chat messages authored by the customer are redacted, not deleted, so the
 *   rest of a class conversation remains readable.
 * - Bookings, enrollments, payments, memberships and attendance stay intact.
 *
 * Afterwards the Auth identity is also removed (server secret key), so the
 * old email behaves like a never-registered address: sign-in fails as
 * invalid credentials and the email can be registered again as a fresh
 * account. Without a secret key configured, only the soft delete applies
 * and an administrator cleans the Auth user up later.
 */
export async function deleteCustomerAccountAction(input: {
  confirmation: string;
}): Promise<ActionResult> {
  const profile = await requireRole("customer");

  const parsed = deleteAccountSchema.safeParse(input);
  if (!parsed.success) {
    return failure("Check the highlighted fields.", zodFieldErrors(parsed.error));
  }

  const supabase = await createSupabaseServerClient();

  // One database transaction: remove personal child rows, then anonymize and
  // deactivate the profile. A failure rolls everything back.
  const { error } = await supabase.rpc("delete_my_customer_account");

  if (error) {
    return failure(
      "Your account could not be deleted. Please try again or contact an administrator.",
    );
  }

  // Remove the Auth identity too (best effort; needs the server secret key)
  // so the email is free to register again as a fresh account.
  await deleteAuthUserCompletely(profile.auth_user_id);

  await supabase.auth.signOut();
  revalidatePath("/customer");
  redirect("/login?deleted=1");
}
