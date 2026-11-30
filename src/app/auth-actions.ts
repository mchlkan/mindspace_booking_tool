"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  clearSessionCookie,
  deleteSession,
  passwordProblem,
  SESSION_COOKIE,
  setPasswordWithLink,
  setSessionCookie,
  signInWithPassword,
} from "@/lib/auth";
import { allowAttempt, visitorIp } from "@/lib/rate-limit";

const SLOW_DOWN = "Too many attempts from this device. Please wait 15 minutes and try again.";

export type AuthFormState = {
  error?: string;
  fieldErrors?: Partial<Record<"email" | "password" | "confirm", string>>;
  values?: { email?: string };
};

export async function signInAction(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) {
    return {
      fieldErrors: {
        ...(email ? {} : { email: "Please enter your email." }),
        ...(password ? {} : { password: "Please enter your password." }),
      },
      values: { email },
    };
  }

  if (!(await allowAttempt("signIn", await visitorIp()))) return { error: SLOW_DOWN, values: { email } };

  const result = await signInWithPassword(email, password);
  if (!result.ok) {
    return {
      error:
        result.reason === "locked"
          ? "Too many wrong attempts. Please wait 15 minutes, or ask an admin for a reset link."
          : "Email or password is wrong.",
      values: { email },
    };
  }
  await setSessionCookie(result.sessionToken, result.expiresAt);
  redirect("/dashboard");
}

export async function setPasswordAction(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const token = String(formData.get("token") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const problem = passwordProblem(password);
  if (problem) return { fieldErrors: { password: problem } };
  if (password !== confirm) return { fieldErrors: { confirm: "The two passwords don't match." } };

  if (!(await allowAttempt("setPassword", await visitorIp()))) return { error: SLOW_DOWN };

  const session = await setPasswordWithLink(token, password);
  if (!session) return { error: "This link has expired or was already used. Ask an admin for a new one." };
  await setSessionCookie(session.sessionToken, session.expiresAt);
  redirect("/dashboard?welcome=1");
}

export async function signOutAction() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (token) await deleteSession(token);
  await clearSessionCookie();
  redirect("/login");
}
