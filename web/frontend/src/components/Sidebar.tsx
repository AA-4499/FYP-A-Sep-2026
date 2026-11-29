import React, { useEffect, useRef, useState } from "react";
import { LayoutDashboard, Users, Activity, FileText, Settings, Share2, ArrowLeft, Menu, X, PanelLeftClose, User, Heart, LogOut } from "lucide-react";
import type { NavigationModule } from "../types";

interface SidebarProps {
  mode: "patient" | "doctor";
  activeModule: NavigationModule;
  onSelectModule: (module: NavigationModule) => void;
  onReturnToCareTeam?: () => void;
  onSignOut?: () => void;
  signOutLabel?: string;
  workspaceTitle?: string;
  currentPatientName?: string;
  selfService?: boolean;
  canViewPredictions?: boolean;
  canViewKnowledgeGraph?: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({ mode, activeModule, onSelectModule, onReturnToCareTeam, onSignOut, signOutLabel = "Sign out", workspaceTitle, currentPatientName, selfService = false, canViewKnowledgeGraph = false }) => {
  const [desktopOpen, setDesktopOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const doctor = mode === "doctor";
  const closeMobile = () => { setMobileOpen(false); toggle.current?.focus(); };

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const reset = () => setMobileOpen(false);
    media.addEventListener("change", reset);
    return () => media.removeEventListener("change", reset);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); closeMobile(); }
      if (event.key !== "Tab") return;
      const buttons = panel.current?.querySelectorAll<HTMLButtonElement>("button");
      if (!buttons?.length) return;
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", handleKey);
    return () => { document.body.style.overflow = previous; document.removeEventListener("keydown", handleKey); };
  }, [mobileOpen]);

  const items: { id: NavigationModule; label: string; icon: typeof Menu }[] = doctor ? [
    { id: "doctor_overview", label: "Overview", icon: LayoutDashboard },
    { id: "doctor_patients", label: "Patient management", icon: Users },
    ...(canViewKnowledgeGraph ? [{ id: "doctor_knowledge_graph" as const, label: "Knowledge graph", icon: Share2 }] : []),
    { id: "doctor_reports", label: "Reports", icon: FileText },
    { id: "doctor_profile", label: "My profile", icon: User },
    { id: "doctor_settings", label: "Settings", icon: Settings },
  ] : [
    { id: "patient_home", label: "Home", icon: LayoutDashboard },
    { id: "patient_profile", label: "My profile", icon: User },
    { id: "patient_monitoring", label: "My health", icon: Activity },
    { id: "patient_digital_twin", label: "My digital twin", icon: Heart },
    { id: "patient_lab_results", label: "Prediction history", icon: FileText },
    { id: "patient_reports", label: "Reports", icon: FileText },
    { id: "patient_settings", label: "Settings", icon: Settings },
  ];

  return (
    <div className={`workspace-navigation ${desktopOpen ? "is-expanded" : "is-collapsed"} ${mobileOpen ? "is-mobile-open" : ""}`}>
      <button ref={toggle} type="button" className="navigation-toggle" aria-label="Toggle sidebar" aria-controls="workspace-navigation-panel" aria-expanded={mobileOpen} onClick={() => setMobileOpen(!mobileOpen)}>
        {mobileOpen ? <X size={20} /> : <Menu size={20} />}
      </button>
      <button type="button" className="desktop-navigation-toggle navigation-toggle" aria-label="Toggle desktop sidebar" aria-controls="workspace-navigation-panel" aria-expanded={desktopOpen} onClick={() => setDesktopOpen(!desktopOpen)}>
        <Menu size={20} />
      </button>
      {mobileOpen && <div className="navigation-backdrop" onClick={closeMobile} aria-hidden="true" />}
      <aside ref={panel} id="workspace-navigation-panel" data-testid="workspace-sidebar" className="navigation-panel" aria-label={doctor ? "Doctor navigation" : "Patient navigation"} role={mobileOpen ? "dialog" : undefined} aria-modal={mobileOpen || undefined}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-lg font-bold text-white ${doctor ? "bg-clinical-primary" : "bg-clinical-accent"}`}>+</span>
            <span className="text-base font-bold tracking-tight text-clinical-ink">DiaTwin</span>
          </div>
          <button type="button" aria-label="Hide sidebar" className="rounded-lg p-2 text-clinical-muted hover:bg-clinical-subtleBg hover:text-clinical-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clinical-primary active:scale-[0.98] transition-transform" onClick={() => { if (window.matchMedia("(min-width: 1024px)").matches) setDesktopOpen(false); else closeMobile(); }}>
            <PanelLeftClose size={18} />
          </button>
        </div>
        {doctor && workspaceTitle && <p className="mt-4 truncate text-xs font-medium text-clinical-muted">{workspaceTitle}</p>}
        {!doctor && currentPatientName && <p className="mt-5 truncate text-sm font-medium text-clinical-secondary">{currentPatientName}</p>}
        <nav className="sidebar-menu mt-6 flex flex-col gap-1.5">
          {items.map(({ id, label, icon: Icon }) => <button key={id} type="button" aria-current={activeModule === id ? "page" : undefined} onClick={() => { onSelectModule(id); if (mobileOpen) closeMobile(); }} className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[13px] leading-6 font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clinical-primary active:scale-[0.98] ${activeModule === id ? doctor ? "bg-clinical-primarySubtle text-clinical-primary font-semibold border border-clinical-primaryBorder" : "bg-clinical-accentSubtle text-clinical-accent font-semibold" : "text-clinical-secondary hover:bg-clinical-subtleBg hover:text-clinical-ink"}`}><Icon size={18} className="shrink-0" /><span>{label}</span></button>)}
        </nav>
        {!doctor && onReturnToCareTeam && !selfService && <button type="button" onClick={() => { onReturnToCareTeam(); if (mobileOpen) closeMobile(); }} className="mt-7 flex w-full items-center gap-2 border-t border-clinical-border px-3 pt-5 text-sm font-medium text-clinical-secondary hover:text-clinical-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clinical-primary"><ArrowLeft size={16} />Doctor dashboard</button>}
        {onSignOut && (
          <div className="mt-6 border-t border-clinical-border pt-4">
            <button
              type="button"
              onClick={() => {
                if (mobileOpen) closeMobile();
                onSignOut();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-semibold text-clinical-secondary hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clinical-primary transition"
            >
              <LogOut size={16} className="shrink-0" />
              <span>{signOutLabel}</span>
            </button>
          </div>
        )}
      </aside>
    </div>
  );
};
