"use client";

import { useRef, useState } from 'react';
import { Maximize2, ExternalLink } from 'lucide-react';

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
  const wrapperRef = useRef(null);
  const iframeRef = useRef(null);
  const [activeId, setActiveId] = useState('title');

  const jumpTo = (id) => {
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
                    border: isActive
                      ? '1px solid #1d4ed8'
                      : '1px solid var(--border-color, rgba(148, 163, 184, 0.3))',
                    background: isActive ? '#1d4ed8' : 'var(--card-bg, transparent)',
                    color: isActive ? '#ffffff' : 'var(--text-primary)',
                    transition: 'all 0.15s ease',
                  }}
                >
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
          </div>
        </div>

        {/* Embedded 41-Slide Interactive Deck */}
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
