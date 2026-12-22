import React, { useState, useEffect } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Mail,
  Lock,
  User,
  Eye,
  EyeOff,
  ChevronDown,
  Loader2,
  Briefcase,
  ShieldCheck,
  UserCheck,
  Building2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { api, extractApiError } from '../services/api.ts';
import { BrandLogo } from '../components/BrandLogo.tsx';
import { ThemeToggle } from '../components/ThemeToggle.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { GoogleSignInButton } from '../components/GoogleSignInButton.tsx';
import { launchGoogleOAuthPopup } from '../utils/googleOAuthClient.ts';
import type { PageRoute } from '../types.ts';

const REMEMBER_EMAIL_KEY = 'meridian_hire_remembered_email';

interface DemoAccount {
  id: 'recruiter' | 'admin' | 'candidate';
  role: string;
  description: string;
  email: string;
  password: string;
  icon: React.ComponentType<{ className?: string }>;
}

const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    id: 'recruiter',
    role: 'Recruiter',
    description: 'Manage jobs, upload resumes, review match scores & shortlists',
    email: 'recruiter@meridianhire.io',
    password: 'Recruiter@1234',
    icon: Briefcase,
  },
  {
    id: 'admin',
    role: 'Admin',
    description: 'Oversee user accounts, audit activity & scoring settings',
    email: 'admin@meridianhire.io',
    password: 'Admin@1234',
    icon: ShieldCheck,
  },
  {
    id: 'candidate',
    role: 'Candidate',
    description: 'Maintain profile, upload resume & track application status',
    email: 'candidate@meridianhire.io',
    password: 'Candidate@1234',
    icon: UserCheck,
  },
];

function RecruitmentWorkflowIllustration() {
  return (
    <div className="relative w-full max-w-[540px] select-none" aria-hidden="true">
      <svg
        viewBox="0 0 540 272"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-auto overflow-visible"
      >
        <defs>
          <linearGradient id="mh-card-bg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1D2B46" stopOpacity="0.96" />
            <stop offset="100%" stopColor="#141E33" stopOpacity="0.96" />
          </linearGradient>
          <linearGradient id="mh-core-bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#5577F2" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#18243B" stopOpacity="0.96" />
          </linearGradient>
          <linearGradient id="mh-edge" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#5577F2" stopOpacity="0.35" />
            <stop offset="50%" stopColor="#8AA3FF" stopOpacity="0.8" />
            <stop offset="100%" stopColor="#5577F2" stopOpacity="0.35" />
          </linearGradient>
          <radialGradient id="mh-hub-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#5577F2" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#5577F2" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Subtle ambient glow behind matching engine hub */}
        <circle cx="246" cy="112" r="78" fill="url(#mh-hub-glow)" />

        {/* Connector paths: Resume -> Matching Core */}
        <path
          d="M156 112 C180 112, 184 112, 206 112"
          stroke="url(#mh-edge)"
          strokeWidth="1.5"
        />
        <circle cx="156" cy="112" r="3" fill="#5577F2" />

        {/* Connector paths: Matching Core -> 3 Ranked Candidate Cards */}
        <path
          d="M286 112 C310 112, 314 48, 338 48"
          stroke="url(#mh-edge)"
          strokeWidth="1.5"
        />
        <path
          d="M286 112 C310 112, 314 112, 338 112"
          stroke="url(#mh-edge)"
          strokeWidth="1.5"
          strokeDasharray="4 4"
        />
        <path
          d="M286 112 C310 112, 314 176, 338 176"
          stroke="#FFFFFF"
          strokeOpacity="0.16"
          strokeWidth="1.25"
        />
        <circle cx="338" cy="48" r="2.75" fill="#5577F2" />
        <circle cx="338" cy="112" r="2.75" fill="#8AA3FF" />
        <circle cx="338" cy="176" r="2.5" fill="#64748B" />

        {/* Left Card: Parsed Resume Document */}
        <rect
          x="8"
          y="34"
          width="148"
          height="156"
          rx="10"
          fill="url(#mh-card-bg)"
          stroke="#FFFFFF"
          strokeOpacity="0.1"
        />
        <rect x="22" y="50" width="22" height="22" rx="5" fill="#5577F2" fillOpacity="0.18" />
        <path
          d="M29 56.5H37M29 60.5H37M29 64.5H34"
          stroke="#9BB1FF"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        <text
          x="52"
          y="59"
          fill="#F8FAFC"
          fontSize="10.5"
          fontWeight="600"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          Resume.pdf
        </text>
        <text
          x="52"
          y="71"
          fill="#94A3B8"
          fontSize="8.5"
          fontFamily="DM Sans, sans-serif"
        >
          Structured extract
        </text>

        {/* Resume content lines */}
        <rect x="22" y="88" width="120" height="1" fill="#FFFFFF" fillOpacity="0.08" />
        <text x="22" y="105" fill="#94A3B8" fontSize="8" fontFamily="DM Sans, sans-serif">
          Skills normalized
        </text>
        <rect x="22" y="113" width="52" height="16" rx="4" fill="#FFFFFF" fillOpacity="0.06" />
        <text x="31" y="124" fill="#E2E8F0" fontSize="8" fontFamily="JetBrains Mono, monospace">
          Python
        </text>
        <rect x="79" y="113" width="60" height="16" rx="4" fill="#FFFFFF" fillOpacity="0.06" />
        <text x="88" y="124" fill="#E2E8F0" fontSize="8" fontFamily="JetBrains Mono, monospace">
          PyTorch
        </text>
        <rect x="22" y="135" width="44" height="16" rx="4" fill="#FFFFFF" fillOpacity="0.06" />
        <text x="31" y="146" fill="#E2E8F0" fontSize="8" fontFamily="JetBrains Mono, monospace">
          SQL
        </text>
        <rect x="71" y="135" width="68" height="16" rx="4" fill="#5577F2" fillOpacity="0.16" />
        <text x="80" y="146" fill="#B6C6FF" fontSize="8" fontFamily="JetBrains Mono, monospace">
          FastAPI
        </text>

        <rect x="22" y="164" width="76" height="5" rx="2.5" fill="#FFFFFF" fillOpacity="0.16" />
        <rect x="22" y="174" width="108" height="4" rx="2" fill="#FFFFFF" fillOpacity="0.08" />

        {/* Center Node: Hybrid Matching Engine */}
        <rect
          x="206"
          y="72"
          width="80"
          height="80"
          rx="14"
          fill="url(#mh-core-bg)"
          stroke="#5577F2"
          strokeOpacity="0.65"
          strokeWidth="1.25"
        />
        <circle
          cx="246"
          cy="104"
          r="15"
          stroke="#9BB1FF"
          strokeOpacity="0.4"
          strokeWidth="1.25"
        />
        <path
          d="M246 89 A15 15 0 0 1 261 104"
          stroke="#5577F2"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <path
          d="M240.5 104.5L244.5 108.5L252 100.5"
          stroke="#FFFFFF"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <text
          x="246"
          y="133"
          textAnchor="middle"
          fill="#E2E8F0"
          fontSize="8.5"
          fontWeight="600"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          Hybrid Match
        </text>
        <text
          x="246"
          y="144"
          textAnchor="middle"
          fill="#94A3B8"
          fontSize="7.2"
          fontFamily="JetBrains Mono, monospace"
        >
          TF-IDF · Vector
        </text>

        {/* Right Card 1: Top Ranked Candidate (94%) */}
        <rect
          x="338"
          y="20"
          width="194"
          height="56"
          rx="10"
          fill="url(#mh-card-bg)"
          stroke="#5577F2"
          strokeOpacity="0.52"
        />
        <circle cx="362" cy="48" r="13" fill="#5577F2" fillOpacity="0.22" />
        <text
          x="362"
          y="51.5"
          textAnchor="middle"
          fill="#DCE4FF"
          fontSize="9"
          fontWeight="600"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          AK
        </text>
        <text
          x="383"
          y="42"
          fill="#F8FAFC"
          fontSize="10"
          fontWeight="600"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          Ananya Kulkarni
        </text>
        <text x="383" y="54" fill="#94A3B8" fontSize="8" fontFamily="DM Sans, sans-serif">
          Senior ML · 4.5 yrs
        </text>
        <text
          x="518"
          y="45"
          textAnchor="end"
          fill="#FFFFFF"
          fontSize="12"
          fontWeight="600"
          fontFamily="JetBrains Mono, monospace"
        >
          94%
        </text>
        <rect x="470" y="51" width="48" height="3.5" rx="1.75" fill="#FFFFFF" fillOpacity="0.1" />
        <rect x="470" y="51" width="45" height="3.5" rx="1.75" fill="#5577F2" />

        {/* Right Card 2: Second Candidate (88%) */}
        <rect
          x="338"
          y="84"
          width="194"
          height="56"
          rx="10"
          fill="url(#mh-card-bg)"
          stroke="#FFFFFF"
          strokeOpacity="0.1"
        />
        <circle cx="362" cy="112" r="13" fill="#334155" />
        <text
          x="362"
          y="115.5"
          textAnchor="middle"
          fill="#E2E8F0"
          fontSize="9"
          fontWeight="600"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          PN
        </text>
        <text
          x="383"
          y="106"
          fill="#F1F5F9"
          fontSize="10"
          fontWeight="600"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          Priya Nair
        </text>
        <text x="383" y="118" fill="#94A3B8" fontSize="8" fontFamily="DM Sans, sans-serif">
          Applied NLP · 4.0 yrs
        </text>
        <text
          x="518"
          y="109"
          textAnchor="end"
          fill="#E2E8F0"
          fontSize="12"
          fontWeight="600"
          fontFamily="JetBrains Mono, monospace"
        >
          88%
        </text>
        <rect x="470" y="115" width="48" height="3.5" rx="1.75" fill="#FFFFFF" fillOpacity="0.1" />
        <rect x="470" y="115" width="41" height="3.5" rx="1.75" fill="#8AA3FF" />

        {/* Right Card 3: Third Candidate (79%) */}
        <rect
          x="338"
          y="148"
          width="194"
          height="56"
          rx="10"
          fill="url(#mh-card-bg)"
          stroke="#FFFFFF"
          strokeOpacity="0.08"
        />
        <circle cx="362" cy="176" r="13" fill="#1E293B" />
        <text
          x="362"
          y="179.5"
          textAnchor="middle"
          fill="#CBD5E1"
          fontSize="9"
          fontWeight="600"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          RD
        </text>
        <text
          x="383"
          y="170"
          fill="#E2E8F0"
          fontSize="10"
          fontWeight="600"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          Rohan Deshmukh
        </text>
        <text x="383" y="182" fill="#94A3B8" fontSize="8" fontFamily="DM Sans, sans-serif">
          Full-Stack AI · 3.0 yrs
        </text>
        <text
          x="518"
          y="173"
          textAnchor="end"
          fill="#CBD5E1"
          fontSize="12"
          fontWeight="600"
          fontFamily="JetBrains Mono, monospace"
        >
          79%
        </text>
        <rect x="470" y="179" width="48" height="3.5" rx="1.75" fill="#FFFFFF" fillOpacity="0.1" />
        <rect x="470" y="179" width="37" height="3.5" rx="1.75" fill="#64748B" />

        {/* Bottom Workflow Progression Rail */}
        <rect
          x="8"
          y="224"
          width="524"
          height="36"
          rx="8"
          fill="#18243B"
          fillOpacity="0.65"
          stroke="#FFFFFF"
          strokeOpacity="0.08"
        />
        <text x="26" y="245.5" fill="#CBD5E1" fontSize="8.5" fontFamily="DM Sans, sans-serif">
          01 Parse Resumes
        </text>
        <path d="M126 242H144" stroke="#FFFFFF" strokeOpacity="0.2" strokeWidth="1.2" />
        <path d="M140 238.5L144 242L140 245.5" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="1.2" />

        <text x="160" y="245.5" fill="#B6C6FF" fontSize="8.5" fontWeight="600" fontFamily="DM Sans, sans-serif">
          02 Score &amp; Explain
        </text>
        <path d="M266 242H284" stroke="#5577F2" strokeOpacity="0.65" strokeWidth="1.2" />
        <path d="M280 238.5L284 242L280 245.5" stroke="#5577F2" strokeOpacity="0.85" strokeWidth="1.2" />

        <text x="300" y="245.5" fill="#CBD5E1" fontSize="8.5" fontFamily="DM Sans, sans-serif">
          03 Compare Profiles
        </text>
        <path d="M412 242H430" stroke="#FFFFFF" strokeOpacity="0.2" strokeWidth="1.2" />
        <path d="M426 238.5L430 242L426 245.5" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="1.2" />

        <text x="446" y="245.5" fill="#F8FAFC" fontSize="8.5" fontWeight="600" fontFamily="DM Sans, sans-serif">
          04 Shortlist
        </text>
      </svg>
    </div>
  );
}

export function AuthShell({
  route,
  onNavigate,
}: {
  route: 'login' | 'register' | 'forgot-password';
  onNavigate: (r: PageRoute) => void;
}) {
  const { login, register, applyGoogleSession } = useAuth();
  const { showToast } = useToast();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [accountRole, setAccountRole] = useState<'candidate' | 'recruiter'>('candidate');
  const [companyName, setCompanyName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [demoExpanded, setDemoExpanded] = useState(false);
  const [selectedDemo, setSelectedDemo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const [resetMessage, setResetMessage] = useState('');

  const handleGoogleSignIn = async () => {
    setError('');
    setResetMessage('');
    setGoogleLoading(true);
    try {
      const result = await launchGoogleOAuthPopup('signin');
      if (!result || !result.token) {
        return; // User closed popup without finishing
      }
      const signedInUser = applyGoogleSession(result.token, result.user);
      if (signedInUser.needsRoleSelection) {
        showToast('Google account verified. Choose your account type to continue.', 'success');
        return;
      }
      showToast(`Signed in with Google as ${signedInUser.fullName}.`, 'success');
      onNavigate(
        signedInUser.role === 'admin'
          ? 'admin-dashboard'
          : signedInUser.role === 'candidate'
            ? 'candidate-dashboard'
            : 'dashboard',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setGoogleLoading(false);
    }
  };

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(REMEMBER_EMAIL_KEY);
      if (saved) {
        setEmail(saved);
        setRememberMe(true);
      }
    } catch {
      // Ignore storage access errors in restricted environments
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setResetMessage('');
    setLoading(true);
    try {
      if (route === 'login') {
        const user = await login(email, password);
        try {
          if (rememberMe) {
            window.localStorage.setItem(REMEMBER_EMAIL_KEY, email.trim());
          } else {
            window.localStorage.removeItem(REMEMBER_EMAIL_KEY);
          }
        } catch {
          // Ignore storage access errors
        }
        showToast(`Signed in as ${user.fullName}.`, 'success');
        onNavigate(
          user.role === 'admin'
            ? 'admin-dashboard'
            : user.role === 'candidate'
              ? 'candidate-dashboard'
              : 'dashboard',
        );
      } else if (route === 'register') {
        const user = await register(fullName, email, password, accountRole, companyName);
        showToast(
          user.role === 'recruiter' ? 'Recruiter account created.' : 'Candidate account created.',
          'success',
        );
        onNavigate(user.role === 'recruiter' ? 'dashboard' : 'candidate-dashboard');
      } else {
        const res = await api.post('/auth/forgot-password', { email });
        setResetMessage(res.data.message);
      }
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  };

  const fillDemo = (account: DemoAccount) => {
    setEmail(account.email);
    setPassword(account.password);
    setSelectedDemo(account.id);
    setError('');
  };

  const switchRoute = (target: PageRoute) => {
    setError('');
    setResetMessage('');
    setShowPassword(false);
    onNavigate(target);
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-[55%_45%] bg-[#F7F8FC] text-[#172033]">
      {/* Left Brand & Product Panel (55% on desktop) */}
      <section className="relative hidden lg:flex flex-col justify-between bg-[#101828] text-white px-12 xl:px-16 py-10 overflow-hidden">
        {/* Subtle hairline architectural grid background */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.032) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.032) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />
        {/* Tasteful radial midnight gradients */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-28 right-0 w-[440px] h-[440px] rounded-full opacity-25"
          style={{
            background: 'radial-gradient(circle, #5577F2 0%, rgba(85,119,242,0) 70%)',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 -left-24 w-[360px] h-[360px] rounded-full opacity-20"
          style={{
            background: 'radial-gradient(circle, #18243B 0%, rgba(16,24,40,0) 70%)',
          }}
        />

        {/* Top Branding */}
        <div className="relative z-10 flex items-center">
          <BrandLogo variant="light" size="md" />
        </div>

        {/* Center Hero Copy & Custom AI Recruitment Illustration */}
        <div className="relative z-10 max-w-[540px] space-y-8 my-auto py-8">
          <div className="space-y-4">
            <h1
              className="text-[2.5rem] xl:text-[3rem] font-semibold tracking-[-0.03em] leading-[1.08] text-white"
              style={{ fontFamily: 'var(--font-display)', textWrap: 'balance' }}
            >
              Smarter Hiring.
              <br />
              Better Decisions.
            </h1>
            <p className="text-[15px] text-slate-300 leading-relaxed max-w-[46ch]">
              An intelligent recruitment workspace powered by AI-driven resume screening and job matching.
            </p>
          </div>

          <RecruitmentWorkflowIllustration />
        </div>

        {/* Bottom Three Capabilities */}
        <div className="relative z-10 grid grid-cols-3 gap-6 pt-6 border-t border-white/10">
          <div>
            <p className="text-[13px] font-semibold text-white">AI-powered resume screening</p>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              Structured PDF &amp; DOCX extraction
            </p>
          </div>
          <div>
            <p className="text-[13px] font-semibold text-white">Intelligent candidate matching</p>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              Hybrid semantic &amp; skill scoring
            </p>
          </div>
          <div>
            <p className="text-[13px] font-semibold text-white">Data-driven recruitment</p>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              Explainable ranking &amp; analytics
            </p>
          </div>
        </div>
      </section>

      {/* Right Authentication Form Panel (45% on desktop) */}
      <section className="relative flex flex-col bg-[#FFFFFF] lg:border-l lg:border-[#E4E7EC]">
        {/* Mobile / Tablet compact brand header */}
        <div className="lg:hidden px-6 py-4 bg-[#101828] flex items-center justify-between theme-locked-dark">
          <BrandLogo variant="light" size="sm" />
          <ThemeToggle className="[&_button]:text-slate-300 [&_button:hover]:text-white [&_button:hover]:bg-white/10 [&_button:hover]:border-white/15" />
        </div>

        {/* Desktop top-right theme toggle */}
        <div className="hidden lg:flex justify-end px-6 pt-5">
          <ThemeToggle />
        </div>

        <div className="flex-1 flex flex-col justify-center items-center px-6 py-8 sm:px-10 md:px-12">
          <div className="w-full max-w-[420px]">
            {/* Heading */}
            <div>
              <h2
                className="text-[28px] font-semibold tracking-[-0.025em] leading-[1.2] text-[#172033]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {route === 'login'
                  ? 'Welcome back'
                  : route === 'register'
                    ? 'Create account'
                    : 'Reset password'}
              </h2>
              <p className="mt-2 text-[14.5px] text-[#667085] leading-relaxed">
                {route === 'login'
                  ? 'Sign in to access jobs, candidate rankings, and hiring analytics.'
                  : route === 'register'
                    ? accountRole === 'recruiter'
                      ? 'Set up a recruiter workspace to post jobs, screen resumes, and hire.'
                      : 'Set up your candidate profile to upload a resume and apply to open roles.'
                    : 'Enter your work or personal email to request reset instructions.'}
              </p>
            </div>

            {/* Inline Feedback Messages */}
            {error && (
              <div
                role="alert"
                className="mt-5 px-3.5 py-2.5 text-[13.5px] text-red-700 bg-red-50/90 border border-red-200 rounded-lg flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span className="leading-snug">{error}</span>
              </div>
            )}

            {resetMessage && (
              <div
                role="status"
                className="mt-5 px-3.5 py-2.5 text-[13.5px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg flex items-start gap-2.5"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span className="leading-snug">{resetMessage}</span>
              </div>
            )}

            {/* Official Google OAuth 2.0 Button on Login & Registration */}
            {route !== 'forgot-password' && (
              <div className="mt-6 space-y-5">
                <GoogleSignInButton
                  onClick={handleGoogleSignIn}
                  loading={googleLoading}
                  disabled={loading}
                  label={route === 'register' ? 'Sign up with Google' : 'Continue with Google'}
                />
                <div className="flex items-center gap-3">
                  <span className="h-px flex-1 bg-[#E4E7EC] dark:bg-[#26324A]" />
                  <span className="text-[11.5px] font-medium uppercase tracking-wider text-[#667085]">
                    or with email
                  </span>
                  <span className="h-px flex-1 bg-[#E4E7EC] dark:bg-[#26324A]" />
                </div>
              </div>
            )}

            {/* Auth Form */}
            <form onSubmit={handleSubmit} className={`${route === 'forgot-password' ? 'mt-7' : 'mt-5'} space-y-4`}>
              {route === 'register' && (
                <>
                  <div>
                    <span className="block text-[13px] font-medium text-[#172033] mb-1.5">
                      Account type
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setAccountRole('candidate')}
                        aria-pressed={accountRole === 'candidate'}
                        className={`flex items-center justify-center gap-2 px-3 py-2 text-[13px] font-medium rounded-lg border transition-colors cursor-pointer ${
                          accountRole === 'candidate'
                            ? 'bg-[#101828] text-white border-[#101828]'
                            : 'bg-[#FFFFFF] text-[#475467] border-[#E4E7EC] hover:bg-[#F7F8FC]'
                        }`}
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Candidate</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAccountRole('recruiter')}
                        aria-pressed={accountRole === 'recruiter'}
                        className={`flex items-center justify-center gap-2 px-3 py-2 text-[13px] font-medium rounded-lg border transition-colors cursor-pointer ${
                          accountRole === 'recruiter'
                            ? 'bg-[#101828] text-white border-[#101828]'
                            : 'bg-[#FFFFFF] text-[#475467] border-[#E4E7EC] hover:bg-[#F7F8FC]'
                        }`}
                      >
                        <Briefcase className="w-3.5 h-3.5" />
                        <span>Recruiter</span>
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="fullName"
                      className="block text-[13px] font-medium text-[#172033] mb-1.5"
                    >
                      Full name
                    </label>
                    <div className="relative group">
                      <User className="w-4 h-4 text-[#667085] group-focus-within:text-[#5577F2] transition-colors absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="fullName"
                        type="text"
                        required
                        autoComplete="name"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Alex Rivera"
                        className="w-full pl-10 pr-3.5 py-2.5 text-[14px] text-[#172033] placeholder:text-[#98A2B3] bg-[#FFFFFF] border border-[#E4E7EC] rounded-lg transition-all duration-150 focus:outline-none focus:border-[#5577F2] focus:ring-3 focus:ring-[#5577F2]/15"
                      />
                    </div>
                  </div>

                  {accountRole === 'recruiter' && (
                    <div>
                      <label
                        htmlFor="companyName"
                        className="block text-[13px] font-medium text-[#172033] mb-1.5"
                      >
                        Company / organization
                      </label>
                      <div className="relative group">
                        <Building2 className="w-4 h-4 text-[#667085] group-focus-within:text-[#5577F2] transition-colors absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="companyName"
                          type="text"
                          autoComplete="organization"
                          value={companyName}
                          onChange={(e) => setCompanyName(e.target.value)}
                          placeholder="Acme Talent Group"
                          className="w-full pl-10 pr-3.5 py-2.5 text-[14px] text-[#172033] placeholder:text-[#98A2B3] bg-[#FFFFFF] border border-[#E4E7EC] rounded-lg transition-all duration-150 focus:outline-none focus:border-[#5577F2] focus:ring-3 focus:ring-[#5577F2]/15"
                        />
                      </div>
                    </div>
                  )}
                </>
              )}

              <div>
                <label
                  htmlFor="email"
                  className="block text-[13px] font-medium text-[#172033] mb-1.5"
                >
                  Work email
                </label>
                <div className="relative group">
                  <Mail className="w-4 h-4 text-[#667085] group-focus-within:text-[#5577F2] transition-colors absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (selectedDemo) setSelectedDemo(null);
                    }}
                    placeholder="name@company.com"
                    className="w-full pl-10 pr-3.5 py-2.5 text-[14px] text-[#172033] placeholder:text-[#98A2B3] bg-[#FFFFFF] border border-[#E4E7EC] rounded-lg transition-all duration-150 focus:outline-none focus:border-[#5577F2] focus:ring-3 focus:ring-[#5577F2]/15"
                  />
                </div>
              </div>

              {route !== 'forgot-password' && (
                <div>
                  <label
                    htmlFor="password"
                    className="block text-[13px] font-medium text-[#172033] mb-1.5"
                  >
                    Password
                  </label>
                  <div className="relative group">
                    <Lock className="w-4 h-4 text-[#667085] group-focus-within:text-[#5577F2] transition-colors absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={route === 'register' ? 8 : 1}
                      autoComplete={route === 'login' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (selectedDemo) setSelectedDemo(null);
                      }}
                      placeholder={route === 'register' ? 'Minimum 8 characters' : 'Enter your password'}
                      className="w-full pl-10 pr-11 py-2.5 text-[14px] text-[#172033] placeholder:text-[#98A2B3] bg-[#FFFFFF] border border-[#E4E7EC] rounded-lg transition-all duration-150 focus:outline-none focus:border-[#5577F2] focus:ring-3 focus:ring-[#5577F2]/15"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#667085] hover:text-[#172033] rounded-md transition-colors cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {route === 'login' && (
                <div className="flex items-center justify-between pt-0.5">
                  <label className="inline-flex items-center gap-2 text-[13px] text-[#667085] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-[#D0D5DD] accent-[#101828] cursor-pointer"
                    />
                    Remember me
                  </label>
                  <button
                    type="button"
                    onClick={() => switchRoute('forgot-password')}
                    className="text-[13px] font-medium text-[#5577F2] hover:text-[#3D5FE0] transition-colors cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="group w-full mt-2 flex items-center justify-center gap-2 px-4 py-2.5 text-[14px] font-medium text-white bg-[#101828] rounded-lg hover:bg-[#18243B] active:scale-[0.99] disabled:opacity-65 disabled:cursor-not-allowed transition-all duration-150 cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>
                      {route === 'login'
                        ? 'Signing in...'
                        : route === 'register'
                          ? 'Creating account...'
                          : 'Sending request...'}
                    </span>
                  </>
                ) : (
                  <>
                    <span>
                      {route === 'login'
                        ? 'Sign in'
                        : route === 'register'
                          ? 'Create account'
                          : 'Request reset link'}
                    </span>
                    <ArrowRight className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-0.5" />
                  </>
                )}
              </button>
            </form>

            {/* Compact Expandable Demo Accounts Accordion */}
            {route === 'login' && (
              <div className="mt-6 border border-[#E4E7EC] rounded-lg bg-[#F7F8FC]/65 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setDemoExpanded((v) => !v)}
                  aria-expanded={demoExpanded}
                  className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-[#F7F8FC] transition-colors cursor-pointer"
                >
                  <span className="text-[13px] font-medium text-[#172033]">
                    Explore demo accounts
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-[#667085] transition-transform duration-200 ${
                      demoExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {demoExpanded && (
                  <div className="border-t border-[#E4E7EC] bg-[#FFFFFF] divide-y divide-[#E4E7EC]">
                    {DEMO_ACCOUNTS.map((account) => {
                      const Icon = account.icon;
                      const isSelected = selectedDemo === account.id;
                      return (
                        <button
                          key={account.id}
                          type="button"
                          onClick={() => fillDemo(account)}
                          className={`w-full px-4 py-3 flex items-start gap-3 text-left transition-colors cursor-pointer ${
                            isSelected ? 'bg-[#5577F2]/[0.06]' : 'hover:bg-[#F7F8FC]'
                          }`}
                        >
                          <Icon
                            className={`w-4 h-4 shrink-0 mt-0.5 ${
                              isSelected ? 'text-[#5577F2]' : 'text-[#667085]'
                            }`}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[13px] font-medium text-[#172033]">
                                {account.role}
                              </span>
                              <span
                                className={`text-[11px] font-medium ${
                                  isSelected ? 'text-[#5577F2]' : 'text-[#667085]'
                                }`}
                              >
                                {isSelected ? 'Filled' : 'Use'}
                              </span>
                            </div>
                            <p className="text-[11.5px] text-[#667085] mt-0.5 leading-snug">
                              {account.description}
                            </p>
                            <p className="text-[11px] text-[#475467] font-mono mt-1 truncate">
                              {account.email} · {account.password}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Footer Route Toggle */}
            <div className="mt-7 text-center text-[13.5px] text-[#667085]">
              {route === 'login' ? (
                <>
                  New to Meridian Hire?{' '}
                  <button
                    type="button"
                    onClick={() => switchRoute('register')}
                    className="font-medium text-[#172033] hover:text-[#5577F2] underline underline-offset-4 decoration-[#E4E7EC] hover:decoration-[#5577F2] transition-colors cursor-pointer"
                  >
                    Create an account
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => switchRoute('login')}
                  className="font-medium text-[#172033] hover:text-[#5577F2] underline underline-offset-4 decoration-[#E4E7EC] hover:decoration-[#5577F2] transition-colors cursor-pointer"
                >
                  Back to sign in
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Minimal copyright bar */}
        <footer className="px-6 py-4 text-center text-[12px] text-[#667085]">
          © {new Date().getFullYear()} Meridian Hire. Human-led, explainable recruitment.
        </footer>
      </section>
    </div>
  );
}

/**
 * Displayed immediately after a user's first verified Google sign-in.
 * Strictly permits Candidate or Recruiter selection (Admin accounts can never
 * be self-provisioned through public Google registration).
 */
export function GoogleRoleSelectionScreen({
  onNavigate,
}: {
  onNavigate: (r: PageRoute) => void;
}) {
  const { user, completeGoogleRole, logout } = useAuth();
  const { showToast } = useToast();
  const { resolvedTheme } = useTheme();
  const [selectedRole, setSelectedRole] = useState<'candidate' | 'recruiter'>('candidate');
  const [companyName, setCompanyName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const updated = await completeGoogleRole(selectedRole, companyName);
      showToast(
        updated.role === 'recruiter'
          ? 'Recruiter workspace ready.'
          : 'Candidate workspace ready.',
        'success',
      );
      onNavigate(updated.role === 'recruiter' ? 'dashboard' : 'candidate-dashboard');
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F8FC] text-[#172033] dark:bg-[#0B1220] dark:text-[#F8FAFC]">
      <header className="px-6 py-4 border-b border-[#E4E7EC] dark:border-[#1E293B] bg-white dark:bg-[#0F172A] flex items-center justify-between">
        <BrandLogo variant={resolvedTheme === 'dark' ? 'light' : 'dark'} size="sm" />
        <div className="flex items-center gap-3">
          <ThemeToggle />
          <button
            type="button"
            onClick={() => logout()}
            className="text-[13px] font-medium text-[#475467] hover:text-[#172033] dark:text-slate-300 dark:hover:text-white cursor-pointer"
          >
            Sign out
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <form
          onSubmit={handleConfirm}
          className="w-full max-w-[480px] bg-white dark:bg-[#111A2E] border border-[#E4E7EC] dark:border-[#24324B] rounded-xl p-7 sm:p-8 space-y-6 shadow-sm"
        >
          <div className="flex items-center gap-3">
            {user?.googlePicture ? (
              <img
                src={user.googlePicture}
                alt={user.fullName}
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-full object-cover border border-[#E4E7EC] dark:border-[#24324B]"
              />
            ) : (
              <div className="w-11 h-11 rounded-full bg-[#5577F2]/15 text-[#5577F2] flex items-center justify-center font-semibold text-sm">
                {(user?.fullName || 'U').slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                Verified Google account
              </p>
              <p className="text-[13px] text-[#667085] dark:text-slate-400 truncate">
                {user?.email}
              </p>
            </div>
          </div>

          <div>
            <h1
              className="text-[24px] font-semibold tracking-[-0.025em] text-[#172033] dark:text-white"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Choose your account type
            </h1>
            <p className="mt-1.5 text-[14px] text-[#667085] dark:text-slate-400 leading-relaxed">
              Select how you plan to use Meridian Hire. Administrator access is provisioned separately by an existing admin.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="px-3.5 py-2.5 text-[13px] text-red-700 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setSelectedRole('candidate')}
              aria-pressed={selectedRole === 'candidate'}
              className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                selectedRole === 'candidate'
                  ? 'border-[#5577F2] bg-[#5577F2]/[0.06] ring-2 ring-[#5577F2]/20'
                  : 'border-[#E4E7EC] dark:border-[#24324B] hover:border-[#98A2B3]'
              }`}
            >
              <UserCheck
                className={`w-5 h-5 mb-2.5 ${
                  selectedRole === 'candidate' ? 'text-[#5577F2]' : 'text-[#667085]'
                }`}
              />
              <p className="text-[14px] font-semibold text-[#172033] dark:text-white">Candidate</p>
              <p className="text-[12px] text-[#667085] dark:text-slate-400 mt-1 leading-snug">
                Upload your resume, discover open roles, and track applications.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setSelectedRole('recruiter')}
              aria-pressed={selectedRole === 'recruiter'}
              className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                selectedRole === 'recruiter'
                  ? 'border-[#5577F2] bg-[#5577F2]/[0.06] ring-2 ring-[#5577F2]/20'
                  : 'border-[#E4E7EC] dark:border-[#24324B] hover:border-[#98A2B3]'
              }`}
            >
              <Briefcase
                className={`w-5 h-5 mb-2.5 ${
                  selectedRole === 'recruiter' ? 'text-[#5577F2]' : 'text-[#667085]'
                }`}
              />
              <p className="text-[14px] font-semibold text-[#172033] dark:text-white">Recruiter</p>
              <p className="text-[12px] text-[#667085] dark:text-slate-400 mt-1 leading-snug">
                Post jobs, screen resumes, rank candidates, and run interviews.
              </p>
            </button>
          </div>

          {selectedRole === 'recruiter' && (
            <div>
              <label
                htmlFor="googleCompanyName"
                className="block text-[13px] font-medium text-[#172033] dark:text-slate-200 mb-1.5"
              >
                Company / organization (optional)
              </label>
              <div className="relative">
                <Building2 className="w-4 h-4 text-[#667085] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="googleCompanyName"
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Acme Talent Group"
                  className="w-full pl-10 pr-3.5 py-2.5 text-[14px] text-[#172033] dark:text-white placeholder:text-[#98A2B3] bg-white dark:bg-[#0B1220] border border-[#E4E7EC] dark:border-[#24324B] rounded-lg focus:outline-none focus:border-[#5577F2] focus:ring-3 focus:ring-[#5577F2]/15"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-[14px] font-medium text-white bg-[#101828] dark:bg-[#5577F2] rounded-lg hover:bg-[#18243B] dark:hover:bg-[#4364E0] disabled:opacity-65 cursor-pointer transition-colors"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Setting up workspace...</span>
              </>
            ) : (
              <>
                <span>Continue as {selectedRole === 'recruiter' ? 'Recruiter' : 'Candidate'}</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>
      </main>
    </div>
  );
}
