"use client";

import { LogOut } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { logoutAction } from "@/app/actions/auth";
import { Brand } from "@/components/brand";
import { primaryNav, secondaryNav, isActivePath } from "@/components/shell/nav";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";

export function Sidebar({ name, email }: { name: string; email: string }) {
  const pathname = usePathname();

  const renderItem = (item: (typeof primaryNav)[number]) => {
    const active = isActivePath(pathname, item.href);
    const Icon = item.icon;

    return (
      <li key={item.href}>
        <Link
          href={item.href}
          className={cn(
            "group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors",
            active
              ? "bg-white/[0.07] text-foreground shadow-[0_1px_0_0_rgba(255,255,255,0.04)_inset]"
              : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground",
          )}
        >
          <Icon
            className={cn(
              "size-4 shrink-0",
              active ? "text-indigo-300" : "text-muted-foreground/70 group-hover:text-muted-foreground",
            )}
          />
          <span>{item.label}</span>
          {active ? (
            <span className="ml-auto size-1.5 rounded-full bg-indigo-400" aria-hidden />
          ) : null}
        </Link>
      </li>
    );
  };

  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-[264px] flex-col border-r border-border bg-surface/60 backdrop-blur-xl md:flex">
      <div className="flex h-16 items-center px-5">
        <Link href="/dashboard" aria-label="ZDeploy home">
          <Brand />
        </Link>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4">
        <p className="px-2.5 pb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/50">
          Platform
        </p>
        <ul className="space-y-0.5">{primaryNav.map(renderItem)}</ul>

        <p className="mt-6 px-2.5 pb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/50">
          Instance
        </p>
        <ul className="space-y-0.5">{secondaryNav.map(renderItem)}</ul>
      </nav>

      <div className="border-t border-border p-3">
        <div className="flex items-center gap-2.5 rounded-lg px-1.5 py-1.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-border bg-elevated text-xs font-semibold text-foreground">
            {initials(name) || "Z"}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-foreground">{name}</p>
            <p className="truncate text-xs text-muted-foreground">{email}</p>
          </div>
          <form action={logoutAction}>
            <button
              type="submit"
              title="Sign out"
              className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground"
            >
              <LogOut className="size-4" />
            </button>
          </form>
        </div>
      </div>
    </aside>
  );
}
