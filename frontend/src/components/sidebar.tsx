"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGrid, List, Settings, User, Gauge } from "lucide-react";
import { cn } from "@/lib/utils";

const navItems = [
  { href: "/", label: "Overview", icon: LayoutGrid },
  { href: "/runs", label: "Calls", icon: List },
  { href: "/benchmark", label: "Benchmark", icon: Gauge },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function Sidebar() {
  const pathname = usePathname();

  return (
    <nav className="sidebar">
      {/* Logo */}
      <div className="sidebar-brand">
        <span className="sidebar-mark" aria-hidden="true">V</span>
        <span className="sidebar-brand-name">VoiceScope</span>
      </div>

      {/* Nav buttons */}
      {navItems.map((item) => {
        const isActive =
          item.href === "/"
            ? pathname === "/"
            : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "sidebar-nav-item",
              isActive && "sidebar-nav-active"
            )}
          >
            <item.icon className="h-4 w-4" />
            <span className="sidebar-nav-label">{item.label}</span>
          </Link>
        );
      })}

      {/* Spacer */}
      <div className="flex-1" />

      {/* Bottom */}
      <button
        className="sidebar-nav-item"
        type="button"
        aria-label="Account"
      >
        <User className="h-4 w-4" />
      </button>
    </nav>
  );
}
