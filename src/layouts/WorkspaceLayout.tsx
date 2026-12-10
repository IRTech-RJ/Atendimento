import { Menu } from "lucide-react";
import { useState, type ReactNode } from "react";
import { DemoNotice } from "../components/DemoNotice";
import { StatusBadge } from "../components/StatusBadge";
import { WorkspaceSidebar } from "../components/WorkspaceSidebar";
import type { AdminSection, CompanySection, WorkspaceMode } from "../types/workspace";

type Section = AdminSection | CompanySection;

interface WorkspaceLayoutProps {
  mode: WorkspaceMode;
  role?: "platform_admin" | "company_admin" | "supervisor" | "agent";
  section: Section;
  onNavigate: (section: Section) => void;
  onLogout: () => void;
  companyName?: string;
  showDemoNotice?: boolean;
  children: ReactNode;
}

export function WorkspaceLayout({
  mode,
  role,
  section,
  onNavigate,
  onLogout,
  companyName,
  showDemoNotice = true,
  children,
}: WorkspaceLayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const conversationsView = section === "conversations" && !showDemoNotice;

  return (
    <div className={`bg-[#f5f7fa] md:flex ${conversationsView ? "h-dvh overflow-hidden" : "min-h-screen"}`}>
      <WorkspaceSidebar
        mode={mode}
        role={role}
        section={section}
        onNavigate={onNavigate}
        onLogout={onLogout}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={() => setSidebarCollapsed((current) => !current)}
        companyName={companyName}
        isDemo={showDemoNotice}
      />
      <div className={`min-w-0 flex-1 ${conversationsView ? "flex h-full min-h-0 flex-col" : ""}`}>
        <header className="sticky top-0 z-20 flex h-[68px] shrink-0 items-center justify-between border-b border-slate-200/80 bg-white/90 px-5 backdrop-blur sm:px-8">
          <div className="flex items-center gap-3">
            <button
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 md:hidden"
              onClick={() => setSidebarOpen(true)}
              aria-label="Abrir menu"
            >
              <Menu className="size-5" />
            </button>
            <span className="text-sm font-medium text-slate-500">
              {mode === "admin" ? "Painel IR Tech" : companyName}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <StatusBadge />
            <span className="hidden text-xs text-slate-400 sm:inline">Soluções inteligentes em tecnologia</span>
            <span className="grid size-9 place-items-center rounded-full bg-slate-900 text-xs font-bold text-white">
              {mode === "admin" ? "IR" : "MA"}
            </span>
          </div>
        </header>
        <main className={`mx-auto max-w-[1440px] ${conversationsView ? "flex min-h-0 w-full flex-1 flex-col p-3 sm:px-8 sm:py-5" : "p-5 sm:p-8"}`}>
          <div className={`mx-auto max-w-6xl ${conversationsView ? "flex min-h-0 w-full flex-1 flex-col" : "space-y-6"}`}>
            {showDemoNotice && <DemoNotice />}
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
