"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Dashboard menu link that marks the current page (visually and for screen readers). */
export function NavLink({ href, className, children }: { href: string; className: string; children: React.ReactNode }) {
  const path = usePathname();
  const current = href === "/dashboard" ? path === href : path.startsWith(href);
  return (
    <Link href={href} aria-current={current ? "page" : undefined} className={`${className} aria-[current=page]:bg-navy-700`}>
      {children}
    </Link>
  );
}
