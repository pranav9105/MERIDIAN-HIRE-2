import React, { useEffect, useState, useRef } from 'react';
import { useTheme } from '../context/ThemeContext.tsx';
import type { UserRole } from '../types.ts';

const ROLE_SUBTITLE: Record<UserRole, string> = {
  admin: 'Admin Console',
  recruiter: 'Recruiter Workspace',
  candidate: 'Candidate Portal',
};

export function LoginIntroOverlay({
  role,
  onComplete,
}: {
  role: UserRole;
  onComplete: () => void;
}) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const [exiting, setExiting] = useState(false);
  const completedRef = useRef(false);
  const skipTimerRef = useRef<number | null>(null);

  const finishImmediately = () => {
    if (completedRef.current) return;
    completedRef.current = true;
    setExiting(true);
    skipTimerRef.current = window.setTimeout(onComplete, 220);
  };

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const exitDelay = prefersReducedMotion ? 280 : 1920;
    const doneDelay = prefersReducedMotion ? 500 : 2380;

    const exitTimer = window.setTimeout(() => {
      setExiting(true);
    }, exitDelay);

    const doneTimer = window.setTimeout(() => {
      if (!completedRef.current) {
        completedRef.current = true;
        onComplete();
      }
    }, doneDelay);

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finishImmediately();
    };
    window.addEventListener('keydown', handleKey);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
      if (skipTimerRef.current !== null) {
        window.clearTimeout(skipTimerRef.current);
      }
      window.removeEventListener('keydown', handleKey);
    };
  }, [onComplete]);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Signing into Meridian Hire"
      onClick={finishImmediately}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center select-none overflow-hidden ${
        isDark ? 'bg-[#0B1220] theme-locked-dark' : 'bg-[#F4F7FC] theme-locked-light'
      } ${exiting ? 'mh-intro-exit pointer-events-none' : 'cursor-pointer'}`}
    >
      {/* Subtle architectural grid texture */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 ${isDark ? 'opacity-[0.04]' : 'opacity-[0.06]'}`}
        style={{
          backgroundImage: isDark
            ? 'linear-gradient(to right, #94A3B8 1px, transparent 1px), linear-gradient(to bottom, #94A3B8 1px, transparent 1px)'
            : 'linear-gradient(to right, #64748B 1px, transparent 1px), linear-gradient(to bottom, #64748B 1px, transparent 1px)',
          backgroundSize: '56px 56px',
        }}
      />

      {/* Restrained ambient glow */}
      <div
        aria-hidden="true"
        className="mh-intro-aura pointer-events-none absolute w-[540px] h-[540px] rounded-full blur-3xl"
        style={{
          background: isDark
            ? 'radial-gradient(circle, rgba(85,119,242,0.24) 0%, rgba(20,184,166,0.12) 38%, rgba(11,18,32,0) 70%)'
            : 'radial-gradient(circle, rgba(37,99,235,0.14) 0%, rgba(20,184,166,0.09) 38%, rgba(244,247,252,0) 70%)',
        }}
      />

      {/* Center Lockup */}
      <div className="relative z-10 flex flex-col items-center text-center px-6">
        {/* Actual Meridian Hire SVG Logo Mark with stroke-drawing animation */}
        <div
          className={`mh-intro-badge relative flex items-center justify-center w-20 h-20 sm:w-24 sm:h-24 rounded-[22px] border ${
            isDark
              ? 'bg-[#0F172A] border-white/12 shadow-[0_20px_60px_-15px_rgba(85,119,242,0.45)]'
              : 'bg-white border-slate-200 shadow-[0_20px_50px_-15px_rgba(15,23,42,0.16)]'
          }`}
        >
          <svg
            viewBox="0 0 40 40"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="w-12 h-12 sm:w-14 sm:h-14 overflow-visible"
            aria-hidden="true"
          >
            <defs>
              <linearGradient
                id="mh-intro-accent"
                x1="16"
                y1="24"
                x2="31"
                y2="10"
                gradientUnits="userSpaceOnUse"
              >
                <stop offset="0%" stopColor={isDark ? '#5577F2' : '#2563EB'} />
                <stop offset="100%" stopColor={isDark ? '#14B8A6' : '#0D9488'} />
              </linearGradient>
            </defs>

            {/* Subtle dashed node connector */}
            <path
              d="M9.5 12L30.5 11.2"
              stroke={isDark ? '#FFFFFF' : '#0B1220'}
              strokeOpacity="0.14"
              strokeWidth="1"
              strokeDasharray="2 2.5"
            />

            {/* Left M pillar & downward convergence */}
            <path
              d="M9.5 29.5V12L20 22.8"
              stroke={isDark ? '#F8FAFC' : '#0B1220'}
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="mh-intro-stroke-base"
            />

            {/* Right M anchor stem */}
            <path
              d="M30.5 29.5V17.2"
              stroke={isDark ? '#F8FAFC' : '#0B1220'}
              strokeWidth="3.5"
              strokeLinecap="round"
              className="mh-intro-stroke-right"
            />

            {/* Integrated precision checkmark ascending through M valley */}
            <path
              d="M16.4 19.1L20 22.8L30.5 11.2"
              stroke="url(#mh-intro-accent)"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="mh-intro-stroke-check"
            />

            {/* Connected AI matching nodes */}
            <circle
              cx="9.5"
              cy="12"
              r="2.2"
              fill={isDark ? '#F8FAFC' : '#0B1220'}
              className="mh-intro-node-1"
            />
            <circle
              cx="20"
              cy="22.8"
              r="2.4"
              fill={isDark ? '#0B1220' : '#FFFFFF'}
              stroke="#3B82F6"
              strokeWidth="1.65"
              className="mh-intro-node-2"
            />
            <circle
              cx="30.5"
              cy="11.2"
              r="2.6"
              fill={isDark ? '#14B8A6' : '#0D9488'}
              className="mh-intro-node-3"
            />
          </svg>
        </div>

        {/* Wordmark Reveal */}
        <div
          className={`mh-intro-wordmark mt-7 text-xl sm:text-2xl font-semibold tracking-[0.14em] ${
            isDark ? 'text-white' : 'text-[#0B1220]'
          }`}
          style={{ fontFamily: 'var(--font-display)' }}
        >
          <span>MERIDIAN</span>{' '}
          <span className={`font-medium ${isDark ? 'text-[#7DA0FA]' : 'text-[#2563EB]'}`}>
            HIRE
          </span>
        </div>

        {/* Tagline */}
        <p
          className={`mh-intro-tagline mt-2.5 text-sm sm:text-[15px] font-normal tracking-wide ${
            isDark ? 'text-slate-300/90' : 'text-slate-600'
          }`}
        >
          Intelligent Hiring. Better Decisions.
        </p>

        {/* Minimal hairline progress bar */}
        <div
          className={`mh-intro-tagline mt-6 w-40 h-[2px] rounded-full overflow-hidden ${
            isDark ? 'bg-white/10' : 'bg-slate-200'
          }`}
        >
          <div
            className="mh-intro-progress h-full w-full rounded-full"
            style={{
              background: isDark
                ? 'linear-gradient(90deg, #5577F2 0%, #14B8A6 100%)'
                : 'linear-gradient(90deg, #2563EB 0%, #0D9488 100%)',
            }}
          />
        </div>

        {/* Subtle workspace label */}
        <p
          className={`mh-intro-tagline mt-3.5 text-[11px] font-mono uppercase tracking-[0.16em] ${
            isDark ? 'text-slate-400' : 'text-slate-500'
          }`}
        >
          {ROLE_SUBTITLE[role]}
        </p>
      </div>
    </div>
  );
}
