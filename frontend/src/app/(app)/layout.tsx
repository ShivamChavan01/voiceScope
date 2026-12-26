import type { Metadata } from "next";
import { DemoAccessProvider } from "@/components/demo-access";
import { Sidebar } from "@/components/sidebar";
import { isPublicSyntheticDemo } from "@/lib/operator-auth";
import "./app.css";

export const metadata: Metadata = { title: "VoiceScope dashboard" };

export default function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <DemoAccessProvider readOnly={isPublicSyntheticDemo()}>
      <div className="app">
        <Sidebar />
        <main className="page" id="main-content" tabIndex={-1}>{children}</main>
      </div>
    </DemoAccessProvider>
  );
}
