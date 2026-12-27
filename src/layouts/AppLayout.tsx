import * as React from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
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
  useMarkNotificationsMutation,
  useNotificationsQuery,
  useOverviewQuery,
  useSettingsQuery,
  type WorkspaceDateRange,
} from '../hooks/useFinSightQueries';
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

export function AppLayout() {
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const [avatarFailed, setAvatarFailed] = React.useState(false);

  const { theme, toggleTheme } = useTheme();
  const { user, signOut } = useAuth();
  const { accountId, setAccountId, region, setRegion, dateRange, setDateRange } = useAccount();
  const { data: accounts = [] } = useAccountsQuery();
  const { data: overview } = useOverviewQuery(accountId);
  const { data: notifications = [] } = useNotificationsQuery();
  const { data: settings } = useSettingsQuery();
  const markNotif = useMarkNotificationsMutation();

  const navigate = useNavigate();
  const location = useLocation();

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
    ? `${isMockSession ? 'Demo Dataset' : 'AWS Telemetry'} · Synced ${formatRelativeTime(overview.lastScanAt)}`
    : isMockSession
    ? 'Demo Dataset · Illustrative'
    : 'AWS Sandbox · Ready to Scan';

  return (
    <div className="min-h-screen flex bg-[#F3F1E9] text-[#171D19] dark:bg-[#0F1412] dark:text-[#ECEAE2]">
      {/* Mobile Sidebar Backdrop */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#171D19]/50 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Collapsible Sidebar (248px expanded / 72px collapsed) */}
      <aside
        aria-label="Primary Workstation Navigation"
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex flex-col border-r border-[#DDD9CD] bg-[#FFFFFF] transition-all duration-150 dark:border-[#27322D] dark:bg-[#161D1A] lg:static',
          collapsed ? 'lg:w-[72px]' : 'lg:w-[248px]',
          mobileNavOpen ? 'translate-x-0 w-[248px]' : '-translate-x-full lg:translate-x-0'
        )}
      >
        <div className="flex h-16 items-center justify-between border-b border-[#EAE6DA] px-4 dark:border-[#27322D]">
          <NavLink
            to="/app/overview"
            className="flex items-center gap-2.5 overflow-hidden whitespace-nowrap"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#245C46] font-mono text-xs font-semibold text-white dark:bg-[#3B8E6C] dark:text-[#0F1412]">
              FS
            </span>
            {!collapsed && (
              <span className="font-display text-base font-bold tracking-tight text-[#171D19] dark:text-[#ECEAE2]">
                FinSight
              </span>
            )}
          </NavLink>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation menu"
            className="flex h-9 w-9 items-center justify-center rounded-md text-[#525C55] hover:bg-[#ECE9DF] dark:text-[#A2ACA5] dark:hover:bg-[#1D2723] lg:hidden cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 p-3">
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
                    'flex h-10 items-center gap-3 rounded-md px-3 text-sm font-medium whitespace-nowrap',
                    isActive
                      ? 'bg-[#245C46] text-white dark:bg-[#3B8E6C] dark:text-[#0F1412]'
                      : 'text-[#525C55] hover:bg-[#ECE9DF] hover:text-[#171D19] dark:text-[#A2ACA5] dark:hover:bg-[#1D2723] dark:hover:text-[#ECEAE2]',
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

        <div className="border-t border-[#EAE6DA] p-3 dark:border-[#27322D] space-y-2">
          {!collapsed && (
            <div className="flex items-center gap-2 rounded-md border border-[#EAE6DA] bg-[#FAF9F5] px-2.5 py-2 text-[11px] text-[#525C55] dark:border-[#27322D] dark:bg-[#121815] dark:text-[#A2ACA5]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#245C46] dark:text-[#C9E879] shrink-0" />
              <span className="truncate">Read-only IAM posture</span>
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
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky 64px Top Utility Bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-[#DDD9CD] bg-[#FFFFFF]/95 px-4 backdrop-blur-xs dark:border-[#27322D] dark:bg-[#161D1A]/95 lg:px-6">
          {/* Left: Mobile Drawer Trigger + Context Selectors */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-[#DDD9CD] bg-[#FAF9F5] text-[#171D19] hover:bg-[#ECE9DF] dark:border-[#27322D] dark:bg-[#1D2723] dark:text-[#ECEAE2] lg:hidden cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>

            {/* AWS Account / Demo Dataset Selector */}
            <div className="w-[170px] sm:w-[244px]">
              <Select value={accountId} onValueChange={setAccountId}>
                <SelectTrigger aria-label="Select AWS Account" className="h-9 text-xs">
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
            <div className="hidden sm:block w-[128px]">
              <Select value={region} onValueChange={setRegion}>
                <SelectTrigger aria-label="Select AWS Region" className="h-9 text-xs">
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <Globe className="h-3 w-3 text-[#525C55] dark:text-[#A2ACA5] shrink-0" />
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
            <div className="hidden md:block w-[116px]">
              <Select
                value={dateRange}
                onValueChange={(val) => setDateRange(val as WorkspaceDateRange)}
              >
                <SelectTrigger aria-label="Select Date Range" className="h-9 text-xs">
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <Calendar className="h-3 w-3 text-[#525C55] dark:text-[#A2ACA5] shrink-0" />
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
          <div className="flex items-center gap-2 shrink-0">
            {/* Data Freshness Indicator */}
            <div
              title={activeAccount ? `Account ${activeAccount.accountId}` : undefined}
              className="hidden xl:flex items-center gap-1.5 rounded-md border border-[#EAE6DA] bg-[#FAF9F5] px-2.5 py-1.5 font-mono text-[11px] text-[#525C55] dark:border-[#27322D] dark:bg-[#121815] dark:text-[#A2ACA5] whitespace-nowrap"
            >
              <Clock className="h-3.5 w-3.5 text-[#245C46] dark:text-[#C9E879]" />
              <span>{freshnessLabel}</span>
            </div>

            {/* Notifications */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Notifications"
                  className="relative h-9 w-9"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-sm bg-[#245C46] px-1 text-[10px] font-semibold text-white tabular-nums dark:bg-[#C9E879] dark:text-[#171D19]">
                      {unreadCount}
                    </span>
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80 p-2">
                <div className="flex items-center justify-between px-2 py-1.5">
                  <span className="text-xs font-semibold text-[#171D19] dark:text-[#ECEAE2]">
                    Notifications
                  </span>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={() => markNotif.mutate(undefined)}
                      className="text-[11px] font-medium text-[#245C46] hover:underline dark:text-[#C9E879] cursor-pointer"
                    >
                      Mark all read
                    </button>
                  )}
                </div>
                <DropdownMenuSeparator />
                <div className="max-h-72 overflow-y-auto space-y-1">
                  {notifications.length === 0 ? (
                    <p className="px-2 py-4 text-center text-xs text-[#525C55] dark:text-[#A2ACA5]">
                      No notifications
                    </p>
                  ) : (
                    notifications.map((n) => (
                      <DropdownMenuItem
                        key={n.id}
                        onClick={() => {
                          markNotif.mutate(n.id);
                          navigate(n.linkTo);
                        }}
                        className="flex flex-col items-start gap-1 py-2"
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span
                            className={cn(
                              'text-xs font-medium',
                              !n.read
                                ? 'text-[#171D19] dark:text-[#ECEAE2]'
                                : 'text-[#525C55] dark:text-[#A2ACA5]'
                            )}
                          >
                            {n.title}
                          </span>
                          <span className="text-[10px] text-[#525C55] dark:text-[#A2ACA5] tabular-nums shrink-0">
                            {formatRelativeTime(n.timestamp)}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#525C55] dark:text-[#A2ACA5] line-clamp-2">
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
              className="h-9 w-9"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>

            {/* User Profile */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Open profile menu"
                  className="flex h-9 items-center gap-2 rounded-md border border-[#DDD9CD] bg-[#FFFFFF] px-2 pr-2.5 text-xs font-medium text-[#171D19] hover:bg-[#ECE9DF]/60 dark:border-[#27322D] dark:bg-[#161D1A] dark:text-[#ECEAE2] dark:hover:bg-[#1D2723] cursor-pointer"
                >
                  {!avatarFailed ? (
                    <img
                      src={AVATAR_SRC}
                      alt={settings?.profile.fullName ?? 'Elena Vance'}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarFailed(true)}
                      className="h-5 w-5 rounded object-cover"
                    />
                  ) : (
                    <span className="flex h-5 w-5 items-center justify-center rounded bg-[#245C46] text-[10px] font-semibold text-white">
                      EV
                    </span>
                  )}
                  <span className="hidden lg:inline max-w-[110px] truncate">
                    {user?.fullName ?? settings?.profile.fullName ?? 'Elena Vance'}
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <div className="px-2.5 py-2">
                  <p className="text-xs font-semibold text-[#171D19] dark:text-[#ECEAE2]">
                    {user?.fullName ?? settings?.profile.fullName ?? 'Elena Vance'}
                  </p>
                  <p className="text-[11px] text-[#525C55] dark:text-[#A2ACA5] truncate">
                    {user?.email ?? settings?.profile.email ?? 'elena.vance@acme-cloud.io'}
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
          className="border-b border-[#854D0E]/25 bg-[#FDF7EC] px-4 py-2 text-xs text-[#5C3D0E] dark:border-[#D89B45]/30 dark:bg-[#1E1A11] dark:text-[#F5DBA7] lg:px-6"
        >
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 font-medium">
              <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-[#854D0E] dark:bg-[#D89B45]" aria-hidden="true" />
              <span>
                {isMockSession ? (
                  <>
                    <strong>Demo data, not connected to AWS</strong> — Savings shown are deterministic estimates (not realized) and no live AWS changes are executed.
                  </>
                ) : (
                  <>
                    <strong>Read-only AWS posture active</strong> — Potential savings are estimates, not guaranteed or realized savings, and FinSight never modifies AWS resources.
                  </>
                )}
              </span>
            </p>
            <NavLink
              to="/app/settings"
              className="font-semibold text-[#854D0E] underline underline-offset-2 hover:opacity-80 dark:text-[#D89B45]"
            >
              {isMockSession ? 'AWS IAM Setup & Error Test' : 'AWS Role & Rules'}
            </NavLink>
          </div>
        </div>

        {/* Page Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
