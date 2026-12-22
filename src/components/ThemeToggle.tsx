import React, { useState, useRef, useEffect } from 'react';
import { Sun, Moon, Monitor, Check } from 'lucide-react';
import { useTheme, type ThemePreference } from '../context/ThemeContext.tsx';

const OPTIONS: Array<{
  value: ThemePreference;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { value: 'light', label: 'Light', description: 'Soft off-white & crisp navy', icon: Sun },
  { value: 'dark', label: 'Dark', description: 'Deep navy & electric accents', icon: Moon },
  { value: 'system', label: 'System', description: 'Match device appearance', icon: Monitor },
];

export function ThemeToggle({ className = '' }: { className?: string }) {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [open]);

  return (
    <div className={`relative ${className}`} ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Change theme (current: ${theme})`}
        title={`Theme: ${theme === 'system' ? `System (${resolvedTheme})` : theme}`}
        className="relative inline-flex items-center justify-center w-8 h-8 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent hover:border-slate-200 transition-colors cursor-pointer"
      >
        <span className="relative w-4 h-4 flex items-center justify-center">
          <Sun
            className={`w-4 h-4 transition-all duration-200 ${
              resolvedTheme === 'dark'
                ? 'scale-0 rotate-90 opacity-0 absolute'
                : 'scale-100 rotate-0 opacity-100'
            }`}
          />
          <Moon
            className={`w-4 h-4 transition-all duration-200 ${
              resolvedTheme === 'dark'
                ? 'scale-100 rotate-0 opacity-100'
                : 'scale-0 -rotate-90 opacity-0 absolute'
            }`}
          />
        </span>
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Theme options"
          className="absolute right-0 mt-2 w-56 bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden z-50 py-1"
        >
          <p className="px-3 py-1.5 text-[10.5px] font-mono uppercase tracking-[0.08em] text-slate-400">
            Appearance
          </p>
          {OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = theme === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => {
                  setTheme(opt.value);
                  setOpen(false);
                }}
                className={`w-full px-3 py-2 flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                  active ? 'bg-slate-100 text-slate-900' : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-[#5577F2]' : 'text-slate-500'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium leading-tight">{opt.label}</p>
                  <p className="text-[11px] text-slate-500 leading-tight mt-0.5 truncate">
                    {opt.description}
                  </p>
                </div>
                {active && <Check className="w-3.5 h-3.5 text-[#5577F2] shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
