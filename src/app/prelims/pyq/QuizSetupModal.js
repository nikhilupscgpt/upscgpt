'use client';

import React, { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { X, Check, ChevronDown, ChevronUp, Sparkles, ArrowRight, Lock } from 'lucide-react';
import { SUBJECT_ORDER, SUBJECT_SHORT, getTopicSyllabusOrder } from './topicGroups';
import { isNewPatternQuestion } from '@/lib/pyqPattern';
import './pyq-ui.css';

const PRESET_SIZES = [10, 20, 30, 50];
const EXAM_OPTIONS = [
  ['ALL', 'All (CSE & CDS)'],
  ['UPSC CSE', 'UPSC CSE Only'],
  ['CDS', 'CDS Only'],
];
const YEAR_OPTIONS = [
  ['ALL', 'All Years (2011–2026)'],
  ['2020-2026', '2020–2026 (Recent)'],
  ['2015-2019', '2015–2019'],
  ['2011-2014', '2011–2014'],
];

export default function QuizSetupModal({ isOpen, onClose, questions = [], initialMetadata = null }) {
  const router = useRouter();

  const [selectedSubjects, setSelectedSubjects] = useState([]);
  const [selectedTopics, setSelectedTopics] = useState([]); // if empty, all topics in selected subjects
  const [expandedSubject, setExpandedSubject] = useState(null);
  const [numQuestions, setNumQuestions] = useState(10);
  const [mode, setMode] = useState('practice'); // 'practice' | 'exam'
  const [exam, setExam] = useState('ALL');
  const [years, setYears] = useState('ALL');
  const [pattern, setPattern] = useState('ALL'); // 'ALL' | 'NEW'
  const [usageInfo, setUsageInfo] = useState(null);
  const [gateNotice, setGateNotice] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    fetch('/api/monetisation/usage?feature=practice_set')
      .then(res => res.json())
      .then(data => {
        setGateNotice(null);
        setUsageInfo(data);
        if (data?.isPro) {
          setNumQuestions(20);
        } else {
          const maxFree = Number(data?.freeLimits?.freeMaxQuestionsPerSet ?? 10);
          setNumQuestions(prev => Math.min(prev, maxFree));
        }
      })
      .catch(() => {});
  }, [isOpen]);

  // Compute subject question counts from initialMetadata (or fallback to questions)
  const subjectStats = useMemo(() => {
    if (initialMetadata?.subjectStats && initialMetadata.subjectStats.length > 0) {
      return initialMetadata.subjectStats.map(s => ({
        name: s.name,
        short: s.short || SUBJECT_SHORT[s.name] || s.name,
        count: s.count || 0,
        newPatternCount: s.newPatternCount || 0,
        allTopics: s.allTopics || [],
      }));
    }
    const counts = {};
    for (const q of questions) {
      if (q.srcSubject) {
        counts[q.srcSubject] = (counts[q.srcSubject] || 0) + 1;
      }
    }
    const order = SUBJECT_ORDER.filter(s => counts[s]);
    const extras = Object.keys(counts).filter(s => !SUBJECT_ORDER.includes(s));
    const list = [...order, ...extras];
    if (list.length === 0) {
      return SUBJECT_ORDER.map(s => ({
        name: s,
        short: SUBJECT_SHORT[s] || s,
        count: 0,
        newPatternCount: 0,
        allTopics: [],
      }));
    }
    return list.map(s => ({
      name: s,
      short: SUBJECT_SHORT[s] || s,
      count: counts[s] || 0,
      newPatternCount: 0,
      allTopics: [],
    }));
  }, [initialMetadata, questions]);

  // Compute topics per subject from initialMetadata (or fallback to questions)
  const subjectTopicsMap = useMemo(() => {
    if (initialMetadata?.subjectStats && initialMetadata.subjectStats.length > 0) {
      const result = {};
      for (const s of initialMetadata.subjectStats) {
        result[s.name] = Array.isArray(s.allTopics) ? s.allTopics : [];
      }
      return result;
    }
    const map = {};
    for (const q of questions) {
      if (!q.srcSubject || !q.srcTopic) continue;
      if (!map[q.srcSubject]) map[q.srcSubject] = {};
      map[q.srcSubject][q.srcTopic] = (map[q.srcSubject][q.srcTopic] || 0) + 1;
    }
    const result = {};
    for (const [sub, topicCounts] of Object.entries(map)) {
      result[sub] = Object.entries(topicCounts).sort(([a], [b]) => {
        const orderA = getTopicSyllabusOrder(sub, a);
        const orderB = getTopicSyllabusOrder(sub, b);
        if (orderA !== orderB) return orderA - orderB;
        return a.localeCompare(b);
      });
    }
    return result;
  }, [initialMetadata, questions]);

  // Toggle subject selection (limit to 3)
  const toggleSubject = (s) => {
    setSelectedSubjects(prev => {
      if (prev.includes(s)) {
        const nextSubs = prev.filter(x => x !== s);
        const subTopics = (subjectTopicsMap[s] || []).map(([t]) => t);
        setSelectedTopics(curr => curr.filter(t => !subTopics.includes(t)));
        if (expandedSubject === s) setExpandedSubject(null);
        return nextSubs;
      } else {
        if (prev.length >= 3) {
          return [...prev.slice(1), s];
        }
        return [...prev, s];
      }
    });
  };

  // Toggle topic selection
  const toggleTopic = (t) => {
    setSelectedTopics(prev => {
      if (prev.includes(t)) return prev.filter(x => x !== t);
      return [...prev, t];
    });
  };

  // Select all topics for a given subject
  const selectAllTopicsForSubject = (s) => {
    const all = (subjectTopicsMap[s] || []).map(([t]) => t);
    setSelectedTopics(prev => Array.from(new Set([...prev, ...all])));
  };

  // Clear topics for a given subject
  const clearTopicsForSubject = (s) => {
    const all = (subjectTopicsMap[s] || []).map(([t]) => t);
    setSelectedTopics(prev => prev.filter(t => !all.includes(t)));
  };

  // Calculate live matching questions from metadata
  const availableCount = useMemo(() => {
    if (initialMetadata?.subjectStats && initialMetadata.subjectStats.length > 0) {
      const targetSubs =
        selectedSubjects.length > 0
          ? subjectStats.filter(s => selectedSubjects.includes(s.name))
          : subjectStats;

      if (selectedTopics.length > 0) {
        let sum = 0;
        for (const s of targetSubs) {
          for (const [tName, tCount] of s.allTopics || []) {
            if (selectedTopics.includes(tName)) {
              sum += tCount;
            }
          }
        }
        return Math.max(1, sum);
      }

      if (pattern === 'NEW') {
        return targetSubs.reduce((acc, s) => acc + (s.newPatternCount || 0), 0);
      }

      return targetSubs.reduce((acc, s) => acc + (s.count || 0), 0);
    }

    return questions.filter(q => {
      if (pattern === 'NEW' && !isNewPatternQuestion(q)) return false;
      if (selectedSubjects.length > 0 && !selectedSubjects.includes(q.srcSubject)) return false;
      if (selectedTopics.length > 0 && !selectedTopics.includes(q.srcTopic)) return false;
      if (exam === 'UPSC CSE' && !(q.examName || '').includes('CSE')) return false;
      if (exam === 'CDS' && !(q.examName || '').includes('CDS')) return false;
      if (years !== 'ALL') {
        const [lo, hi] = years.split('-').map(Number);
        if (q.examYear < lo || q.examYear > hi) return false;
      }
      return true;
    }).length;
  }, [initialMetadata, subjectStats, questions, pattern, selectedSubjects, selectedTopics, exam, years]);

  const handleLaunch = async () => {
    setGateNotice(null);
    if (usageInfo && !usageInfo.isPro && usageInfo.gatingEnabled !== false) {
      if (!usageInfo.authenticated) {
        setGateNotice('Please sign in to create a free custom practice set.');
        return;
      }
      // Pre-check only: the practice page records the set and enforces the daily
      // count & size limits server-side (so we must not record it here as well).
      try {
        const res = await fetch('/api/monetisation/usage?feature=practice_set');
        const data = await res.json();
        if (res.ok) setUsageInfo(data);
        if (res.ok && data.allowed === false) {
          setGateNotice(
            `You've used your ${data.limit ?? 1} free custom practice set(s) for today. Upgrade to Prelims Pass for unlimited sets of any length.`
          );
          return;
        }
      } catch {
        // The practice page re-checks the quota server-side.
      }
    }

    const p = new URLSearchParams();
    p.set('mode', mode);
    p.set('n', String(numQuestions));
    if (pattern === 'NEW') p.set('pattern', 'new');
    if (selectedSubjects.length > 0) p.set('subjects', selectedSubjects.join(','));
    if (selectedTopics.length > 0) p.set('topics', selectedTopics.join(','));
    if (exam !== 'ALL') p.set('exam', exam);
    if (years !== 'ALL') p.set('years', years);

    router.push(`/prelims/pyq/practice?${p.toString()}`);
  };

  if (!isOpen) return null;

  return (
    <div className="pq-root">
      <div className="pp-modal-bg" onClick={onClose}>
        <div className="pq-quiz-modal" onClick={e => e.stopPropagation()}>
        <div className="pq-qm-head">
          <div>
            <div className="pq-qm-badge"><Sparkles size={13} /> Custom Quiz Builder</div>
            <h2 className="pq-qm-title">Design Your Practice Test</h2>
            <p className="pq-qm-sub">Select up to 3 subjects, customize topics, and choose your test mode.</p>
          </div>
          <button className="pq-qm-close" onClick={onClose} aria-label="Close modal"><X size={18} /></button>
        </div>

        <div className="pq-qm-body">
          {/* Step 1: Subjects */}
          <div className="pq-qm-sec">
            <div className="pq-qm-sec-title">
              <span>1. Choose Subjects (Pick up to 3)</span>
              <span className="pq-qm-sec-meta">{selectedSubjects.length}/3 selected</span>
            </div>
            <div className="pq-qm-subs-grid">
              {subjectStats.map(s => {
                const isSelected = selectedSubjects.includes(s.name);
                const isExpanded = expandedSubject === s.name;
                const topics = subjectTopicsMap[s.name] || [];
                const activeTopicsCount = topics.filter(([t]) => selectedTopics.includes(t)).length;

                return (
                  <div key={s.name} className={`pq-qm-sub-card ${isSelected ? 'is-selected' : ''}`}>
                    <div className="pq-qm-sub-main" onClick={() => toggleSubject(s.name)}>
                      <div className="pq-qm-sub-check">
                        {isSelected && <Check size={13} />}
                      </div>
                      <div className="pq-qm-sub-info">
                        <b>{s.short}</b>
                        <small>{s.count} Qs{activeTopicsCount > 0 ? ` · ${activeTopicsCount} topics picked` : ''}</small>
                      </div>
                    </div>

                    {isSelected && topics.length > 0 && (
                      <button
                        className="pq-qm-sub-expand"
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedSubject(isExpanded ? null : s.name);
                        }}
                      >
                        {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      </button>
                    )}

                    {/* Subtopic Accordion */}
                    {isSelected && isExpanded && topics.length > 0 && (
                      <div className="pq-qm-topics-dropdown">
                        <div className="pq-qm-topics-actions">
                          <button onClick={() => selectAllTopicsForSubject(s.name)}>Select all</button>
                          <span>·</span>
                          <button onClick={() => clearTopicsForSubject(s.name)}>Clear</button>
                        </div>
                        <div className="pq-qm-topics-list">
                          {topics.map(([t, count]) => {
                            const isTopicActive = selectedTopics.includes(t);
                            return (
                              <label key={t} className="pq-qm-topic-item">
                                <input
                                  type="checkbox"
                                  checked={isTopicActive}
                                  onChange={() => toggleTopic(t)}
                                />
                                <span>{t}</span>
                                <small>({count})</small>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Step 2: Test Mode */}
          <div className="pq-qm-sec">
            <div className="pq-qm-sec-title">
              <span>2. Choose Practice Mode</span>
            </div>
            <div className="pq-qm-modes">
              <label
                className={`pq-qm-mode-card ${mode === 'practice' ? 'is-active' : ''}`}
                onClick={() => setMode('practice')}
              >
                <div className="pq-qm-mode-radio">
                  <div className={`pq-radio-dot ${mode === 'practice' ? 'is-on' : ''}`} />
                </div>
                <div className="pq-qm-mode-info">
                  <div className="pq-qm-mode-head">
                    <b>🟢 Practice Mode (Step-by-Step)</b>
                    <span className="pq-qm-mode-tag">Recommended for Learning</span>
                  </div>
                  <p>Immediate answer verification and full explanation after every question. Real-time palette updates.</p>
                </div>
              </label>

              <label
                className={`pq-qm-mode-card ${mode === 'exam' ? 'is-active' : ''}`}
                onClick={() => setMode('exam')}
              >
                <div className="pq-qm-mode-radio">
                  <div className={`pq-radio-dot ${mode === 'exam' ? 'is-on' : ''}`} />
                </div>
                <div className="pq-qm-mode-info">
                  <div className="pq-qm-mode-head">
                    <b>🔵 Exam Mode (Timed Simulation)</b>
                    <span className="pq-qm-mode-tag">Real Exam Feel</span>
                  </div>
                  <p>Strict UPSC simulation. Solutions and scoring analysis revealed only upon submitting the entire test.</p>
                </div>
              </label>
            </div>
          </div>

          {/* Step 3: Question Count & Filters */}
          <div className="pq-qm-sec">
            <div className="pq-qm-sec-title">
              <span>3. Question Count &amp; Filters</span>
            </div>
            <div className="pq-qm-controls-grid">
              <div>
                <label className="pq-qm-label">Questions</label>
                <div className="pq-qm-pills">
                  {PRESET_SIZES.map(sz => {
                    const maxFree = Number(usageInfo?.freeLimits?.freeMaxQuestionsPerSet ?? 10);
                    const lockedForFree =
                      usageInfo &&
                      !usageInfo.isPro &&
                      usageInfo.gatingEnabled !== false &&
                      sz > maxFree;
                    return (
                      <button
                        key={sz}
                        className={numQuestions === sz ? 'is-active' : ''}
                        onClick={() => {
                          if (lockedForFree) {
                            setGateNotice(
                              `Free practice sets include up to ${maxFree} questions. Unlock 20, 30 & 50 question sets with Prelims Pass.`
                            );
                            return;
                          }
                          setGateNotice(null);
                          setNumQuestions(sz);
                        }}
                      >
                        {lockedForFree && <Lock size={11} style={{ marginRight: 4 }} />}
                        {sz} Qs
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="pq-qm-label">Format / Pattern</label>
                <select value={pattern} onChange={e => setPattern(e.target.value)} className="pq-qm-select">
                  <option value="ALL">All Formats</option>
                  <option value="NEW">🔥 New Pattern (Pairs &amp; Stmts)</option>
                </select>
              </div>

              <div>
                <label className="pq-qm-label">Exam</label>
                <select value={exam} onChange={e => setExam(e.target.value)} className="pq-qm-select">
                  {EXAM_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>

              <div>
                <label className="pq-qm-label">Years</label>
                <select value={years} onChange={e => setYears(e.target.value)} className="pq-qm-select">
                  {YEAR_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>
            </div>
          </div>

          {gateNotice && (
            <div
              style={{
                marginTop: '14px',
                padding: '12px 16px',
                borderRadius: '12px',
                background: 'rgba(16, 185, 129, 0.1)',
                border: '1px solid rgba(16, 185, 129, 0.35)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '12px',
                flexWrap: 'wrap',
                fontSize: '13px',
              }}
            >
              <span>{gateNotice}</span>
              <Link
                href="/pricing"
                style={{
                  padding: '7px 14px',
                  borderRadius: '8px',
                  background: '#10b981',
                  color: '#042f2e',
                  fontWeight: 800,
                  textDecoration: 'none',
                  fontSize: '12.5px',
                }}
              >
                View Prelims Pass →
              </Link>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="pq-qm-foot">
          <div className="pq-qm-foot-stat">
            <b>{availableCount}</b> question{availableCount === 1 ? '' : 's'} available
            {pattern === 'NEW' && ' (New Pattern Pairs & Statements)'}
            {selectedSubjects.length > 0 && ` across ${selectedSubjects.length} subject${selectedSubjects.length === 1 ? '' : 's'}`}
          </div>
          <div className="pq-qm-foot-actions">
            <button className="pq-btn" onClick={onClose}>Cancel</button>
            <button
              className="pq-btn pq-btn-primary pq-qm-launch"
              disabled={availableCount === 0}
              onClick={handleLaunch}
            >
              Start {mode === 'practice' ? 'Practice' : 'Exam'} ({Math.min(numQuestions, availableCount)} Qs)
              <ArrowRight size={15} style={{ marginLeft: 6 }} />
            </button>
          </div>
        </div>
      </div>
    </div>
    </div>
  );
}
