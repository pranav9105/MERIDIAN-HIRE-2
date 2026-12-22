import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  LayoutDashboard,
  Briefcase,
  FilePlus2,
  ScanText,
  Upload,
  History,
  Users,
  Sparkles,
  GitCompareArrows,
  BookmarkCheck,
  CalendarClock,
  BarChart3,
  ShieldCheck,
  Settings,
  LogOut,
  Menu,
  X,
  Bell,
  CheckCheck,
  Compass,
  GraduationCap,
  Wand2,
  Map,
  TrendingUp,
  ClipboardList,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { api } from '../services/api.ts';
import { BrandLogo } from './BrandLogo.tsx';
import { ThemeToggle } from './ThemeToggle.tsx';
import type { PageRoute } from '../types.ts';

interface NotificationItem {
  id: number;
  title: string;
  message: string;
  is_read: number;
  created_at: string;
}

interface NavGroup {
  heading: string;
  items: Array<{ id: PageRoute; label: string; icon: React.ComponentType<{ className?: string }> }>;
}

const RECRUITER_NAV: NavGroup[] = [
  {
    heading: 'Overview',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    ],
  },
  {
    heading: 'Hiring',
    items: [
      { id: 'jobs', label: 'Job Management', icon: Briefcase },
      { id: 'create-job', label: 'Create Job', icon: FilePlus2 },
      { id: 'jd-analysis', label: 'JD Analysis', icon: ScanText },
    ],
  },
  {
    heading: 'Resumes & Matching',
    items: [
      { id: 'resume-upload', label: 'Resume Upload', icon: Upload },
      { id: 'resume-history', label: 'Processing History', icon: History },
      { id: 'candidates', label: 'Candidates', icon: Users },
      { id: 'matching-results', label: 'Match Results', icon: Sparkles },
      { id: 'candidate-comparison', label: 'Comparison', icon: GitCompareArrows },
      { id: 'shortlisted', label: 'Shortlisted', icon: BookmarkCheck },
    ],
  },
  {
    heading: 'Coordination',
    items: [
      { id: 'interviews', label: 'Interviews', icon: CalendarClock },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
  {
    heading: 'Market & Sources',
    items: [
      { id: 'job-discovery', label: 'Job Discovery', icon: Compass },
      { id: 'internships', label: 'Internships', icon: GraduationCap },
      { id: 'market-intelligence', label: 'Market Intel', icon: TrendingUp },
    ],
  },
];

const ADMIN_NAV: NavGroup[] = [
  {
    heading: 'Administration',
    items: [
      { id: 'admin-dashboard', label: 'Admin Dashboard', icon: ShieldCheck },
      { id: 'users', label: 'User Management', icon: Users },
      { id: 'analytics', label: 'Analytics', icon: BarChart3 },
      { id: 'settings', label: 'Platform Settings', icon: Settings },
    ],
  },
  ...RECRUITER_NAV.slice(1, 3),
  RECRUITER_NAV[4],
];

const CANDIDATE_NAV: NavGroup[] = [
  {
    heading: 'Candidate Portal',
    items: [
      { id: 'candidate-dashboard', label: 'My Dashboard', icon: LayoutDashboard },
      { id: 'jobs', label: 'Open Positions', icon: Briefcase },
      { id: 'resume-upload', label: 'Upload Resume', icon: Upload },
      { id: 'resume-history', label: 'My Resumes', icon: History },
      { id: 'interviews', label: 'My Interviews', icon: CalendarClock },
      { id: 'settings', label: 'Account Settings', icon: Settings },
    ],
  },
  {
    heading: 'Career Intelligence',
    items: [
      { id: 'job-discovery', label: 'Job Discovery', icon: Compass },
      { id: 'ai-recommendations', label: 'AI Recommendations', icon: Sparkles },
      { id: 'application-tracker', label: 'Application Tracker', icon: ClipboardList },
      { id: 'resume-tailoring', label: 'Resume Tailoring', icon: Wand2 },
      { id: 'career-gap', label: 'Career Gap Analyzer', icon: Map },
      { id: 'internships', label: 'Internships', icon: GraduationCap },
      { id: 'market-intelligence', label: 'Market Intelligence', icon: TrendingUp },
    ],
  },
];

const ROUTE_TITLES: Record<PageRoute, string> = {
  login: 'Sign In',
  register: 'Create Account',
  'forgot-password': 'Reset Password',
  dashboard: 'Recruiter Dashboard',
  'admin-dashboard': 'Admin Dashboard',
  'candidate-dashboard': 'Candidate Dashboard',
  jobs: 'Job Management',
  'create-job': 'Create Job Opening',
  'jd-analysis': 'Job Description Analysis',
  'resume-upload': 'Resume Upload',
  'resume-history': 'Resume Processing History',
  candidates: 'Candidate Listing',
  'candidate-profile': 'Candidate Profile',
  'matching-results': 'Candidate Matching Results',
  'candidate-comparison': 'Candidate Comparison',
  shortlisted: 'Shortlisted Candidates',
  interviews: 'Interview Management',
  analytics: 'Recruitment Analytics',
  users: 'User Management',
  settings: 'Settings',
  'job-discovery': 'Unified Job Discovery',
  'ai-recommendations': 'AI Job Recommendations',
  'application-tracker': 'Unified Application Tracker',
  'resume-tailoring': 'AI Resume Tailoring',
  'career-gap': 'Career Gap Analyzer',
  internships: 'Internships & Fresher Opportunities',
  'market-intelligence': 'Job Market Intelligence',
};

export function Layout({
  route,
  onNavigate,
  headerAction,
  children,
}: {
  route: PageRoute;
  onNavigate: (r: PageRoute) => void;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { user, logout } = useAuth();
  const { resolvedTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifLoading, setNotifLoading] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  const loadNotifications = useCallback(async () => {
    if (!user) return;
    setNotifLoading(true);
    try {
      const res = await api.get('/notifications');
      setNotifications(res.data.notifications || []);
    } catch {
      // ignore transient polling failure
    } finally {
      setNotifLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications, route]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    if (notifOpen) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [notifOpen]);

  const unreadCount = notifications.filter((n) => n.is_read === 0).length;

  const markRead = async (id: number) => {
    try {
      await api.put(`/notifications/${id}/read`);
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: 1 } : n)));
    } catch {
      // ignore
    }
  };

  const markAllRead = async () => {
    try {
      await api.put('/notifications/read-all');
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
    } catch {
      // ignore
    }
  };

  const navGroups =
    user?.role === 'admin' ? ADMIN_NAV : user?.role === 'candidate' ? CANDIDATE_NAV : RECRUITER_NAV;

  const handleNav = (id: PageRoute) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200">
      <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 shrink-0">
        <button
          type="button"
          onClick={() =>
            handleNav(
              user?.role === 'admin'
                ? 'admin-dashboard'
                : user?.role === 'candidate'
                  ? 'candidate-dashboard'
                  : 'dashboard',
            )
          }
          className="cursor-pointer focus:outline-none"
        >
          <BrandLogo variant={resolvedTheme === 'dark' ? 'light' : 'badge'} size="sm" />
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden text-slate-500 hover:text-slate-800 p-1"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {navGroups.map((group) => (
          <div key={group.heading}>
            <p className="px-3 mb-1.5 text-[11px] font-medium text-slate-400 tracking-wide">
              {group.heading}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active =
                  route === item.id ||
                  (route === 'candidate-profile' && item.id === 'candidates');
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNav(item.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-[13.5px] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-slate-900 text-white font-medium'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 font-normal'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-slate-200 p-4 shrink-0">
        <div className="min-w-0 mb-3">
          <p className="text-sm font-medium text-slate-900 truncate">{user?.fullName}</p>
          <p className="text-xs text-slate-500 truncate capitalize">
            {user?.role} · {user?.email}
          </p>
        </div>
        <button
          type="button"
          onClick={async () => {
            await logout();
            onNavigate('login');
          }}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-slate-900">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 sticky top-0 h-screen">{sidebarContent}</aside>

      {/* Mobile sidebar drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/35" onClick={() => setMobileOpen(false)} />
          <div className="relative z-10 w-64 max-w-[82vw] h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Main content area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded-md hover:bg-slate-100"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">Meridian Hire</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-semibold text-slate-900 truncate">{ROUTE_TITLES[route]}</h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {headerAction}
            <ThemeToggle />
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => {
                  const next = !notifOpen;
                  setNotifOpen(next);
                  if (next) loadNotifications();
                }}
                aria-label="Notifications"
                className="relative p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#5577F2] text-white text-[10px] font-mono font-semibold flex items-center justify-center tabular-nums">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden z-40">
                  <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">Notifications</p>
                      <p className="text-[11px] text-slate-500">
                        {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
                      </p>
                    </div>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={markAllRead}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#5577F2] hover:text-slate-900 cursor-pointer"
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {notifLoading && notifications.length === 0 ? (
                      <p className="px-4 py-6 text-xs text-slate-500 text-center">Loading...</p>
                    ) : notifications.length === 0 ? (
                      <p className="px-4 py-6 text-xs text-slate-500 text-center">
                        No notifications yet.
                      </p>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            if (n.is_read === 0) markRead(n.id);
                          }}
                          className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors cursor-pointer ${
                            n.is_read === 0 ? 'bg-slate-50/70' : 'bg-white'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p
                              className={`text-xs ${
                                n.is_read === 0
                                  ? 'font-semibold text-slate-900'
                                  : 'font-medium text-slate-700'
                              }`}
                            >
                              {n.title}
                            </p>
                            {n.is_read === 0 && (
                              <span className="w-1.5 h-1.5 rounded-full bg-[#5577F2] mt-1 shrink-0" />
                            )}
                          </div>
                          <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                            {n.message}
                          </p>
                          <p className="text-[10px] font-mono text-slate-400 mt-1 tabular-nums">
                            {String(n.created_at).slice(0, 16)}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1380px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
