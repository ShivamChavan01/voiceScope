import type { Metadata } from "next";
import { Sidebar } from "@/components/sidebar";
import { Topbar } from "@/components/topbar";
import { DemoAccessProvider } from "@/components/demo-access";
import { isPublicSyntheticDemo } from "@/lib/operator-auth";

export const metadata: Metadata = { title: "VoiceScope dashboard" };

export default function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <DemoAccessProvider readOnly={isPublicSyntheticDemo()}>
      <div className="app">
        <Sidebar />
        <div className="main">
          <Topbar />
          <div className="content">
            <div className="content-scroll" id="main-content" tabIndex={-1}>{children}</div>
          </div>
        </div>
      </div>
    </DemoAccessProvider>
  );
}
