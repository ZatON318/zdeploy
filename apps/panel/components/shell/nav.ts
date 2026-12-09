import {
  FolderKanban,
  Globe2,
  LayoutDashboard,
  Network,
  Server,
  Settings,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
};

export const primaryNav: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/servers", label: "Servers", icon: Server },
  { href: "/edge", label: "Edge", icon: Globe2 },
  { href: "/network", label: "Network", icon: Network },
];

export const secondaryNav: NavItem[] = [
  { href: "/settings", label: "Settings", icon: Settings },
];

export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function sectionTitle(pathname: string): string {
  const item = [...primaryNav, ...secondaryNav].find((navItem) =>
    isActivePath(pathname, navItem.href),
  );
  return item?.label ?? "Console";
}
