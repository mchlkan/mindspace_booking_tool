"use client";

import { useActionState, useId } from "react";
import { setPasswordAction, signInAction, type AuthFormState } from "@/app/auth-actions";
import { Alert, Field, inputClass, primaryButtonClass } from "@/components/ui";

export function LoginForm() {
  const [state, action, pending] = useActionState<AuthFormState, FormData>(signInAction, {});
  const id = useId();
  const fe = state.fieldErrors ?? {};

  return (
    <form action={action} className="space-y-5" noValidate>
      {state.error && <Alert>{state.error}</Alert>}
      <Field id={`${id}-email`} label="Email" error={fe.email}>
        <input
          id={`${id}-email`}
          name="email"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          defaultValue={state.values?.email}
          aria-invalid={!!fe.email}
          className={inputClass}
        />
      </Field>
      <Field id={`${id}-password`} label="Password" error={fe.password}>
        <input
          id={`${id}-password`}
          name="password"
          type="password"
          autoComplete="current-password"
          required
          aria-invalid={!!fe.password}
          className={inputClass}
        />
      </Field>
      <button type="submit" disabled={pending} className={`w-full ${primaryButtonClass}`}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
      <p className="text-center text-sm text-ink-500">
        Forgot your password, or want to become an organiser? Ask a Mindspace admin for a link.
      </p>
    </form>
  );
}

export function SetPasswordForm({ token, email, minLength }: { token: string; email: string; minLength: number }) {
  const [state, action, pending] = useActionState<AuthFormState, FormData>(setPasswordAction, {});
  const id = useId();
  const fe = state.fieldErrors ?? {};

  return (
    <form action={action} className="space-y-5" noValidate>
      {state.error && <Alert>{state.error}</Alert>}
      <input type="hidden" name="token" value={token} />
      {/* Lets password managers save the login under the right email. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <Field id={`${id}-pw`} label="New password" error={fe.password} hint={`At least ${minLength} characters. A short sentence works well.`}>
        <input
          id={`${id}-pw`}
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={minLength}
          required
          aria-invalid={!!fe.password}
          className={inputClass}
        />
      </Field>
      <Field id={`${id}-confirm`} label="Repeat password" error={fe.confirm}>
        <input
          id={`${id}-confirm`}
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
          aria-invalid={!!fe.confirm}
          className={inputClass}
        />
      </Field>
      <button type="submit" disabled={pending} className={`w-full ${primaryButtonClass}`}>
        {pending ? "Saving…" : "Save password and sign in"}
      </button>
    </form>
  );
}
