"use client";

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession, signIn } from 'next-auth/react';
import { Sparkles, ArrowRight, Lock } from 'lucide-react';
import { track } from '@/lib/analytics/client';

/**
 * Contextual, non-intrusive free signup prompt for guest visitors.
 * Automatically hides when the user is already signed in.
 */
export default function FreeSignupPromptCard({
  triggerSource = 'seo_cta',
  title = 'Save your progress & practice more PYQs (Free)',
  subtitle = 'Get free topic-wise practice, bookmarks, and accuracy tracking with 1-click Google Sign-In.',
  ctaHref = null,
  ctaLabel = 'Practice Topic',
  compact = false,
}) {
  const { data: session, status } = useSession();
  const pathname = usePathname() || '/';
  const [loading, setLoading] = useState(false);

  if (status === 'loading' || session?.user) {
    return null;
  }

  const targetCallback = ctaHref || pathname;

  const handleGoogleSignIn = () => {
    setLoading(true);
    track('auth_gate_open', {
      triggerSource,
      callbackPath: targetCallback,
    });
    track('auth_method_select', { method: 'google' });
    signIn('google', { callbackUrl: targetCallback });
  };

  const handleOtpClick = () => {
    track('auth_gate_open', {
      triggerSource,
      callbackPath: targetCallback,
    });
  };

  return (
    <aside
      aria-label="Free account signup"
      style={{
        background: 'linear-gradient(135deg, rgba(37, 99, 235, 0.08), rgba(14, 165, 233, 0.06))',
        border: '1px solid rgba(59, 130, 246, 0.28)',
        borderRadius: compact ? '12px' : '16px',
        padding: compact ? '14px 16px' : '18px 22px',
        display: 'flex',
        flexDirection: compact ? 'column' : 'row',
        alignItems: compact ? 'stretch' : 'center',
        justifyContent: 'space-between',
        gap: compact ? '12px' : '16px',
        flexWrap: 'wrap',
      }}
    >
      <div style={{ flex: '1 1 260px', minWidth: 0 }}>
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '11px',
            fontWeight: 800,
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
            color: '#2563eb',
            marginBottom: '6px',
          }}
        >
          <Sparkles size={13} />
          Free Aspirant Account
        </div>
        <div
          style={{
            fontSize: compact ? '14.5px' : '16px',
            fontWeight: 800,
            color: 'var(--text-primary, #0f172a)',
            lineHeight: 1.35,
            marginBottom: '4px',
          }}
        >
          {title}
        </div>
        <p
          style={{
            margin: 0,
            fontSize: compact ? '12.5px' : '13.5px',
            color: 'var(--text-secondary, #475569)',
            lineHeight: 1.5,
          }}
        >
          {subtitle}
        </p>
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          flexWrap: 'wrap',
          flexShrink: 0,
        }}
      >
        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={loading}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            padding: compact ? '9px 14px' : '10px 18px',
            borderRadius: '10px',
            border: 'none',
            background: '#2563eb',
            color: '#ffffff',
            fontSize: '13.5px',
            fontWeight: 700,
            cursor: loading ? 'wait' : 'pointer',
            boxShadow: '0 4px 12px rgba(37, 99, 235, 0.25)',
          }}
        >
          <Lock size={14} />
          {loading ? 'Opening Google...' : 'Continue with Google (Free)'}
        </button>

        <Link
          href={`/login?callbackUrl=${encodeURIComponent(targetCallback)}`}
          onClick={handleOtpClick}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            padding: compact ? '8px 12px' : '9px 14px',
            borderRadius: '10px',
            border: '1px solid var(--border-color, rgba(148, 163, 184, 0.4))',
            background: 'var(--card-bg, #ffffff)',
            color: 'var(--text-primary, #0f172a)',
            fontSize: '13px',
            fontWeight: 700,
            textDecoration: 'none',
          }}
        >
          Email / OTP
          <ArrowRight size={13} />
        </Link>

        {ctaHref && !compact && (
          <Link
            href={ctaHref}
            style={{
              fontSize: '12.5px',
              fontWeight: 700,
              color: '#2563eb',
              textDecoration: 'underline',
              padding: '4px 6px',
            }}
          >
            {ctaLabel}
          </Link>
        )}
      </div>
    </aside>
  );
}
