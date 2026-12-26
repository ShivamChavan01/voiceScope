"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Gauge, LayoutGrid, PhoneCall, ScrollText, Settings } from "lucide-react";
import { useReadOnlyDemo } from "@/components/demo-access";
import { ThemeToggle } from "@/components/landing/theme-toggle";
import { ServerStatus } from "@/components/server-status";

export function Sidebar() {
  const pathname = usePathname();
  const readOnly = useReadOnlyDemo();
  const items = [
    { href: "/overview", label: "Overview", icon: LayoutGrid },
    { href: "/runs", label: "Calls", icon: PhoneCall },
    { href: "/settings", label: readOnly ? "Rules" : "Settings", icon: readOnly ? ScrollText : Settings },
    { href: "/benchmark", label: "Benchmark", icon: Gauge },
  ];

  return (
    <div className="side">
      <Link href="/" className="side-brand" aria-label="VoiceScope home">
        <span className="brand-mark" aria-hidden="true" />
        <span>VoiceScope</span>
      </Link>
      <nav aria-label="App">
        {items.map((item) => (
          <Link key={item.href} href={item.href} aria-current={pathname.startsWith(item.href) ? "page" : undefined}>
            <item.icon size={17} aria-hidden="true" />
            {item.label}
          </Link>
        ))}
      </nav>
      <div className="side-foot">
        <ServerStatus />
        {readOnly && <p>Demo data. Every call in here is made up.</p>}
        <ThemeToggle />
      </div>
    </div>
  );
}
