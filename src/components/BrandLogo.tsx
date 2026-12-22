import React, { useId } from 'react';

export type BrandLogoVariant = 'badge' | 'light' | 'dark' | 'monochrome-light' | 'monochrome-dark';
export type BrandLogoSize = 'sm' | 'md' | 'lg' | 'xl';

const SIZE_MAP: Record<BrandLogoSize, { mark: number; text: string; gap: string }> = {
  sm: { mark: 28, text: 'text-[16.5px]', gap: 'gap-2.5' },
  md: { mark: 32, text: 'text-[18px]', gap: 'gap-2.5' },
  lg: { mark: 44, text: 'text-[24px]', gap: 'gap-3.5' },
  xl: { mark: 64, text: 'text-[32px]', gap: 'gap-4' },
};

export function BrandMarkIcon({
  size = 32,
  variant = 'badge',
  className = '',
}: {
  size?: number;
  variant?: BrandLogoVariant;
  className?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gradId = `mh-grad-${uid}`;

  const isBadge = variant === 'badge';
  const isMonoLight = variant === 'monochrome-light';
  const isMonoDark = variant === 'monochrome-dark';
  const isOnDark = variant === 'light' || isBadge || isMonoLight;

  const baseStroke = isMonoDark ? '#0B1220' : isMonoLight ? '#FFFFFF' : isOnDark ? '#F8FAFC' : '#0B1220';
  const accentStroke = isMonoDark
    ? '#0B1220'
    : isMonoLight
      ? '#FFFFFF'
      : `url(#${gradId})`;
  const peakNodeFill = isMonoDark ? '#0B1220' : isMonoLight ? '#FFFFFF' : '#14B8A6';
  const centerNodeFill = isBadge ? '#0B1220' : isOnDark ? '#101828' : '#FFFFFF';
  const centerNodeStroke = isMonoDark ? '#0B1220' : isMonoLight ? '#FFFFFF' : '#3B82F6';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {!isMonoDark && !isMonoLight && (
        <defs>
          <linearGradient id={gradId} x1="16" y1="24" x2="31" y2="10" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isOnDark ? '#5577F2' : '#2563EB'} />
            <stop offset="100%" stopColor={isOnDark ? '#14B8A6' : '#0D9488'} />
          </linearGradient>
        </defs>
      )}

      {isBadge && (
        <>
          <rect width="40" height="40" rx="10" fill="#0B1220" />
          <rect
            x="0.65"
            y="0.65"
            width="38.7"
            height="38.7"
            rx="9.35"
            stroke="#FFFFFF"
            strokeOpacity="0.12"
            strokeWidth="1.3"
          />
        </>
      )}

      {/* Subtle geometric AI node connector arc in background */}
      {!isMonoDark && !isMonoLight && (
        <path
          d="M9.5 12L30.5 11.2"
          stroke={isOnDark ? '#FFFFFF' : '#0B1220'}
          strokeOpacity="0.1"
          strokeWidth="1"
          strokeDasharray="2 2.5"
        />
      )}

      {/* Primary M architecture: left stem and downward convergence */}
      <path
        d="M9.5 29.5V12L20 22.8"
        stroke={baseStroke}
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Right vertical anchor stem */}
      <path
        d="M30.5 29.5V17.2"
        stroke={baseStroke}
        strokeWidth="3.6"
        strokeLinecap="round"
      />

      {/* Integrated precision checkmark ascending through the M valley */}
      <path
        d="M16.4 19.1L20 22.8L30.5 11.2"
        stroke={accentStroke}
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Connected AI matching nodes */}
      <circle cx="9.5" cy="12" r="2.2" fill={baseStroke} />
      <circle
        cx="20"
        cy="22.8"
        r="2.4"
        fill={centerNodeFill}
        stroke={centerNodeStroke}
        strokeWidth="1.65"
      />
      <circle cx="30.5" cy="11.2" r="2.6" fill={peakNodeFill} />
    </svg>
  );
}

export function BrandLogo({
  variant = 'badge',
  size = 'sm',
  showWordmark = true,
  className = '',
}: {
  variant?: BrandLogoVariant;
  size?: BrandLogoSize;
  showWordmark?: boolean;
  className?: string;
}) {
  const cfg = SIZE_MAP[size];
  const isLightText = variant === 'light' || variant === 'monochrome-light';

  return (
    <span className={`inline-flex items-center ${cfg.gap} select-none whitespace-nowrap shrink-0 ${className}`}>
      <BrandMarkIcon size={cfg.mark} variant={variant} />
      {showWordmark && (
        <span
          className={`${cfg.text} tracking-[-0.03em] leading-none`}
          style={{ fontFamily: 'var(--font-display)' }}
        >
          <span className={`font-bold ${isLightText ? 'text-white' : 'text-[#0B1220]'}`}>
            Meridian
          </span>{' '}
          <span
            className={`font-medium ${
              variant === 'monochrome-light'
                ? 'text-white/75'
                : variant === 'monochrome-dark'
                  ? 'text-[#0B1220]/70'
                  : isLightText
                    ? 'text-[#7DA0FA]'
                    : 'text-[#2563EB]'
            }`}
          >
            Hire
          </span>
        </span>
      )}
    </span>
  );
}

/**
 * Generates clean standalone SVG strings for downloadable brand kit assets.
 */
export function buildBrandSvg(kind: 'icon' | 'lockup-light' | 'lockup-dark'): string {
  if (kind === 'icon') {
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 40 40" fill="none">
  <defs>
    <linearGradient id="mh-accent" x1="16" y1="24" x2="31" y2="10" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#5577F2"/>
      <stop offset="100%" stop-color="#14B8A6"/>
    </linearGradient>
  </defs>
  <rect width="40" height="40" rx="10" fill="#0B1220"/>
  <rect x="0.65" y="0.65" width="38.7" height="38.7" rx="9.35" stroke="#FFFFFF" stroke-opacity="0.12" stroke-width="1.3"/>
  <path d="M9.5 12L30.5 11.2" stroke="#FFFFFF" stroke-opacity="0.1" stroke-width="1" stroke-dasharray="2 2.5"/>
  <path d="M9.5 29.5V12L20 22.8" stroke="#F8FAFC" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M30.5 29.5V17.2" stroke="#F8FAFC" stroke-width="3.6" stroke-linecap="round"/>
  <path d="M16.4 19.1L20 22.8L30.5 11.2" stroke="url(#mh-accent)" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="9.5" cy="12" r="2.2" fill="#F8FAFC"/>
  <circle cx="20" cy="22.8" r="2.4" fill="#0B1220" stroke="#3B82F6" stroke-width="1.65"/>
  <circle cx="30.5" cy="11.2" r="2.6" fill="#14B8A6"/>
</svg>`;
  }

  const isDarkBg = kind === 'lockup-light';
  const bg = isDarkBg ? '#0B1220' : '#FFFFFF';
  const stroke = isDarkBg ? '#F8FAFC' : '#0B1220';
  const centerFill = isDarkBg ? '#0B1220' : '#FFFFFF';
  const textMain = isDarkBg ? '#FFFFFF' : '#0B1220';
  const textAccent = isDarkBg ? '#7DA0FA' : '#2563EB';
  const startStop = isDarkBg ? '#5577F2' : '#2563EB';
  const endStop = isDarkBg ? '#14B8A6' : '#0D9488';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="640" height="160" viewBox="0 0 320 80" fill="none">
  <defs>
    <linearGradient id="mh-accent" x1="16" y1="24" x2="31" y2="10" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${startStop}"/>
      <stop offset="100%" stop-color="${endStop}"/>
    </linearGradient>
  </defs>
  <rect width="320" height="80" rx="14" fill="${bg}"/>
  <g transform="translate(24, 16) scale(1.2)">
    <path d="M9.5 12L30.5 11.2" stroke="${stroke}" stroke-opacity="0.1" stroke-width="1" stroke-dasharray="2 2.5"/>
    <path d="M9.5 29.5V12L20 22.8" stroke="${stroke}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M30.5 29.5V17.2" stroke="${stroke}" stroke-width="3.6" stroke-linecap="round"/>
    <path d="M16.4 19.1L20 22.8L30.5 11.2" stroke="url(#mh-accent)" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="9.5" cy="12" r="2.2" fill="${stroke}"/>
    <circle cx="20" cy="22.8" r="2.4" fill="${centerFill}" stroke="#3B82F6" stroke-width="1.65"/>
    <circle cx="30.5" cy="11.2" r="2.6" fill="#14B8A6"/>
  </g>
  <text x="86" y="49" font-family="Plus Jakarta Sans, Inter, system-ui, sans-serif" font-size="28" letter-spacing="-0.8">
    <tspan font-weight="700" fill="${textMain}">Meridian</tspan>
    <tspan dx="6" font-weight="500" fill="${textAccent}">Hire</tspan>
  </text>
</svg>`;
}
