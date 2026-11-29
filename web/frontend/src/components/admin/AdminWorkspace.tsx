import { AdminRetrainingView } from "./AdminRetrainingView";
import { AdminInviteDoctor } from './AdminInviteDoctor';
import { FontSizeSettings } from "../FontSizeSettings";
import { ErrorBoundary } from "../ErrorBoundary";
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity, ArrowLeft, ChevronRight, LayoutDashboard, Link2, RefreshCw,
  Network, Settings, ShieldAlert, ShieldCheck, Users,
} from 'lucide-react';
import type { AdminApiError, AdminOverview, AdminRole } from '../../lib/adminApi';
import {
  getOverview, isAuthFailure, normalizeAdminError,
} from '../../lib/adminApi';
import type { AdminModule } from '../../types';
import type { AdminMutation } from './AdminPages';
import {
  AdminAccountsPage, AdminActivityPage,
  AdminAssignmentsPage, AdminOverviewPage,
} from './AdminPages';
import { Notice } from './AdminUI';
import { KGPermissionAdminView } from './KGPermissionAdminView';

export interface AdminWorkspaceProps {
  admin: { id: string; full_name: string; email: string };
  onExit: () => void;
}

const pages = [
  { id: 'admin_overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'admin_users', label: 'User accounts', icon: Users },
  { id: 'admin_approvals', label: 'Add doctor', icon: ShieldCheck },
  { id: 'admin_assignments', label: 'Patient assignments', icon: Link2 },
  { id: 'admin_activity', label: 'Activity history', icon: Activity },
  { id: 'admin_retraining', label: 'Retrain model', icon: RefreshCw },
  { id: 'admin_kg_access', label: 'KG reviewer access', icon: Network },
  { id: 'admin_settings', label: 'Settings', icon: Settings },
] as const;

function initials(name: string, email: string): string {
  const source = (name || email || '?').replace(/^Dr\.\s*/i, '').trim();
  return source.split(/[\s.@_-]+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?';
}

export function AdminWorkspace({ admin, onExit }: AdminWorkspaceProps) {
  const [page, setPage] = useState<AdminModule>('admin_overview');
  const [reloadToken, setReloadToken] = useState(0);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState('');
  const [notice, setNotice] = useState('');
  const [fatal, setFatal] = useState<AdminApiError | null>(null);
  const overviewRevision = useRef(0);

  const refresh = useCallback(() => setReloadToken((value) => value + 1), []);

  const onFatal = useCallback((error: unknown) => {
    const normalized = normalizeAdminError(error);
    if (isAuthFailure(normalized)) setFatal(normalized);
  }, []);

  useEffect(() => {
    const request = ++overviewRevision.current;
    setOverviewLoading(true);
    setOverviewError('');
    getOverview().then((summary) => {
      if (request !== overviewRevision.current) return;
      setOverview(summary);
    }).catch((failure: unknown) => {
      if (request !== overviewRevision.current) return;
      const normalized = normalizeAdminError(failure);
      setOverviewError(normalized.message);
      onFatal(normalized);
    }).finally(() => {
      if (request === overviewRevision.current) setOverviewLoading(false);
    });
    return () => { overviewRevision.current++; };
  }, [reloadToken, onFatal]);

  const mutate: AdminMutation = async (run) => {
    try {
      const summary = await run();
      setNotice(summary);
      refresh();
      return null;
    } catch (failure) {
      const normalized = normalizeAdminError(failure);
      if (isAuthFailure(normalized)) setFatal(normalized);
      return normalized.message;
    }
  };

  const navigate = (next: AdminModule) => setPage(next);
  const displayName = admin.full_name?.trim() || admin.email;

  return <div className="admin-workspace min-h-screen bg-clinical-ground text-clinical-ink lg:flex">
    <a href="#admin-content" className="sr-only fixed left-4 top-4 z-50 rounded-lg bg-clinical-surface px-4 py-2 text-sm font-semibold focus:not-sr-only">Skip to content</a>
    <aside className="shrink-0 border-b border-clinical-border bg-clinical-surface text-clinical-secondary lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:flex-col lg:border-b-0 lg:border-r">
      <div className="flex items-center justify-between px-6 py-5 lg:px-6 lg:py-6"><div className="flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-clinical-primary text-lg font-bold text-white">+</span><div><p className="text-base font-bold tracking-tight text-clinical-ink">DiaTwin</p><p className="text-xs text-clinical-muted">Administration</p></div></div><span className="rounded-full border border-clinical-border bg-clinical-subtleBg px-2.5 py-0.5 text-xs font-semibold text-clinical-secondary lg:hidden">Admin</span></div>
      <nav aria-label="Admin navigation" className="flex gap-1 overflow-x-auto px-3 pb-4 lg:flex-col lg:px-4">{pages.map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => navigate(id)} aria-current={page === id ? 'page' : undefined} className={`flex shrink-0 items-center gap-3 whitespace-nowrap rounded-xl px-3.5 py-3 text-xs font-medium transition ${page === id ? 'border border-clinical-primaryBorder bg-clinical-primarySubtle text-clinical-primary font-semibold' : 'text-clinical-secondary hover:bg-clinical-subtleBg hover:text-clinical-ink'}`}><Icon className={`h-4 w-4 ${page === id ? 'text-clinical-primary' : 'text-clinical-muted'}`} />{label}</button>)}</nav>
      <div className="mt-auto hidden space-y-4 border-t border-clinical-border p-4 lg:block"><button type="button" onClick={onExit} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-clinical-secondary hover:bg-rose-50 hover:text-rose-700 transition"><ArrowLeft className="h-4 w-4" />Sign out</button></div>
    </aside>
    <div className="min-w-0 flex-1">
      <header className="flex min-h-16 items-center justify-between gap-4 border-b border-clinical-border bg-clinical-surface px-5 sm:px-8 xl:px-10">
        <div className="flex items-center gap-2 text-xs"><span className="hidden text-clinical-muted sm:inline">Administration</span><ChevronRight className="hidden h-3 w-3 text-clinical-faint sm:block" /><span className="font-semibold text-clinical-ink">{pages.find((item) => item.id === page)?.label}</span></div>
        <div className="flex items-center gap-3">
          <button type="button" onClick={refresh} aria-label="Refresh admin data" className="rounded-xl border border-clinical-border bg-clinical-surface p-2 text-clinical-secondary hover:bg-clinical-subtleBg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clinical-primary active:scale-[0.98] transition-transform"><RefreshCw className={`h-4 w-4 ${overviewLoading ? 'motion-safe:animate-spin' : ''}`} /></button>
          <button type="button" onClick={() => navigate('admin_approvals')} aria-label="Add a doctor" className="relative rounded-xl border border-clinical-border bg-clinical-surface p-2 text-clinical-secondary hover:bg-clinical-subtleBg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clinical-primary active:scale-[0.98] transition-transform"><ShieldCheck className="h-4 w-4" /></button>
          <div className="hidden h-6 w-px bg-clinical-border sm:block" />
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-clinical-primarySubtle text-xs font-bold text-clinical-primary">{initials(admin.full_name, admin.email)}</span>
          <div className="hidden text-right sm:block"><p className="text-xs font-bold text-clinical-ink">{displayName}</p><p className="max-w-48 truncate text-xs text-clinical-muted">{admin.email}</p></div>
          <button type="button" onClick={onExit} aria-label="Sign out" className="rounded-lg p-2 text-clinical-secondary lg:hidden"><ArrowLeft className="h-4 w-4" /></button>
        </div>
      </header>
      <main id="admin-content" tabIndex={-1} className="mx-auto max-w-[1500px] space-y-6 px-5 py-6 outline-none sm:px-8 sm:py-8 xl:px-10">
        {fatal && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"><ShieldAlert className="h-4 w-4 shrink-0" /><p className="min-w-0 flex-1 leading-relaxed"><strong className="font-bold">{fatal.kind === 'forbidden' ? 'Administration access denied. ' : 'Session expired. '}</strong>{fatal.message}</p><button type="button" onClick={onExit} className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700">Sign in again</button></div>}
        {notice && <Notice message={notice} onDismiss={() => setNotice('')} />}
        <ErrorBoundary key={page}>
          {page === 'admin_overview' && <AdminOverviewPage overview={overview} loading={overviewLoading} error={overviewError} onRetry={refresh} navigate={navigate} />}
          {page === 'admin_users' && <AdminAccountsPage reloadToken={reloadToken} mutate={mutate} onFatal={onFatal} />}
          {page === 'admin_approvals' && <AdminInviteDoctor mutate={mutate} />}
          {page === 'admin_assignments' && <AdminAssignmentsPage reloadToken={reloadToken} mutate={mutate} onFatal={onFatal} />}
          {page === 'admin_retraining' && <AdminRetrainingView />}
          {page === 'admin_settings' && <FontSizeSettings />}
          {page === 'admin_activity' && <AdminActivityPage reloadToken={reloadToken} mutate={mutate} onFatal={onFatal} />}
          {page === 'admin_kg_access' && <KGPermissionAdminView />}
        </ErrorBoundary>
        <footer className="flex flex-wrap justify-between gap-2 border-t border-clinical-border pt-5 text-xs text-clinical-muted"><span>DiaTwin · Smart Diabetes Digital Twin</span><span>Admin workspace · Live platform data</span></footer>
      </main>
    </div>
  </div>;
}
