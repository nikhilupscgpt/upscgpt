'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { X, CheckCircle2, XCircle, ArrowRight, Eye } from 'lucide-react';

export default function GeoPyqModalBridge({ pyqs = [], children }) {
  const [activeSlug, setActiveSlug] = useState(null);
  const [selectedLabel, setSelectedLabel] = useState(null);
  const [revealed, setRevealed] = useState(false);

  const pyqMap = useMemo(() => {
    const m = {};
    for (const q of pyqs) {
      if (q?.slug) m[q.slug] = q;
    }
    return m;
  }, [pyqs]);

  const activePyq = activeSlug ? pyqMap[activeSlug] || null : null;

  const openModal = (slug) => {
    setActiveSlug(slug);
    setSelectedLabel(null);
    setRevealed(false);
  };

  const closeModal = () => {
    setActiveSlug(null);
    setSelectedLabel(null);
    setRevealed(false);
  };

  useEffect(() => {
    if (!activeSlug) return;
    const onKey = (e) => {
      if (e.key === 'Escape') closeModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeSlug]);

  const handleContainerClick = (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    const target = e.target?.closest?.('[data-pyq-slug]');
    if (!target) return;
    const slug = target.getAttribute('data-pyq-slug');
    if (slug && pyqMap[slug]) {
      e.preventDefault();
      e.stopPropagation();
      openModal(slug);
    }
  };

  const correctLabel = (activePyq?.correctLabel || '').toLowerCase();

  return (
    <div onClickCapture={handleContainerClick}>
      {children}

      {activePyq && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Embedded UPSC PYQ"
          onClick={closeModal}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(2, 6, 23, 0.72)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '640px',
              maxHeight: '88vh',
              overflowY: 'auto',
              borderRadius: '18px',
              background: 'var(--bg-card, #0f172a)',
              border: '1px solid var(--border-color, rgba(148,163,184,0.28))',
              color: 'var(--text-primary, #f8fafc)',
              padding: '20px 22px',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.45)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 11.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#2563eb' }}>
                  {activePyq.exam} {activePyq.year} · {activePyq.topic}
                </div>
              </div>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Close popup"
                style={{
                  border: '1px solid var(--border-color)',
                  background: 'transparent',
                  color: 'var(--text-secondary)',
                  borderRadius: 8,
                  padding: 6,
                  cursor: 'pointer',
                  lineHeight: 1,
                }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ fontSize: 15, lineHeight: 1.65, whiteSpace: 'pre-line', marginBottom: 16, fontWeight: 500 }}>
              {activePyq.fullStem || activePyq.stem}
            </div>

            {Array.isArray(activePyq.options) && activePyq.options.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
                {activePyq.options.map((opt, idx) => {
                  const lbl = String(opt?.label || String.fromCharCode(97 + idx)).toLowerCase();
                  const txt = opt?.text ?? String(opt || '');
                  const isSelected = selectedLabel === lbl;
                  const isCorrect = correctLabel && lbl === correctLabel;
                  const showState = revealed || isSelected;

                  let border = 'var(--border-color)';
                  let bg = 'var(--bg-input, rgba(148,163,184,0.06))';
                  if (showState && isCorrect) {
                    border = 'rgba(22, 163, 74, 0.7)';
                    bg = 'rgba(22, 163, 74, 0.14)';
                  } else if (isSelected && correctLabel && !isCorrect) {
                    border = 'rgba(220, 38, 38, 0.7)';
                    bg = 'rgba(220, 38, 38, 0.12)';
                  }

                  return (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => {
                        setSelectedLabel(lbl);
                        setRevealed(true);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        justifyContent: 'space-between',
                        gap: 10,
                        textAlign: 'left',
                        padding: '10px 12px',
                        borderRadius: 10,
                        border: `1.5px solid ${border}`,
                        background: bg,
                        color: 'var(--text-primary)',
                        fontSize: 13.5,
                        lineHeight: 1.45,
                        cursor: 'pointer',
                      }}
                    >
                      <span>
                        <strong style={{ marginRight: 8 }}>({lbl})</strong>
                        {txt}
                      </span>
                      {showState && isCorrect && <CheckCircle2 size={16} style={{ color: '#16a34a', flexShrink: 0, marginTop: 2 }} />}
                      {isSelected && correctLabel && !isCorrect && <XCircle size={16} style={{ color: '#dc2626', flexShrink: 0, marginTop: 2 }} />}
                    </button>
                  );
                })}
              </div>
            )}

            {revealed && activePyq.explanationText && (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 10,
                  background: 'var(--bg-input, rgba(148,163,184,0.08))',
                  border: '1px solid var(--border-color)',
                  fontSize: 13.2,
                  lineHeight: 1.6,
                  marginBottom: 16,
                  color: 'var(--text-secondary)',
                }}
              >
                {correctLabel && (
                  <div style={{ fontWeight: 800, color: 'var(--text-primary)', marginBottom: 4 }}>
                    Official Answer: ({correctLabel.toUpperCase()})
                  </div>
                )}
                {activePyq.explanationText}
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, paddingTop: 12, borderTop: '1px solid var(--border-color)' }}>
              {!revealed ? (
                <button
                  type="button"
                  onClick={() => setRevealed(true)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '9px 14px',
                    borderRadius: 10,
                    border: '1px solid var(--border-color)',
                    background: 'transparent',
                    color: 'var(--text-primary)',
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <Eye size={14} /> Show Answer &amp; Explanation
                </button>
              ) : (
                <span style={{ fontSize: 12.5, color: 'var(--text-muted, #64748b)' }}>
                  Want statement-by-statement analysis &amp; similar PYQs?
                </span>
              )}

              <Link
                href={`/prelims/pyq/${activePyq.slug}`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '9px 16px',
                  borderRadius: 10,
                  background: '#2563eb',
                  color: '#ffffff',
                  fontSize: 13,
                  fontWeight: 700,
                  textDecoration: 'none',
                  marginLeft: 'auto',
                }}
              >
                Explore Further <ArrowRight size={14} />
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
