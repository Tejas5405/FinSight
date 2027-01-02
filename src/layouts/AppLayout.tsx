import * as React from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Bell,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  DollarSign,
  FileSearch,
  Globe,
  LayoutDashboard,
  Menu,
  Moon,
  Settings,
  ShieldCheck,
  Sun,
  Wrench,
  X,
} from 'lucide-react';
import { cn, formatRelativeTime } from '../lib/utils';
import { isMockApiMode } from '../api';
import { useTheme } from '../hooks/useTheme';
import { useAuth } from '../hooks/useAuth';
import {
  useAccount,
  useAccountsQuery,
  useOverviewQuery,
  type WorkspaceDateRange,
} from '../hooks/useFinSightQueries';
import { FinSightMark } from '../components/shared/FinSightMark';
import { Button } from '../components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';

const AVATAR_SRC = '/src/assets/images/avatar_cloud_architect_1798316483079.jpg';

const NAV_ITEMS = [
  { to: '/app/overview', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/app/findings', label: 'Findings', icon: FileSearch },
  { to: '/app/scans', label: 'Scans', icon: Activity },
  { to: '/app/costs', label: 'Costs', icon: DollarSign },
  { to: '/app/remediation', label: 'Remediation', icon: Wrench },
  { to: '/app/settings', label: 'Settings', icon: Settings },
];

const DEFAULT_WORKSPACE_REGIONS = ['us-east-1', 'us-west-2', 'eu-west-1'];
const READ_NOTIFS_STORAGE_KEY = 'finsight.notifications.read.v1';

function loadReadNotificationIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(READ_NOTIFS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((id) => typeof id === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

export function AppLayout() {
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const [avatarFailed, setAvatarFailed] = React.useState(false);
  const [readNotifIds, setReadNotifIds] = React.useState<Set<string>>(() =>
    loadReadNotificationIds()
  );

  const { theme, toggleTheme } = useTheme();
  const { user, signOut } = useAuth();
  const { accountId, setAccountId, region, setRegion, dateRange, setDateRange } = useAccount();
  const { data: accounts = [] } = useAccountsQuery();
  const { data: overview } = useOverviewQuery(accountId);

  const navigate = useNavigate();
  const location = useLocation();

  const notifications = React.useMemo(() => {
    if (!overview) return [];
    const items: {
      id: string;
      title: string;
      description: string;
      timestamp: string;
      read: boolean;
      linkTo: string;
    }[] = [];
    for (const scan of overview.recentScans.slice(0, 2)) {
      const id = `notif-scan-${scan.id}`;
      items.push({
        id,
        title:
          scan.status === 'failed'
            ? `AWS scan failed (${scan.accountId})`
            : scan.status === 'running'
            ? `AWS scan in progress (${scan.accountId})`
            : `AWS scan completed (${scan.findingsCount} findings)`,
        description:
          scan.status === 'failed'
            ? scan.error || 'Inspect scan logs and IAM AssumeRole permissions.'
            : `${scan.resourcesScanned} resources inspected across ${scan.regions.join(', ') || 'configured regions'}.`,
        timestamp: scan.finishedAt ?? scan.startedAt,
        read: readNotifIds.has(id),
        linkTo: `/app/scans/${scan.id}`,
      });
    }
    for (const finding of overview.topOpportunities.slice(0, 3)) {
      const id = `notif-finding-${finding.id}`;
      items.push({
        id,
        title: `${finding.severity.toUpperCase()}: ${finding.resourceId}`,
        description: finding.title,
        timestamp: finding.detectedAt,
        read: readNotifIds.has(id),
        linkTo: `/app/findings/${finding.id}`,
      });
    }
    return items;
  }, [overview, readNotifIds]);

  const markLocalNotifsRead = React.useCallback((ids: string[]) => {
    setReadNotifIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      try {
        window.localStorage.setItem(READ_NOTIFS_STORAGE_KEY, JSON.stringify(Array.from(next)));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const activeAccount = accounts.find((a) => a.id === accountId);

  const workspaceRegions = React.useMemo(() => {
    const regions = new Set<string>(DEFAULT_WORKSPACE_REGIONS);
    if (activeAccount?.primaryRegion) regions.add(activeAccount.primaryRegion);
    if (region && region !== 'all') regions.add(region);
    for (const scan of overview?.recentScans ?? []) {
      for (const r of scan.regions ?? []) regions.add(r);
    }
    for (const f of [...(overview?.topOpportunities ?? []), ...(overview?.recentFindings ?? [])]) {
      if (f.region) regions.add(f.region);
    }
    return [
      { value: 'all', label: 'All Regions' },
      ...Array.from(regions).sort().map((r) => ({ value: r, label: r })),
    ];
  }, [activeAccount, overview, region]);

  React.useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  React.useEffect(() => {
    if (accounts.length > 0 && !accounts.some((acc) => acc.id === accountId)) {
      setAccountId(accounts[0].id);
    }
  }, [accounts, accountId, setAccountId]);

  const isMockSession = isMockApiMode || activeAccount?.status === 'mock-dataset';
  const freshnessLabel = overview?.lastScanAt
    ? `${isMockSession ? 'Demo' : 'AWS'} · Synced ${formatRelativeTime(overview.lastScanAt)}`
    : isMockSession
    ? 'Demo · Illustrative'
    : 'AWS · Ready to Scan';

  return (
    <div className="min-h-screen flex bg-fs-canvas text-fs-ink">
      <a href="#main-content" className="fs-skip-link">
        Skip to main content
      </a>

      {/* Mobile Sidebar Backdrop */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#061529]/60 backdrop-blur-[1px] lg:hidden"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Collapsible Precision Sidebar (240px expanded / 68px collapsed) */}
      <aside
        aria-label="Primary Workstation Navigation"
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex flex-col border-r border-fs-border bg-fs-surface transition-all duration-200 lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto lg:shrink-0',
          collapsed ? 'lg:w-[68px]' : 'lg:w-[240px]',
          mobileNavOpen ? 'translate-x-0 w-[256px] shadow-fs-popover lg:shadow-none' : '-translate-x-full lg:translate-x-0'
        )}
      >
        <div className="flex h-14 items-center justify-between border-b border-fs-border-subtle px-4">
          <NavLink
            to="/app/overview"
            className={cn(
              'flex items-center gap-2.5 overflow-hidden whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-cobalt',
              collapsed && 'lg:mx-auto'
            )}
          >
            <FinSightMark className="h-6 w-6" />
            {!collapsed && (
              <div className="flex flex-col leading-none">
                <span className="font-display text-[16px] font-bold tracking-[-0.03em] text-fs-cobalt dark:text-fs-ink">
                  FinSight
                </span>
                <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-fs-ink-muted mt-0.5">
                  Control Room
                </span>
              </div>
            )}
          </NavLink>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation menu"
            className="flex h-8 w-8 items-center justify-center rounded-none text-fs-ink-muted hover:bg-fs-surface-subtle hover:text-fs-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-cobalt lg:hidden cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-0.5 p-2.5">
          {!collapsed && (
            <p className="px-2.5 pb-1.5 pt-2 text-[10px] font-semibold uppercase tracking-wider text-fs-ink-muted">
              Workspace
            </p>
          )}
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  cn(
                    'relative flex h-9 items-center gap-2.5 rounded-none px-2.5 text-[13px] font-medium transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-cobalt border',
                    isActive
                      ? 'bg-[#0755B5] text-[#F4F2E8] border-[#0755B5] dark:bg-[#F4F2E8] dark:text-[#061529] dark:border-[#F4F2E8]'
                      : 'border-transparent text-fs-ink-muted hover:bg-fs-surface-subtle hover:text-fs-ink hover:border-fs-border',
                    collapsed && 'lg:justify-center lg:px-2'
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed && <span>{item.label}</span>}
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-fs-border-subtle p-2.5 space-y-1.5">
          {!collapsed && (
            <div className="flex items-center gap-2 rounded-none border border-dashed border-fs-border bg-fs-surface-subtle/60 px-2.5 py-2 text-[11px] text-fs-ink-muted">
              <ShieldCheck className="h-3.5 w-3.5 text-fs-teal-deep dark:text-fs-teal shrink-0" />
              <span className="truncate font-medium">Read-only IAM posture</span>
            </div>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden w-full justify-center lg:flex"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <>
                <ChevronLeft className="h-4 w-4" />
                <span>Collapse Sidebar</span>
              </>
            )}
          </Button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-x-clip">
        {/* Sticky 56px Top Utility Bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2.5 border-b border-fs-border bg-fs-surface/95 px-4 backdrop-blur-xs lg:px-6">
          {/* Left: Mobile Drawer Trigger + Context Selectors */}
          <div className="flex flex-1 items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-none border border-fs-border bg-fs-surface text-fs-ink hover:bg-fs-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-cobalt lg:hidden cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>

            {/* AWS Account / Demo Dataset Selector */}
            <div className="min-w-0 flex-1 max-w-[172px] sm:flex-none sm:w-[232px] sm:max-w-none">
              <Select value={accountId} onValueChange={setAccountId}>
                <SelectTrigger aria-label="Select AWS Account" className="h-8 px-2.5 text-xs">
                  <SelectValue placeholder="Select Account" />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((acc) => (
                    <SelectItem key={acc.id} value={acc.id}>
                      {acc.status === 'mock-dataset' ? 'Demo: ' : ''}
                      {acc.name} ({acc.accountId.slice(-4)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Region Selector */}
            <div className="hidden sm:block w-[144px]">
              <Select value={region} onValueChange={setRegion}>
                <SelectTrigger aria-label="Select AWS Region" className="h-8 px-2.5 text-xs">
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <Globe className="h-3.5 w-3.5 text-fs-ink-muted shrink-0" />
                    <SelectValue placeholder="Region" />
                  </span>
                </SelectTrigger>
                <SelectContent>
                  {workspaceRegions.map((r) => (
                    <SelectItem key={r.value} value={r.value}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Date Range Selector */}
            <div className="hidden md:block w-[124px]">
              <Select
                value={dateRange}
                onValueChange={(val) => setDateRange(val as WorkspaceDateRange)}
              >
                <SelectTrigger aria-label="Select Date Range" className="h-8 px-2.5 text-xs">
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <Calendar className="h-3.5 w-3.5 text-fs-ink-muted shrink-0" />
                    <SelectValue placeholder="Period" />
                  </span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="7d">Last 7d</SelectItem>
                  <SelectItem value="30d">Last 30d</SelectItem>
                  <SelectItem value="90d">Last 90d</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Right: Data Freshness, Notifications, Theme Toggle, Profile */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Unboxed Data Freshness Metadata */}
            <div
              title={activeAccount ? `Account ${activeAccount.accountId}` : undefined}
              className="hidden xl:flex items-center gap-1.5 pr-2 font-mono text-[11px] text-fs-ink-muted whitespace-nowrap tabular-nums"
            >
              <Clock className="h-3.5 w-3.5 text-fs-teal-deep dark:text-fs-teal shrink-0" />
              <span>{freshnessLabel}</span>
            </div>

            {/* Notifications */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Notifications"
                  className="relative h-8 w-8"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-none bg-fs-teal-deep px-1 text-[10px] font-semibold text-[#F4F2E8] tabular-nums dark:text-[#061529]">
                      {unreadCount}
                    </span>
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80 p-2">
                <div className="flex items-center justify-between px-2 py-1.5">
                  <span className="text-xs font-semibold text-fs-ink">
                    Notifications
                  </span>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        markLocalNotifsRead(notifications.map((n) => n.id));
                      }}
                      className="text-[11px] font-medium text-fs-teal-deep hover:underline dark:text-fs-teal cursor-pointer"
                    >
                      Mark all read
                    </button>
                  )}
                </div>
                <DropdownMenuSeparator />
                <div className="max-h-72 overflow-y-auto space-y-0.5">
                  {notifications.length === 0 ? (
                    <p className="px-2 py-4 text-center text-xs text-fs-ink-muted">
                      No notifications
                    </p>
                  ) : (
                    notifications.map((n) => (
                      <DropdownMenuItem
                        key={n.id}
                        onClick={() => {
                          markLocalNotifsRead([n.id]);
                          navigate(n.linkTo);
                        }}
                        className="flex flex-col items-start gap-1 py-2"
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span
                            className={cn(
                              'text-xs font-medium',
                              !n.read ? 'text-fs-ink' : 'text-fs-ink-muted'
                            )}
                          >
                            {n.title}
                          </span>
                          <span className="text-[10px] text-fs-ink-muted tabular-nums shrink-0 font-mono">
                            {formatRelativeTime(n.timestamp)}
                          </span>
                        </div>
                        <p className="text-[11px] text-fs-ink-muted line-clamp-2">
                          {n.description}
                        </p>
                      </DropdownMenuItem>
                    ))
                  )}
                </div>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Theme Toggle */}
            <Button
              variant="outline"
              size="icon"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="h-8 w-8"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>

            {/* User Profile */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Open profile menu"
                  className="flex h-8 items-center gap-2 rounded-none border border-fs-border bg-fs-surface px-1.5 pr-2 text-xs font-medium text-fs-ink transition-colors hover:bg-fs-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-cobalt cursor-pointer"
                >
                  {!avatarFailed ? (
                    <img
                      src={AVATAR_SRC}
                      alt={user?.fullName ?? 'Workspace User'}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarFailed(true)}
                      className="h-5 w-5 rounded-none object-cover"
                    />
                  ) : (
                    <span className="flex h-5 w-5 items-center justify-center rounded-none bg-[#0755B5] text-[10px] font-semibold text-[#F4F2E8]">
                      {(user?.fullName ?? 'WU')
                        .split(' ')
                        .map((part) => part[0])
                        .join('')
                        .slice(0, 2)
                        .toUpperCase()}
                    </span>
                  )}
                  <span className="hidden lg:inline max-w-[112px] truncate">
                    {user?.fullName ?? 'Workspace User'}
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <div className="px-2.5 py-2">
                  <p className="text-xs font-semibold text-fs-ink">
                    {user?.fullName ?? 'Workspace User'}
                  </p>
                  <p className="text-[11px] text-fs-ink-muted truncate font-mono">
                    {user?.email ?? ''}
                  </p>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => navigate('/app/settings')}>
                  Settings & AWS Integration
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate('/app/scans')}>
                  Scan History
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate('/')}>
                  Public Website
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => {
                    navigate('/', { replace: true });
                    window.setTimeout(() => signOut(), 0);
                  }}
                >
                  Sign Out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Persistent Demo / Advisory Truthfulness Banner */}
        <div
          role="status"
          data-testid="demo-data-banner"
          className="border-b border-fs-warning/25 bg-fs-warning-soft px-4 py-1.5 text-[11px] leading-snug text-fs-warning-ink sm:text-xs lg:px-6"
        >
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p className="flex items-start sm:items-center gap-1.5 sm:gap-2 font-medium min-w-0">
              {isMockSession ? (
                <AlertTriangle className="mt-0.5 sm:mt-0 h-3.5 w-3.5 shrink-0 text-fs-warning" aria-hidden="true" />
              ) : (
                <ShieldCheck className="mt-0.5 sm:mt-0 h-3.5 w-3.5 shrink-0 text-fs-warning" aria-hidden="true" />
              )}
              <span className="min-w-0">
                {isMockSession ? (
                  <>
                    <strong>Demo data (no live AWS)</strong>
                    <span className="hidden sm:inline">
                      {' '}— Savings shown are deterministic estimates (not realized) and no live AWS changes are executed.
                    </span>
                    <span className="sm:hidden"> — Estimates only; no AWS changes executed.</span>
                  </>
                ) : (
                  <>
                    <strong>Read-only AWS posture</strong>
                    <span className="hidden sm:inline">
                      {' '}— Potential savings are estimates, not guaranteed or realized savings, and FinSight never modifies AWS resources.
                    </span>
                    <span className="sm:hidden"> — Estimates only; read-only IAM.</span>
                  </>
                )}
              </span>
            </p>
            <NavLink
              to="/app/settings"
              className="font-semibold text-fs-warning underline underline-offset-2 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-cobalt rounded-none whitespace-nowrap shrink-0"
            >
              {isMockSession ? 'AWS IAM Setup' : 'AWS Role & Rules'}
            </NavLink>
          </div>
        </div>

        {/* Page Viewport */}
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 min-w-0 p-4 sm:p-6 max-w-[1440px] w-full mx-auto focus:outline-none"
        >
          <div key={location.pathname} className="fs-page-appear">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
