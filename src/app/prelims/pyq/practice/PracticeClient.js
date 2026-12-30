'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Link from 'next/link';
import { ArrowLeft, Flag, Bookmark, CheckCircle2, XCircle, BookOpen, RotateCcw, Award, Clock, Target, HelpCircle, Flame, AlertTriangle } from 'lucide-react';
import StemView from '../StemView';
import { usePyqStore } from '../pyqStore';
import { isPairQuestion, isStatementQuestion } from '@/lib/pyqPattern';
import { triggerNativeHaptic } from '@/lib/capacitorBridge';
import { getStructuredExplanation } from '@/lib/pyqExplanationHelper';
import { track, setClarityStuckSignal } from '@/lib/analytics/client';
import '../pyq-ui.css';

// Explanations may be stored as JSON ({ explanation, analysis }); show only the readable text.
function explanationTextOf(q) {
  return getStructuredExplanation(q).explanationText;
}

const MARKS_RIGHT = 2;
const MARKS_WRONG = 2 / 3;

function fmt(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function PracticeClient({ questions, mode: initialMode = 'exam', isDailyDrill = false, title, meta, backHref }) {
  const total = questions.length;
  const [activeMode, setActiveMode] = useState(initialMode); // 'practice' | 'exam'
  const [idx, setIdx] = useState(0);
  const [answers, setAnswers] = useState({});       // id -> label
  const [checked, setChecked] = useState({});       // id -> boolean (for practice mode)
  const [graded, setGraded] = useState({});         // id -> { isCorrect, correctLabel, explanation }
  const [attemptId, setAttemptId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [reportOpenFor, setReportOpenFor] = useState(null);
  const [reportSent, setReportSent] = useState({});
  const [marked, setMarked] = useState({});         // id -> boolean
  const [visited, setVisited] = useState({ 0: true });
  const [elapsed, setElapsed] = useState(0);
  const [phase, setPhase] = useState('test');       // 'test' | 'result'
  const [confirm, setConfirm] = useState(false);
  const [reviewFilter, setReviewFilter] = useState('ALL');
  const qStartRef = useRef(Date.now());
  const attemptPromiseRef = useRef(null);
  const abandonStateRef = useRef({ phase: 'test', idx: 0, answeredCount: 0, elapsed: 0, attemptId: null, sent: false });

  useEffect(() => {
    abandonStateRef.current = {
      ...abandonStateRef.current,
      phase,
      idx,
      answeredCount: Object.keys(answers).length,
      elapsed,
      attemptId,
    };
  }, [phase, idx, answers, elapsed, attemptId]);

  useEffect(() => {
    const emitAbandoned = () => {
      const st = abandonStateRef.current;
      if (st.sent || st.phase !== 'test' || !st.attemptId) return;
      st.sent = true;
      track('practice_abandoned', {
        attemptId: st.attemptId,
        mode: isDailyDrill ? 'daily_drill' : activeMode,
        exitQuestionIndex: st.idx,
        answeredCount: st.answeredCount,
        totalQuestions: total,
        elapsedSec: st.elapsed,
      });
      setClarityStuckSignal('practice_abandoned');
    };
    window.addEventListener('pagehide', emitAbandoned);
    return () => {
      window.removeEventListener('pagehide', emitAbandoned);
      emitAbandoned();
    };
  }, [isDailyDrill, activeMode, total]);

  const { recordAttempt, recordMany, streak, completeDailyStreak, bookmarks, toggleBookmark } = usePyqStore();

  const ensureAttempt = useCallback(async () => {
    if (attemptId) return attemptId;
    if (attemptPromiseRef.current) return attemptPromiseRef.current;
    const p = fetch('/api/attempts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        module: isDailyDrill ? 'daily_drill' : activeMode === 'exam' ? 'mock' : 'pyq_practice',
        total,
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.attemptId) {
          setAttemptId(data.attemptId);
          return data.attemptId;
        }
        return null;
      })
      .catch(() => null);
    attemptPromiseRef.current = p;
    return p;
  }, [attemptId, isDailyDrill, activeMode, total]);

  useEffect(() => {
    if (total > 0) {
      ensureAttempt();
    }
  }, [total, ensureAttempt]);

  const gradeOneOnServer = useCallback(
    async (questionId, selectedLabel, complete = false) => {
      const id = await ensureAttempt();
      if (!id) return null;
      const timeSpentSec = Math.max(0, Math.min(600, Math.round((Date.now() - qStartRef.current) / 1000)));
      try {
        const res = await fetch(`/api/attempts/${id}/answer`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sourceType: isDailyDrill ? 'drill' : 'pyq',
            sourceId: questionId,
            selectedLabel,
            timeSpentSec,
            flagged: Boolean(marked[questionId]),
            complete,
          }),
        });
        if (!res.ok) return null;
        return await res.json();
      } catch {
        return null;
      }
    },
    [ensureAttempt, isDailyDrill, marked]
  );

  const submitQuestionReport = async (sourceId, reason) => {
    try {
      const res = await fetch('/api/question-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceType: isDailyDrill ? 'drill' : 'pyq',
          sourceId,
          reason,
        }),
      });
      if (res.ok) {
        setReportSent((prev) => ({ ...prev, [sourceId]: true }));
        setReportOpenFor(null);
      }
    } catch {
      // ignore transient errors
    }
  };

  const q = questions[idx];
  const answeredCount = Object.keys(answers).length;
  const suggestedMin = Math.max(1, Math.ceil(total * 1.2));

  /* timer */
  useEffect(() => {
    if (phase !== 'test' || total === 0) return;
    const t = setInterval(() => setElapsed(e => e + 1), 1000);
    return () => clearInterval(t);
  }, [phase, total]);

  /* warn before leaving a test in progress */
  useEffect(() => {
    if (phase !== 'test' || answeredCount === 0) return;
    const h = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [phase, answeredCount]);

  const goTo = useCallback((i) => {
    if (i < 0 || i >= total) return;
    qStartRef.current = Date.now();
    setIdx(i);
    setVisited(v => ({ ...v, [i]: true }));
  }, [total]);

  const choose = useCallback((label) => {
    if (!q) return;
    // In practice mode, if already checked, do not allow changing
    if (activeMode === 'practice' && checked[q.id]) return;

    triggerNativeHaptic('light');
    setAnswers(a => ({ ...a, [q.id]: label }));
  }, [q, activeMode, checked]);

  const clearAnswer = () => {
    if (activeMode === 'practice' && checked[q.id]) return;
    setAnswers(a => { const n = { ...a }; delete n[q.id]; return n; });
  };

  /* In practice mode: verify answer on the server */
  const checkPracticeAnswer = async () => {
    if (!q || !answers[q.id] || checked[q.id] || submitting) return;
    setSubmitting(true);
    const res = await gradeOneOnServer(q.id, answers[q.id], false);
    setSubmitting(false);
    if (!res) return;
    setGraded(prev => ({
      ...prev,
      [q.id]: {
        isCorrect: res.isCorrect,
        correctLabel: res.correctLabel,
        explanation: res.explanation || null,
      },
    }));
    triggerNativeHaptic(res.isCorrect ? 'success' : 'error');
    setChecked(prev => ({ ...prev, [q.id]: true }));
    recordAttempt(q.id, answers[q.id], res.isCorrect);
  };

  const saveNext = () => {
    if (idx >= total - 1) {
      if (activeMode === 'practice') {
        finishPractice();
      } else {
        setConfirm(true);
      }
    } else {
      goTo(idx + 1);
    }
  };

  /* keyboard shortcuts */
  useEffect(() => {
    if (phase !== 'test' || confirm) return;
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
      const k = e.key.toLowerCase();
      if (['a', 'b', 'c', 'd'].includes(k)) choose(k);
      else if (e.key === 'ArrowRight') goTo(idx + 1);
      else if (e.key === 'ArrowLeft') goTo(idx - 1);
      else if (e.key === 'Enter' && activeMode === 'practice' && !checked[q?.id] && answers[q?.id]) {
        checkPracticeAnswer();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, confirm, idx, choose, goTo, activeMode, checked, answers, q]);

  const gradeRemainingOnServer = async () => {
    const pending = questions.filter((qq) => answers[qq.id] && !graded[qq.id]);
    const nextGraded = { ...graded };
    for (let i = 0; i < pending.length; i++) {
      const qq = pending[i];
      const isLast = i === pending.length - 1;
      const res = await gradeOneOnServer(qq.id, answers[qq.id], isLast);
      if (res) {
        nextGraded[qq.id] = {
          isCorrect: res.isCorrect,
          correctLabel: res.correctLabel,
          explanation: res.explanation || null,
        };
      }
    }
    setGraded(nextGraded);
    return nextGraded;
  };

  const submitExam = async () => {
    if (submitting) return;
    setSubmitting(true);
    const nextGraded = await gradeRemainingOnServer();
    setSubmitting(false);
    const entries = {};
    for (const qq of questions) {
      const sel = answers[qq.id];
      if (sel && nextGraded[qq.id]) {
        entries[qq.id] = { sel, ok: nextGraded[qq.id].isCorrect };
      }
    }
    recordMany(entries);
    if (isDailyDrill) {
      completeDailyStreak();
    }
    setConfirm(false);
    setPhase('result');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const finishPractice = async () => {
    if (submitting) return;
    setSubmitting(true);
    const nextGraded = await gradeRemainingOnServer();
    setSubmitting(false);
    // Record any unchecked but selected answers
    const entries = {};
    for (const qq of questions) {
      const sel = answers[qq.id];
      if (sel && !checked[qq.id] && nextGraded[qq.id]) {
        entries[qq.id] = { sel, ok: nextGraded[qq.id].isCorrect };
      }
    }
    if (Object.keys(entries).length > 0) {
      recordMany(entries);
    }
    if (isDailyDrill) {
      completeDailyStreak();
    }
    setPhase('result');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  /* results computation */
  const result = useMemo(() => {
    let right = 0, wrong = 0, skipped = 0;
    for (const qq of questions) {
      const sel = answers[qq.id];
      const g = graded[qq.id];
      if (!sel) skipped++;
      else if (g?.isCorrect) right++;
      else wrong++;
    }
    const score = right * MARKS_RIGHT - wrong * MARKS_WRONG;
    const attempted = right + wrong;
    return {
      right, wrong, skipped,
      score: Math.round(score * 100) / 100,
      max: total * MARKS_RIGHT,
      accuracy: attempted ? Math.round((right / attempted) * 100) : 0,
    };
  }, [answers, graded, questions, total]);

  /* ---------- empty ---------- */
  if (total === 0) {
    return (
      <div className="pq-root">
        <div className="pp-shell">
          <div className="pq-card pq-empty">
            <h3>No gradable questions in this set</h3>
            <p>Pick a different topic or filter in the explorer.</p>
            <Link href="/prelims/pyq" className="pq-btn pq-btn-primary" style={{ textDecoration: 'none', display: 'inline-block' }}>Back to explorer</Link>
          </div>
        </div>
      </div>
    );
  }

  /* ---------- results screen ---------- */
  if (phase === 'result') {
    const list = questions.filter(qq => {
      const sel = answers[qq.id];
      const ok = Boolean(graded[qq.id]?.isCorrect);
      if (reviewFilter === 'WRONG') return sel && !ok;
      if (reviewFilter === 'CORRECT') return sel && ok;
      if (reviewFilter === 'SKIPPED') return !sel;
      return true;
    });

    const wrongQuestions = questions.filter(qq => answers[qq.id] && !graded[qq.id]?.isCorrect);
    const wrongIds = wrongQuestions.map(qq => qq.id);

    return (
      <div className="pq-root">
        <div className="pp-shell">
          {/* Dr Shivin style Hero Card */}
          <div className="pq-card pr-hero">
            <div className="pr-score">
              <b>{result.score}</b>
              <span>of {result.max} marks</span>
            </div>
            <div className="pr-tiles">
              <div className="pr-tile"><b style={{ color: 'var(--pq-ok)' }}>{result.right}</b><span>Correct</span></div>
              <div className="pr-tile"><b style={{ color: 'var(--pq-bad)' }}>{result.wrong}</b><span>Incorrect</span></div>
              <div className="pr-tile"><b>{result.skipped}</b><span>Skipped</span></div>
              <div className="pr-tile"><b>{result.accuracy}%</b><span>Accuracy</span></div>
              <div className="pr-tile"><b>{fmt(elapsed)}</b><span>Time</span></div>
            </div>

            {/* Daily Streak Celebration Banner */}
            {isDailyDrill && (
              <div className="pr-streak-banner">
                <div className="pr-streak-flame">🔥</div>
                <div className="pr-streak-content">
                  <b>Daily Streak Maintained! You're on Day {streak.current || 1} 🔥</b>
                  <span>Awesome work finishing today's 10-Question Drill. Return tomorrow at midnight for your next workout!</span>
                </div>
              </div>
            )}

            {/* Mistake Notebook Banner */}
            {wrongIds.length > 0 && (
              <div className="pr-notebook-banner">
                <div className="pr-nb-icon">
                  <BookOpen size={22} />
                </div>
                <div className="pr-nb-text">
                  <b>{wrongIds.length} question{wrongIds.length === 1 ? '' : 's'} added to your Mistake Notebook</b>
                  <span>They will stay in your notebook until you get them right in a smart revision test.</span>
                </div>
                <div className="pr-nb-actions">
                  <Link
                    href={`/prelims/pyq/practice?ids=${wrongIds.join(',')}&mode=practice`}
                    className="pq-btn pq-btn-primary"
                    style={{ textDecoration: 'none', whiteSpace: 'nowrap' }}
                  >
                    <RotateCcw size={14} style={{ marginRight: 5, verticalAlign: -2 }} />
                    Retest {wrongIds.length} mistakes
                  </Link>
                  <Link
                    href="/prelims/pyq?show=MISTAKES"
                    className="pq-btn"
                    style={{ textDecoration: 'none', whiteSpace: 'nowrap' }}
                  >
                    Open Notebook
                  </Link>
                </div>
              </div>
            )}

            <div className="pr-cta">
              <Link href={backHref} className="pq-btn" style={{ textDecoration: 'none' }}>← Back to explorer</Link>
              <button className="pq-btn pq-btn-primary" onClick={() => window.location.reload()}>Practice again (new shuffle)</button>
              {wrongIds.length > 0 && (
                <Link
                  href={`/prelims/pyq/practice?ids=${wrongIds.join(',')}&mode=practice`}
                  className="pq-btn" style={{ textDecoration: 'none' }}
                >
                  Retest {wrongIds.length} mistakes in Practice Mode
                </Link>
              )}
            </div>

            <p style={{ gridColumn: '1 / -1', margin: '4px 0 0', fontSize: 11.5, color: 'var(--pq-muted)' }}>
              UPSC marking scheme: +2 per correct, −⅓ of the marks (−0.67) per wrong answer, 0 for unattempted.
            </p>
          </div>

          {/* Filter Bar */}
          <div className="pq-card pq-filters">
            <div className="pq-fgroup">
              <span className="pq-flabel">Filter Review</span>
              <div className="pq-seg">
                {[
                  ['ALL', `All ${total}`],
                  ['WRONG', `Wrong ${result.wrong}`],
                  ['CORRECT', `Correct ${result.right}`],
                  ['SKIPPED', `Skipped ${result.skipped}`]
                ].map(([v, l]) => (
                  <button key={v} className={reviewFilter === v ? 'is-active' : ''} onClick={() => setReviewFilter(v)}>{l}</button>
                ))}
              </div>
            </div>
          </div>

          {/* Question List Review */}
          {list.map((qq) => {
            const sel = answers[qq.id];
            const g = graded[qq.id];
            const ok = Boolean(g?.isCorrect);
            const cLabel = g?.correctLabel || '';
            const num = questions.indexOf(qq) + 1;
            const correctOpt = cLabel ? qq.options.find(o => o.label === cLabel) : null;
            const expText = g?.explanation ? explanationTextOf({ explanation: g.explanation, correctLabel: cLabel }) : '';
            const isPair = isPairQuestion(qq);
            const isStmt = isStatementQuestion(qq);

            return (
              <article key={qq.id} className={`pq-card pq-qcard ${sel ? (ok ? 'is-ok' : 'is-bad') : ''}`}>
                <div className="pq-qhead">
                  <div className="pq-tags">
                    <span className="pq-tag pq-tag-q">Q{num}</span>
                    <span className="pq-tag pq-tag-exam">{qq.examName} {qq.examYear}</span>
                    <span className="pq-tag pq-tag-topic">{qq.srcTopic}</span>
                    {isPair && <span className="pq-tag pq-tag-new-pattern">🔥 Pair-Based</span>}
                    {isStmt && <span className="pq-tag pq-tag-new-pattern">🔥 Statement I &amp; II</span>}
                  </div>
                  <span className={`pr-verdict-tag ${sel ? (ok ? 'ok' : 'bad') : 'skip'}`}>
                    {sel ? (ok ? `+${MARKS_RIGHT}` : `−${MARKS_WRONG.toFixed(2)}`) : 'Skipped'}
                  </span>
                </div>
                <StemView stem={qq.stem} />
                <div className="pq-opts">
                  {qq.options.map(o => {
                    let cls = 'pq-opt';
                    if (cLabel && o.label === cLabel) cls += ' is-correct';
                    else if (o.label === sel) cls += ' is-wrong';
                    else cls += ' is-faded';
                    return (
                      <div key={o.label} className={cls} style={{ cursor: 'default' }}>
                        <span className="pq-opt-l">{o.label.toUpperCase()}</span>
                        <span className="pq-opt-t">{o.text}</span>
                      </div>
                    );
                  })}
                </div>
                <div className={`pq-verdict ${sel ? (ok ? 'is-ok' : 'is-bad') : ''}`}>
                  {sel
                    ? ok
                      ? <b>✓ You got it right — ({cLabel.toUpperCase()})</b>
                      : <><b>✗ You chose ({sel.toUpperCase()}).</b>{cLabel ? <> Correct answer: <b>({cLabel.toUpperCase()})</b>{correctOpt ? ` — ${correctOpt.text}` : ''}</> : ''}</>
                    : <><b>Skipped.</b>{cLabel ? <> Correct answer: <b>({cLabel.toUpperCase()})</b>{correctOpt ? ` — ${correctOpt.text}` : ''}</> : ''}</>}
                  {expText && <div className="pq-verdict-exp">{expText}</div>}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    );
  }

  /* ---------- test / practice screen ---------- */
  const isPractice = activeMode === 'practice';
  const isCurrentChecked = isPractice && !!checked[q?.id];
  const currentGraded = q ? graded[q.id] : null;
  const currentCorrectLabel = currentGraded?.correctLabel || '';
  const isCurrentOk = isCurrentChecked && Boolean(currentGraded?.isCorrect);
  const correctOpt = currentCorrectLabel ? q?.options.find(o => o.label === currentCorrectLabel) : null;
  const currentExpText = currentGraded?.explanation
    ? explanationTextOf({ explanation: currentGraded.explanation, correctLabel: currentCorrectLabel })
    : '';
  const isCurrentPair = q ? isPairQuestion(q) : false;
  const isCurrentStmt = q ? isStatementQuestion(q) : false;

  const statusOf = (i) => {
    const item = questions[i];
    if (isPractice) {
      if (checked[item.id]) {
        return graded[item.id]?.isCorrect ? 'is-practice-correct' : 'is-practice-wrong';
      }
      if (answers[item.id]) return 'is-answered';
      if (visited[i] && i !== idx) return 'is-skipped';
      return '';
    } else {
      if (answers[item.id]) return 'is-answered';
      if (visited[i] && i !== idx) return 'is-skipped';
      return '';
    }
  };

  const unanswered = total - answeredCount;
  const markedCount = Object.keys(marked).length;

  return (
    <div className="pq-root">
      <div className="pp-shell">
        <header className="pp-bar">
          <Link href={backHref} className="pp-back"><ArrowLeft size={15} /> Explorer</Link>

          <div className="pp-title">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <b>{title}</b>
              {isDailyDrill && (
                <span className="pp-mode-badge" style={{ background: 'rgba(249, 115, 22, 0.2)', color: '#fb923c', border: '1px solid rgba(249, 115, 22, 0.4)' }}>
                  🔥 Day {streak.current || 1} Streak
                </span>
              )}
              <span className={`pp-mode-badge ${isPractice ? 'is-practice' : 'is-exam'}`}>
                {isPractice ? 'Practice Mode' : 'Exam Simulation'}
              </span>
            </div>
            <span>{total} questions · {meta} · ~{suggestedMin} min suggested</span>
          </div>

          <div className="pp-timer" aria-label="Elapsed time">{fmt(elapsed)}</div>

          {isPractice ? (
            <button className="pp-submit" onClick={finishPractice}>Finish Practice</button>
          ) : (
            <button className="pp-submit" onClick={() => setConfirm(true)}>Submit test</button>
          )}
        </header>

        <div className="pp-grid">
          {/* Question Panel */}
          <section className="pq-card pp-qpanel">
            <div className="pp-qtop">
              <span className="pp-qno">Question {idx + 1} of {total}</span>
              <div className="pq-tags">
                <span className="pq-tag pq-tag-exam">{q.examName} {q.examYear}</span>
                <span className="pq-tag pq-tag-topic" title={q.srcTopic}>{q.srcTopic}</span>
                {isCurrentPair && <span className="pq-tag pq-tag-new-pattern">🔥 Pair-Based</span>}
                {isCurrentStmt && <span className="pq-tag pq-tag-new-pattern">🔥 Statement I &amp; II</span>}
              </div>
            </div>

            <StemView stem={q.stem} size="lg" />

            <div className="pq-opts" role="radiogroup" aria-label="Answer options">
              {q.options.map(o => {
                let cls = 'pq-opt';
                const isSelected = answers[q.id] === o.label;

                if (isPractice && isCurrentChecked) {
                  if (currentCorrectLabel && o.label === currentCorrectLabel) {
                    cls += ' is-correct';
                  } else if (isSelected) {
                    cls += ' is-wrong';
                  } else {
                    cls += ' is-faded';
                  }
                } else if (isSelected) {
                  cls += ' is-selected';
                }

                return (
                  <button
                    key={o.label}
                    role="radio"
                    aria-checked={isSelected}
                    disabled={isCurrentChecked}
                    className={cls}
                    onClick={() => choose(o.label)}
                  >
                    <span className="pq-opt-l">{o.label.toUpperCase()}</span>
                    <span className="pq-opt-t">{o.text}</span>
                  </button>
                );
              })}
            </div>

            {/* Instant Feedback in Practice Mode */}
            {isPractice && isCurrentChecked && (
              <div className={`pq-verdict ${isCurrentOk ? 'is-ok' : 'is-bad'}`} style={{ marginTop: 16 }}>
                {isCurrentOk ? (
                  <b>✓ Correct! Answer: ({currentCorrectLabel.toUpperCase()}){correctOpt ? ` — ${correctOpt.text}` : ''}</b>
                ) : (
                  <><b>✗ Incorrect.</b> You selected ({answers[q.id]?.toUpperCase()}). Correct answer: <b>({currentCorrectLabel.toUpperCase()})</b>{correctOpt ? ` — ${correctOpt.text}` : ''}</>
                )}
                {currentExpText && (
                  <div className="pq-verdict-exp" style={{ marginTop: 8 }}>
                    {currentExpText}
                  </div>
                )}
              </div>
            )}

            {/* Report error control */}
            <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {reportSent[q.id] ? (
                <span style={{ fontSize: 12, color: '#10b981', fontWeight: 600 }}>✓ Issue reported — thank you</span>
              ) : (
                <button
                  type="button"
                  className="pq-btn"
                  style={{ fontSize: 12, padding: '4px 10px', opacity: 0.85 }}
                  onClick={() => setReportOpenFor(reportOpenFor === q.id ? null : q.id)}
                >
                  <AlertTriangle size={12} style={{ verticalAlign: -1, marginRight: 4 }} />
                  Report error
                </button>
              )}
              {reportOpenFor === q.id && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {[
                    ['wrong_key', 'Wrong key'],
                    ['typo', 'Typo'],
                    ['outdated', 'Outdated'],
                    ['explanation_wrong', 'Bad explanation'],
                  ].map(([code, label]) => (
                    <button
                      key={code}
                      type="button"
                      className="pq-btn"
                      style={{ fontSize: 11, padding: '3px 8px' }}
                      onClick={() => submitQuestionReport(q.id, code)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="pp-actions">
              <div className="pp-actions-l">
                <button className="pq-btn" disabled={idx === 0} onClick={() => goTo(idx - 1)}>Previous</button>

                {isPractice && q && (
                  <button
                    type="button"
                    className={`pq-btn pp-btn-mark ${bookmarks[q.id] ? 'is-on' : ''}`}
                    onClick={() => toggleBookmark(q.id)}
                    aria-label={bookmarks[q.id] ? 'Saved in Bookmarks' : 'Save question to Bookmarks'}
                  >
                    <Bookmark size={12} fill={bookmarks[q.id] ? 'currentColor' : 'none'} style={{ verticalAlign: -1, marginRight: 5 }} />
                    {bookmarks[q.id] ? 'Saved' : 'Save'}
                  </button>
                )}

                {!isPractice && (
                  <button
                    className={`pq-btn pp-btn-mark ${marked[q.id] ? 'is-on' : ''}`}
                    onClick={() => setMarked(m => { const n = { ...m }; if (n[q.id]) delete n[q.id]; else n[q.id] = true; return n; })}
                  >
                    <Flag size={12} style={{ verticalAlign: -1, marginRight: 5 }} />
                    {marked[q.id] ? 'Marked' : 'Mark for review'}
                  </button>
                )}

                {(!isPractice || !isCurrentChecked) && (
                  <button className="pq-btn" disabled={!answers[q.id]} onClick={clearAnswer}>Clear</button>
                )}
              </div>

              {isPractice ? (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {!isCurrentChecked ? (
                    <>
                      {idx < total - 1 && (
                        <button
                          type="button"
                          className="pq-btn"
                          onClick={() => goTo(idx + 1)}
                        >
                          Skip / Next →
                        </button>
                      )}
                      <button
                        className="pq-btn pq-btn-primary"
                        disabled={!answers[q.id]}
                        onClick={checkPracticeAnswer}
                      >
                        Check Answer
                      </button>
                    </>
                  ) : (
                    <button className="pq-btn pq-btn-primary" onClick={saveNext}>
                      {idx >= total - 1 ? 'Finish Practice' : 'Next Question →'}
                    </button>
                  )}
                </div>
              ) : (
                <button className="pq-btn pq-btn-primary" onClick={saveNext}>
                  {idx >= total - 1 ? 'Save & finish' : 'Save & next'}
                </button>
              )}
            </div>
          </section>

          {/* Question Palette */}
          <aside className="pq-card pp-pal">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h4 style={{ margin: 0 }}>Question palette</h4>
              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--pq-muted)' }}>
                {answeredCount}/{total} Done
              </span>
            </div>

            <div className="pp-pal-grid">
              {questions.map((qq, i) => (
                <button
                  key={qq.id}
                  className={`pp-pn ${statusOf(i)} ${i === idx ? 'is-current' : ''} ${marked[qq.id] ? 'is-marked' : ''}`}
                  onClick={() => goTo(i)}
                  aria-label={`Question ${i + 1}`}
                >
                  {i + 1}
                </button>
              ))}
            </div>

            {isPractice ? (
              <div className="pp-legend">
                <span><i style={{ background: 'var(--pq-ok)', borderColor: 'var(--pq-ok)' }} />Correct</span>
                <span><i style={{ background: 'var(--pq-bad)', borderColor: 'var(--pq-bad)' }} />Incorrect</span>
                <span><i style={{ borderColor: 'var(--pq-gold)' }} />Skipped</span>
                <span><i />Not seen</span>
              </div>
            ) : (
              <div className="pp-legend">
                <span><i style={{ background: 'var(--pq-ok)', borderColor: 'var(--pq-ok)' }} />Answered {answeredCount}</span>
                <span><i style={{ background: 'var(--pq-mark)', borderColor: 'var(--pq-mark)' }} />Marked {markedCount}</span>
                <span><i style={{ borderColor: 'var(--pq-gold)' }} />Skipped {Object.keys(visited).filter(k => !answers[questions[k]?.id] && Number(k) !== idx).length}</span>
                <span><i />Not seen {total - Object.keys(visited).length}</span>
              </div>
            )}

            <div className="pp-note">
              {isDailyDrill ? (
                <>
                  <b>🔥 Daily Streak Challenge:</b> Complete all 10 questions to maintain your daily streak flame!
                </>
              ) : isPractice ? (
                <>
                  <b>Practice Mode:</b> Select an option and click <b>Check Answer</b> for instant solutions.
                  <br />Shortcuts: <b>A–D</b> to pick, <b>Enter</b> to verify, <b>←/→</b> to navigate.
                </>
              ) : (
                <>
                  Answers stay hidden until you submit — just like the real UPSC exam.
                  <br />Shortcuts: <b>A–D</b> to choose, <b>←/→</b> to move.
                </>
              )}
            </div>
          </aside>
        </div>
      </div>

      {confirm && (
        <div className="pp-modal-bg" onClick={() => setConfirm(false)}>
          <div className="pp-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Submit test">
            <h3>Submit this test?</h3>
            <p>
              You’ve answered <b>{answeredCount}</b> of {total}.{' '}
              {unanswered > 0 ? `${unanswered} unanswered question${unanswered === 1 ? '' : 's'} will count as skipped (no negative marks).` : 'All questions answered.'}
              {markedCount > 0 ? ` ${markedCount} marked for review.` : ''}
            </p>
            <div className="pp-modal-actions">
              <button className="pq-btn" onClick={() => setConfirm(false)}>Keep going</button>
              <button className="pq-btn pq-btn-primary" onClick={submitExam}>Submit &amp; see answers</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
