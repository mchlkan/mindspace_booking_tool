"use server";

import { redirect } from "next/navigation";
import { bookingInput, cancelBooking, createBooking, reportPaid, type BookingFailure } from "@/lib/booking";
import { allowAttempt, visitorIp } from "@/lib/rate-limit";

export type BookingFormState = {
  error?: string;
  fieldErrors?: Partial<Record<"fullName" | "email" | "paymentMethod" | "consent" | "matRequested", string>>;
  values?: { fullName: string; email: string; matRequested: boolean; paymentMethod: string; consent: boolean };
};

const FAILURE_MESSAGES: Record<BookingFailure, string> = {
  not_found: "This session isn't available for booking any more.",
  started: "This session has already started, so booking is closed.",
  full: "Sorry, the last spot was just taken. This session is now full.",
  mats_full: "The last mat was just taken. Untick the mat option to book with your own mat.",
  no_mats: "This session doesn't offer mats.",
  payment_method: "Please choose how you'd like to pay.",
  already_booked: "You're already booked for this session with this email.",
};

export async function bookSessionAction(
  _prev: BookingFormState,
  formData: FormData,
): Promise<BookingFormState> {
  const raw = {
    sessionId: String(formData.get("sessionId") ?? ""),
    privateSlug: (formData.get("privateSlug") as string | null) || undefined,
    fullName: String(formData.get("fullName") ?? ""),
    email: String(formData.get("email") ?? ""),
    matRequested: formData.get("matRequested") === "on",
    paymentMethod: (formData.get("paymentMethod") as string | null) || null,
    consent: formData.get("consent") === "on",
  };
  const values = {
    fullName: raw.fullName,
    email: raw.email,
    matRequested: raw.matRequested,
    paymentMethod: raw.paymentMethod ?? "",
    consent: raw.consent,
  };

  const parsed = bookingInput.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: BookingFormState["fieldErrors"] = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as keyof NonNullable<BookingFormState["fieldErrors"]>;
      if (key === "sessionId" as string) return { error: FAILURE_MESSAGES.not_found, values };
      fieldErrors[key] ??= issue.message;
    }
    return { fieldErrors, values };
  }

  if (!(await allowAttempt("booking", await visitorIp()))) {
    return { error: "Too many bookings from this device in a short time. Please wait a few minutes and try again.", values };
  }

  const result = await createBooking(parsed.data);
  if (!result.ok) {
    if (result.reason === "payment_method") {
      return { fieldErrors: { paymentMethod: FAILURE_MESSAGES.payment_method }, values };
    }
    return { error: FAILURE_MESSAGES[result.reason], values };
  }

  // No confirmation email: the booking page is the confirmation (see PRD-CHANGES.md).
  redirect(`/b/${result.token}?new=1`);
}

export async function reportPaidAction(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  await reportPaid(token);
  redirect(`/b/${token}`);
}

export async function cancelBookingAction(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const result = await cancelBooking(token);
  if (result.ok) redirect(`/b/${token}`);
  redirect(`/b/${token}/cancel?error=${result.reason}`);
}
