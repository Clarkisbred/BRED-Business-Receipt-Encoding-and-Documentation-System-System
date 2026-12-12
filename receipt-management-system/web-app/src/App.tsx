import { lazy, Suspense, useEffect, useState } from 'react';
import { Login } from './components/Login';
import { AccountDialog } from './components/AccountDialog';
import { Sidebar, SIDEBAR_WIDTH_PX, visibleNavigation } from './components/Sidebar';
import { ProfileAvatar } from './components/IdentityAvatar';
import { useAuth } from './auth/AuthProvider';
import type { ModuleKey } from './types';
import { desktopRequest } from './api/desktop';
import { toast } from 'sonner';

const Dashboard = lazy(() => import('./components/Dashboard').then((module) => ({ default: module.Dashboard })));
const ModuleWorkspace = lazy(() => import('./components/ModuleWorkspace')
  .then((module) => ({ default: module.ModuleWorkspace })));
const MessagesWorkspace = lazy(() => import('./components/MessagesWorkspace')
  .then((module) => ({ default: module.MessagesWorkspace })));
const DuckyWorkspace = lazy(() => import('./components/DuckyWorkspace')
  .then((module) => ({ default: module.DuckyWorkspace })));
const BroadcastAnnouncement = lazy(() => import('./components/BroadcastAnnouncement')
  .then((module) => ({ default: module.BroadcastAnnouncement })));
const ConstructionWorkspace = lazy(() => import('./components/ConstructionWorkspace')
  .then((module) => ({ default: module.ConstructionWorkspace })));

const moduleKeys = new Set<string>([
  'DASHBOARD', 'MESSAGES', 'DUCKY', 'RECEIPTS', 'PROJECTS', 'LIVE_MAP', 'CONSTRUCTION',
  'BILLING_FINANCE', 'ROYALTIES', 'SUPPLIERS', 'REPORTS', 'USERS', 'ACTIVITY_LOG',
  'COMPANIES', 'HISTORY', 'SETTINGS',
]);

function isModuleKey(value: string): value is ModuleKey {
  return moduleKeys.has(value);
}

function LoadingScreen() {
  return (
    <main className="loading-screen" role="status" aria-label="Loading BRED workspace">
      <span className="loading-mark" aria-hidden="true">BRED</span>
      <span className="loading-skeleton-line loading-skeleton-short" aria-hidden="true" />
      <section className="loading-skeleton-content" aria-hidden="true">
        <div className="loading-skeleton-heading">
          <span className="loading-skeleton-line loading-skeleton-title" />
          <span className="loading-skeleton-line loading-skeleton-copy" />
        </div>
        <div className="loading-skeleton-stats">
          {Array.from({ length: 4 }, (_, index) => (
            <div className="loading-skeleton-card" key={index}>
              <span className="loading-skeleton-line loading-skeleton-label" />
              <span className="loading-skeleton-line loading-skeleton-value" />
              <span className="loading-skeleton-line loading-skeleton-copy" />
            </div>
          ))}
        </div>
        <div className="loading-skeleton-panels">
          <div className="loading-skeleton-panel">
            <span className="loading-skeleton-line loading-skeleton-title" />
            <span className="loading-skeleton-chart" />
          </div>
          <div className="loading-skeleton-panel">
            <span className="loading-skeleton-line loading-skeleton-title" />
            <span className="loading-skeleton-chart" />
          </div>
        </div>
      </section>
      <span className="visually-hidden">Loading your BRED workspace…</span>
    </main>
  );
}

export function App() {
  const { status, profile, signOut, updateAccountName } = useAuth();
  const [activeModule, setActiveModule] = useState<ModuleKey>('DASHBOARD');
  const [duckyVisited, setDuckyVisited] = useState(false);
  const [accountDialogOpen, setAccountDialogOpen] = useState(false);

  useEffect(() => {
    if (activeModule === 'DUCKY') setDuckyVisited(true);
  }, [activeModule]);

  useEffect(() => {
    if (!profile) return;
    let active = true;
    const accessibleModules = visibleNavigation(profile.role).flatMap((group) => group.items.map((item) => item.id));
    void desktopRequest<{ activeModule: string }>('/api/v1/workspace').then(
      ({ activeModule: savedModule }) => {
        if (active && isModuleKey(savedModule) && accessibleModules.includes(savedModule)) {
          setActiveModule(savedModule);
        }
      },
      (error: unknown) => {
        if (active) toast.error(error instanceof Error ? error.message : 'The previous workspace could not be restored.');
      },
    );
    return () => { active = false; };
  }, [profile]);

  function navigateTo(module: ModuleKey) {
    setActiveModule(module);
    void desktopRequest<void>('/api/v1/workspace', {
      method: 'PUT',
      body: { activeModule: module },
    }).catch((error: unknown) => {
      toast.error(error instanceof Error ? error.message : 'Your selected workspace could not be saved.');
    });
  }

  if (status === 'initializing') return <LoadingScreen />;
  if (!profile) return <Login />;

  const moduleTitle: Record<ModuleKey, string> = {
    DASHBOARD: 'Dashboard',
    MESSAGES: 'Custom Messages',
    DUCKY: 'Ducky',
    RECEIPTS: 'Receipts',
    PROJECTS: 'Projects',
    LIVE_MAP: 'Live Project Map',
    CONSTRUCTION: 'Construction',
    BILLING_FINANCE: 'Billing & Finance',
    ROYALTIES: 'Royalties',
    SUPPLIERS: 'Suppliers',
    REPORTS: 'Reports',
    USERS: 'Users',
    ACTIVITY_LOG: 'Activity Log',
    COMPANIES: 'Companies',
    HISTORY: 'History',
    SETTINGS: 'Settings',
  };

  return (
    <div className="app-shell" style={{ '--sidebar-width': `${SIDEBAR_WIDTH_PX}px` } as React.CSSProperties}>
      <Sidebar
        role={profile.role}
        fullName={profile.fullName}
        email={profile.email}
        companyName={profile.companyName}
        activeModule={activeModule}
        onNavigate={navigateTo}
        onAccountClick={() => setAccountDialogOpen(true)}
      />
      <div className="workspace">
        <header className="workspace-header">
          <div>
            <p className="breadcrumb">Workspace / {moduleTitle[activeModule]}</p>
            <h1>{moduleTitle[activeModule]}</h1>
          </div>
          <div className="header-account">
            <button
              className="header-account-profile"
              type="button"
              aria-label={`Account details for ${profile.fullName || 'BRED user'}`}
              onClick={() => setAccountDialogOpen(true)}
            >
              <ProfileAvatar className="header-profile-avatar" name={profile.fullName} email={profile.email} />
              <span className="header-user">{profile.fullName}</span>
            </button>
            <span className="role-pill">{profile.role}</span>
            <button className="button button-quiet" type="button" onClick={() => void signOut()}>
              Sign out
            </button>
          </div>
        </header>

        <main className="workspace-content">
          <Suspense fallback={<div className="workspace-module-loading" role="status">Loading workspace…</div>}>
            <div key={activeModule} className="workspace-view-transition">
              {activeModule === 'DASHBOARD'
                ? <Dashboard />
                : activeModule === 'MESSAGES'
                  ? <MessagesWorkspace currentUserId={profile.id} currentUserRole={profile.role} />
                  : activeModule === 'CONSTRUCTION'
                    ? <ConstructionWorkspace view="construction" />
                    : activeModule === 'BILLING_FINANCE'
                      ? <ConstructionWorkspace view="billing" />
                      : activeModule === 'ROYALTIES'
                        ? <ConstructionWorkspace view="royalties" />
                        : activeModule !== 'DUCKY'
                          ? <ModuleWorkspace module={activeModule} />
                          : null}
            </div>
          </Suspense>
          {duckyVisited && (
            <Suspense fallback={<div className="workspace-module-loading" role="status">Loading Ducky…</div>}>
              <DuckyWorkspace
                active={activeModule === 'DUCKY'}
                userId={profile.id}
                userName={profile.fullName}
                userEmail={profile.email}
              />
            </Suspense>
          )}
        </main>
      </div>
      <Suspense fallback={null}>
        <BroadcastAnnouncement userId={profile.id} />
      </Suspense>
      {accountDialogOpen && (
        <AccountDialog
          profile={profile}
          onClose={() => setAccountDialogOpen(false)}
          onConfirm={async (fullName) => {
            await updateAccountName(fullName);
            setAccountDialogOpen(false);
            toast.success('Account name updated.');
          }}
        />
      )}
    </div>
  );
}
