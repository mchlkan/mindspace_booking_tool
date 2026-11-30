import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { SetPasswordForm } from "@/components/auth-forms";
import { SiteHeader } from "@/components/site-header";
import { Card, primaryButtonClass } from "@/components/ui";
import { PASSWORD_MIN_LENGTH, peekAccountLink } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Set your password · Mindspace",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/** One-time invite or reset link from an admin. */
export default function SetPasswordPage({ params }: PageProps<"/set-password/[token]">) {
  return (
    <>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-md flex-1 px-4 pt-8 pb-16">
        <Suspense fallback={<Card className="h-72 animate-pulse">{null}</Card>}>
          {params.then(({ token }) => (
            <SetPassword token={token} />
          ))}
        </Suspense>
      </main>
    </>
  );
}

async function SetPassword({ token }: { token: string }) {
  await connection();
  const link = await peekAccountLink(token);

  if (!link) {
    return (
      <Card className="space-y-4">
        <h1 className="font-brand text-2xl font-extrabold text-navy-700">This link doesn&apos;t work any more</h1>
        <p className="text-ink-700">
          Invite links last 7 days and reset links 24 hours, and each works once. Ask a Mindspace admin for a new one.
        </p>
        <Link href="/login" className={`w-full ${primaryButtonClass}`}>
          Go to sign in
        </Link>
      </Card>
    );
  }

  const first = link.name.split(/\s+/)[0];
  return (
    <Card className="space-y-5">
      <div>
        <h1 className="font-brand text-2xl font-extrabold text-navy-700">
          {link.purpose === "invite" ? `Welcome to Mindspace, ${first}!` : `New password for ${first}`}
        </h1>
        <p className="mt-1 text-ink-500">
          {link.purpose === "invite"
            ? `Set a password for ${link.email}. You'll use it to sign in to the organiser dashboard.`
            : `Choose a new password for ${link.email}. You'll be signed out on other devices.`}
        </p>
      </div>
      <SetPasswordForm token={token} email={link.email} minLength={PASSWORD_MIN_LENGTH} />
    </Card>
  );
}
