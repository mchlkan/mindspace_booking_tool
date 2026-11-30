import type { Metadata } from "next";
import { LogOut } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { signOutAction } from "@/app/auth-actions";
import { Logo } from "@/components/logo";
import { NavLink } from "@/components/nav-link";
import { getCurrentOrganiser } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Dashboard · Mindspace",
  robots: { index: false, follow: false },
};

export default function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  return (
    <>
      <header className="bg-navy-500 px-4 py-3">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <Link href="/dashboard" aria-label="Dashboard home" className="-ml-1 rounded-lg p-1">
            <Logo className="h-8 w-auto sm:h-9" textColor="var(--color-sun-300)" ringColor="var(--color-sun-300)" />
          </Link>
          <Suspense fallback={null}>
            <Nav />
          </Suspense>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-3xl flex-1 px-4 pt-6 pb-16">{children}</main>
    </>
  );
}

async function Nav() {
  const me = await getCurrentOrganiser();
  if (!me) return null;
  const link = "rounded-full px-2 py-1.5 text-sm font-semibold whitespace-nowrap text-cream-50 hover:bg-navy-700 sm:px-2.5";
  return (
    <nav className="flex items-center gap-0.5 sm:gap-1" aria-label="Organiser">
      {/* Main action first, so it sits in the same place for every role. */}
      <Link href="/dashboard/sessions/new" className="mr-1 rounded-full bg-sun-500 px-3 py-1.5 text-sm font-bold whitespace-nowrap text-navy-700 hover:brightness-95">
        + New
      </Link>
      <NavLink href="/dashboard" className={`hidden sm:inline-block ${link}`}>
        Sessions
      </NavLink>
      <NavLink href="/dashboard/earnings" className={link}>
        Earnings
      </NavLink>
      {me.role === "admin" && (
        <NavLink href="/dashboard/team" className={link}>
          Team
        </NavLink>
      )}
      <NavLink href="/dashboard/profile" className={link}>
        Profile
      </NavLink>
      <form action={signOutAction}>
        <button type="submit" className={`${link} flex items-center`} aria-label="Sign out">
          {/* Icon on phones so the menu fits next to the logo. */}
          <LogOut className="size-5 sm:hidden" strokeWidth={1.5} aria-hidden />
          <span className="hidden sm:inline">Sign out</span>
        </button>
      </form>
    </nav>
  );
}
