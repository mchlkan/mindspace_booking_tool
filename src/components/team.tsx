"use client";

import Link from "next/link";
import { useActionState, useId } from "react";
import { inviteOrganiserAction, newAccessLinkAction, setDisabledAction, type FormState } from "@/app/dashboard/actions";
import { CopyButton } from "@/components/copy-button";
import { Alert, Field, inputClass, primaryButtonClass } from "@/components/ui";

const ROLE = { trainer: "Trainer", events_manager: "Events manager", admin: "Admin" } as const;

function LinkBox({ link, note }: { link: string; note: string }) {
  return (
    <div className="rounded-xl bg-sun-300 p-3">
      <p className="text-sm font-semibold text-navy-700">{note}</p>
      <div className="mt-2 flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-lg bg-white/70 px-2 py-1.5 text-xs">{link}</code>
        <CopyButton text={link} />
      </div>
    </div>
  );
}

export function InviteForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(inviteOrganiserAction, {});
  const id = useId();
  const fe = state.fieldErrors ?? {};
  const v = state.values ?? {};

  return (
    <form action={action} className="space-y-4" noValidate>
      {state.link && (
        <LinkBox
          link={state.link}
          note={`Invite for ${state.linkFor}: send them this link (WhatsApp, in person…). It works once, for 7 days.`}
        />
      )}
      {state.error && <Alert>{state.error}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${id}-name`} label="Full name" error={fe.name}>
          <input id={`${id}-name`} name="name" defaultValue={state.link ? "" : String(v.name ?? "")} aria-invalid={!!fe.name} className={inputClass} />
        </Field>
        <Field id={`${id}-email`} label="Email" error={fe.email}>
          <input
            id={`${id}-email`}
            name="email"
            type="email"
            inputMode="email"
            autoCapitalize="none"
            defaultValue={state.link ? "" : String(v.email ?? "")}
            aria-invalid={!!fe.email}
            className={inputClass}
          />
        </Field>
      </div>
      <Field id={`${id}-role`} label="Role" error={fe.role}>
        <select id={`${id}-role`} name="role" defaultValue={String(v.role ?? "trainer")} className={inputClass}>
          <option value="trainer">Trainer (classes)</option>
          <option value="events_manager">Events manager (events)</option>
          <option value="admin">Admin (everything, incl. this page)</option>
        </select>
      </Field>
      <button type="submit" disabled={pending} className={`w-full ${primaryButtonClass}`}>
        {pending ? "Creating…" : "Create invite link"}
      </button>
    </form>
  );
}

type Member = {
  id: string;
  name: string;
  email: string;
  role: keyof typeof ROLE;
  status: "pending" | "approved" | "disabled" | "deleted";
  hasPassword: boolean;
};

export function TeamRow({ m, isMe }: { m: Member; isMe: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(newAccessLinkAction, {});
  const disabled = m.status === "disabled";
  const status = disabled ? "Disabled" : m.hasPassword ? "Active" : "Invite pending";
  const tone = disabled ? "bg-stone-300 text-ink-700" : m.hasPassword ? "bg-navy-500 text-cream-50" : "bg-sun-300 text-navy-700";

  return (
    <li className="space-y-2 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-ink-900">
            {m.name} {isMe && <span className="text-sm font-normal text-ink-500">(you)</span>}
          </p>
          <p className="truncate text-sm text-ink-500">{m.email}</p>
          <p className="mt-1 flex flex-wrap gap-1.5 text-xs font-semibold">
            <span className="rounded-full bg-sand-200 px-2 py-0.5">{ROLE[m.role]}</span>
            <span className={`rounded-full px-2 py-0.5 ${tone}`}>{status}</span>
          </p>
        </div>
        {!isMe && (
          <div className="flex shrink-0 flex-col items-end gap-1 text-sm">
            {!disabled && (
              <form action={action}>
                <input type="hidden" name="organiserId" value={m.id} />
                <button type="submit" disabled={pending} className="font-semibold text-navy-500 underline underline-offset-4">
                  {m.hasPassword ? "Reset link" : "New invite link"}
                </button>
              </form>
            )}
            <form action={setDisabledAction}>
              <input type="hidden" name="organiserId" value={m.id} />
              <input type="hidden" name="disabled" value={String(!disabled)} />
              <button type="submit" className="font-semibold text-ink-500 underline underline-offset-4">
                {disabled ? "Enable" : "Disable"}
              </button>
            </form>
            <Link href={`/dashboard/team/${m.id}/delete`} className="font-semibold text-error underline underline-offset-4">
              Delete
            </Link>
          </div>
        )}
      </div>
      {state.error && <Alert>{state.error}</Alert>}
      {state.link && (
        <LinkBox
          link={state.link}
          note={
            m.hasPassword
              ? `Reset link for ${m.name.split(/\s+/)[0]}: works once, for 24 hours.`
              : `Invite link for ${m.name.split(/\s+/)[0]}: works once, for 7 days. Older links stop working.`
          }
        />
      )}
    </li>
  );
}
