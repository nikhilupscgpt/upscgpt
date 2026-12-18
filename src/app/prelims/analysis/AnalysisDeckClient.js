"use client";

import { useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { Maximize2, ExternalLink, Lock } from 'lucide-react';
import { track } from '@/lib/analytics/client';
import FreeSignupPromptCard from '@/components/FreeSignupPromptCard';

const FREE_GUEST_LECTURES = new Set(['title', 'lec1']);

const LECTURES = [
  { id: 'title', label: 'Overview' },
  { id: 'lec1', label: 'L1 Sources' },
  { id: 'lec2', label: 'L2 Cutoff' },
  { id: 'lec3', label: 'L3 Depth & Pairs' },
  { id: 'lec4', label: 'L4 Nature & Formats' },
  { id: 'lec5', label: 'L5 PYQ Subjects' },
  { id: 'lec6', label: 'L6 News Subjects' },
  { id: 'lec7', label: 'L7 Papers' },
  { id: 'lec8', label: 'L8 Action Plan' },
];

export default function AnalysisDeckClient() {
  const { data: session, status } = useSession();
  const wrapperRef = useRef(null);
  const iframeRef = useRef(null);
  const [activeId, setActiveId] = useState('title');
  const [lockedLecture, setLockedLecture] = useState(null);
  const isGuest = status !== 'loading' && !session?.user;

  const jumpTo = (id) => {
    if (isGuest && !FREE_GUEST_LECTURES.has(id)) {
      const lec = LECTURES.find((l) => l.id === id);
      setLockedLecture(lec?.label || 'Full Analysis');
      track('auth_gate_open', {
        triggerSource: 'analysis_deck_lecture',
        callbackPath: '/prelims/analysis',
      });
      return;
    }
    setLockedLecture(null);
    setActiveId(id);
    try {
      const win = iframeRef.current?.contentWindow;
      if (win) {
        win.location.hash = `#${id}`;
      }
    } catch {
      // Fallback: reload src with hash if contentWindow is unavailable
      if (iframeRef.current) {
        iframeRef.current.src = `/prelims/analysis-deck.html#${id}`;
      }
    }
  };

  const handleFullscreen = () => {
    const el = wrapperRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      el.requestFullscreen?.().catch(() => {});
    }
  };

  return (
    <section aria-label="Interactive 41-slide PYQ Analysis Deck">
      <div
        ref={wrapperRef}
        style={{
          background: 'var(--card-bg, var(--bg-secondary, #ffffff))',
          border: '1px solid var(--border-color, rgba(148, 163, 184, 0.3))',
          borderRadius: '16px',
          overflow: 'hidden',
          boxShadow: '0 10px 30px rgba(15, 23, 42, 0.06)',
        }}
      >
        {/* Deck Toolbar */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            padding: '12px 14px',
            borderBottom: '1px solid var(--border-color, rgba(148, 163, 184, 0.25))',
            background: 'var(--bg-secondary, rgba(148, 163, 184, 0.06))',
          }}
        >
          <div
            role="group"
            aria-label="Jump to lecture"
            style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}
          >
            {LECTURES.map((lec) => {
              const isActive = activeId === lec.id;
              return (
                <button
                  key={lec.id}
                  type="button"
                  onClick={() => jumpTo(lec.id)}
                  aria-pressed={isActive}
                  style={{
                    padding: '6px 11px',
                    borderRadius: '8px',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    border: isActive
                      ? '1px solid #1d4ed8'
                      : '1px solid var(--border-color, rgba(148, 163, 184, 0.3))',
                    background: isActive ? '#1d4ed8' : 'var(--card-bg, transparent)',
                    color: isActive ? '#ffffff' : 'var(--text-primary)',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {isGuest && !FREE_GUEST_LECTURES.has(lec.id) && <Lock size={11} />}
                  {lec.label}
                </button>
              );
            })}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
            <button
              type="button"
              onClick={handleFullscreen}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '7px 12px',
                borderRadius: '8px',
                fontSize: '12.5px',
                fontWeight: 700,
                cursor: 'pointer',
                border: '1px solid var(--border-color, rgba(148, 163, 184, 0.3))',
                background: 'var(--card-bg, transparent)',
                color: 'var(--text-primary)',
              }}
            >
              <Maximize2 size={14} />
              Fullscreen
            </button>
            {isGuest ? (
              <button
                type="button"
                onClick={() => {
                  setLockedLecture('Full 8-Lecture Standalone Deck');
                  track('auth_gate_open', {
                    triggerSource: 'analysis_deck_standalone',
                    callbackPath: '/prelims/analysis',
                  });
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 12px',
                  borderRadius: '8px',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: 'rgba(29, 78, 216, 0.1)',
                  border: '1px solid rgba(29, 78, 216, 0.28)',
                  color: '#2563eb',
                }}
              >
                <Lock size={13} />
                Unlock Full Deck (Free)
              </button>
            ) : (
              <a
                href="/prelims/analysis-deck.html"
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 12px',
                  borderRadius: '8px',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  textDecoration: 'none',
                  background: 'rgba(29, 78, 216, 0.1)',
                  border: '1px solid rgba(29, 78, 216, 0.28)',
                  color: '#2563eb',
                }}
              >
                Open Standalone Deck
                <ExternalLink size={14} />
              </a>
            )}
          </div>
        </div>

        {/* Embedded 41-Slide Interactive Deck */}
        <div style={{ position: 'relative' }}>
          <iframe
            ref={iframeRef}
            src="/prelims/analysis-deck.html"
            title="UPSC Prelims GS Paper 1 Analysis (2015–2026) — 41 Interactive Slides"
            style={{
              width: '100%',
              height: 'clamp(560px, 78vh, 840px)',
              border: 'none',
              display: 'block',
              background: 'var(--bg-secondary, #FAF8F5)',
            }}
            allowFullScreen
          />
          {lockedLecture && isGuest && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: 'rgba(15, 23, 42, 0.78)',
                backdropFilter: 'blur(6px)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '24px',
                zIndex: 10,
              }}
            >
              <div style={{ maxWidth: '620px', width: '100%', background: 'var(--card-bg, #ffffff)', borderRadius: '18px', padding: '20px', boxShadow: '0 20px 50px rgba(0,0,0,0.35)' }}>
                <FreeSignupPromptCard
                  triggerSource="analysis_deck_lecture"
                  title={`Sign in free to unlock ${lockedLecture} & all 41 slides`}
                  subtitle="Overview & Lecture 1 are open for everyone. Sign in with Google in 1 click to explore Lectures 2–8, the Cutoff Simulator, and Subject-wise strategy."
                />
                <div style={{ marginTop: '12px', textAlign: 'right' }}>
                  <button
                    type="button"
                    onClick={() => setLockedLecture(null)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: 'var(--text-secondary, #64748b)',
                      fontSize: '13px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      textDecoration: 'underline',
                    }}
                  >
                    Back to Overview &amp; L1
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <p
        style={{
          margin: '10px 4px 0',
          fontSize: '13px',
          color: 'var(--text-secondary)',
        }}
      >
        Use <code>←</code> / <code>→</code> or <code>Space</code> inside the deck to advance click-by-click · Press{' '}
        <code>A</code> to reveal all chart layers · Press <code>T</code> for Light/Dark mode.
      </p>
    </section>
  );
}
