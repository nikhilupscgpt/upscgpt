'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import {
  BookOpen,
  ArrowRight,
  Lock,
  Zap,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { normalizeKeywordsList } from '@/lib/pyqKeywords';
import ConceptStudyModal from './ConceptStudyModal';
import SimilarPyqModal from './SimilarPyqModal';
import SafeHtml from './SafeHtml';
import { getStructuredExplanation } from '@/lib/pyqExplanationHelper';
import { generateQuestionSlug } from '@/lib/pyqSlug';

function parseValueAdditionPoints(text) {
  if (!text || typeof text !== 'string') return [];
  const rawLines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const items = [];
  for (const line of rawLines) {
    if (line.includes(' • ')) {
      const parts = line.split(/\s*•\s*/).filter(Boolean);
      for (const p of parts) {
        const cleaned = p.replace(/^[•*\-\s]+/, '').trim();
        if (cleaned) items.push(cleaned);
      }
    } else {
      const cleaned = line.replace(/^[•*\-\s]+/, '').trim();
      if (cleaned) items.push(cleaned);
    }
  }
  return items;
}

function truncatePreview(text, maxLen = 52) {
  if (!text || typeof text !== 'string') return '';
  const clean = text.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen).trim()}…`;
}

const INITIAL_DRAWERS = {
  value: false,
  news: false,
  table: false,
  similar: false,
};

export default function PyqDeepDive({
  analysis: analysisProp,
  questionId,
  subject,
  topic,
  isAdmin = false,
  compactTabs = false, // kept in signature for caller compatibility
  deepDiveLocked = false,
  correctLabel = null,
}) {
  void compactTabs;

  // When the server withheld the deep-dive (deepDiveLocked), it is fetched on unlock below.
  // Keyed by question so a reused component instance never shows another question's deep-dive.
  const [unlocked, setUnlocked] = useState(null); // { qid, analysis }
  const unlockedAnalysis = unlocked && unlocked.qid === questionId ? unlocked.analysis : null;
  const analysis = analysisProp || unlockedAnalysis;

  const [activeKeywordIdx, setActiveKeywordIdx] = useState(null);
  const [openDrawers, setOpenDrawers] = useState(INITIAL_DRAWERS);
  const [modalConcept, setModalConcept] = useState(null);
  const [similarModalOpen, setSimilarModalOpen] = useState(false);
  const [currentSimilar, setCurrentSimilar] = useState(analysis?.similarPyq || null);

  useEffect(() => {
    setCurrentSimilar(analysis?.similarPyq || null);
  }, [analysis]);

  useEffect(() => {
    setActiveKeywordIdx(null);
    setOpenDrawers(INITIAL_DRAWERS);
  }, [questionId]);

  const [usageState, setUsageState] = useState({
    loading: true,
    allowed: true,
    isPro: false,
    authenticated: true,
    used: 0,
    limit: 5,
    gatingEnabled: true,
  });

  useEffect(() => {
    let cancelled = false;
    async function checkAndRecordDeepDive() {
      try {
        const res = await fetch('/api/monetisation/usage', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            feature: 'deep_dive',
            entityId: questionId || 'unknown_q',
            includeExplanation: Boolean(deepDiveLocked),
          }),
        });
        const data = await res.json().catch(() => ({}));
        const granted = res.ok && data.allowed === true;
        const denied = res.status === 403 || data.allowed === false;
        let unlockedData = null;
        if (granted && deepDiveLocked && typeof data.explanation === 'string') {
          unlockedData = getStructuredExplanation({ explanation: data.explanation, correctLabel }).analysis;
        }
        if (!cancelled) {
          setUnlocked({ qid: questionId, analysis: unlockedData });
          setUsageState({
            loading: false,
            // Fail closed: a withheld deep-dive stays locked unless the server granted it.
            allowed: granted || (!denied && !deepDiveLocked),
            isPro: Boolean(data.isPro),
            authenticated: Boolean(data.authenticated),
            used: Number(data.used || 0),
            limit: data.limit ?? null,
            gatingEnabled: data.gatingEnabled !== false,
          });
        }
      } catch {
        if (!cancelled) {
          setUsageState((prev) => ({ ...prev, loading: false, allowed: !deepDiveLocked }));
        }
      }
    }
    checkAndRecordDeepDive();
    return () => {
      cancelled = true;
    };
  }, [questionId, deepDiveLocked, correctLabel]);

  const isLocked = !usageState.loading && !usageState.allowed;

  const {
    keywords,
    optionBreakdown,
    statementBreakdown,
    valueAddition,
    inNews,
    visualSuggestion,
  } = analysis || {};

  const coreKeywords = useMemo(() => {
    if (!keywords || !keywords.length) return [];
    return normalizeKeywordsList(keywords);
  }, [keywords]);

  const hasKeywords = coreKeywords.length > 0;
  const hasStatements = Array.isArray(statementBreakdown) && statementBreakdown.length > 0;
  const hasOptions = Array.isArray(optionBreakdown) && optionBreakdown.length > 0;
  const hasValueAdd = Boolean(
    valueAddition && (typeof valueAddition !== 'string' || valueAddition.trim().length > 0) &&
    (!Array.isArray(valueAddition) || valueAddition.length > 0)
  );
  const hasNews = Boolean(inNews);
  const hasTable = Boolean(visualSuggestion && visualSuggestion.tableData);
  const hasSimilar = Boolean(currentSimilar || isAdmin);

  const availableDrawerKeys = useMemo(() => {
    const keys = [];
    if (hasValueAdd) keys.push('value');
    if (hasNews) keys.push('news');
    if (hasTable) keys.push('table');
    if (hasSimilar) keys.push('similar');
    return keys;
  }, [hasValueAdd, hasNews, hasTable, hasSimilar]);

  const allDrawersOpen =
    availableDrawerKeys.length > 0 &&
    availableDrawerKeys.every((key) => Boolean(openDrawers[key]));

  const toggleAllDrawers = () => {
    const nextState = !allDrawersOpen;
    setOpenDrawers({
      value: hasValueAdd ? nextState : false,
      news: hasNews ? nextState : false,
      table: hasTable ? nextState : false,
      similar: hasSimilar ? nextState : false,
    });
  };

  // Locked server-side: render the shell (header + upsell) without any deep-dive data.
  if (!analysis && !(deepDiveLocked && (usageState.loading || isLocked))) return null;

  const selectedKw =
    activeKeywordIdx !== null && coreKeywords[activeKeywordIdx]
      ? coreKeywords[activeKeywordIdx]
      : null;

  const showQuotaPill =
    !usageState.loading &&
    !usageState.isPro &&
    usageState.gatingEnabled &&
    usageState.limit != null;

  const valuePreview = (() => {
    if (!valueAddition) return '';
    if (typeof valueAddition === 'string') {
      const pts = parseValueAdditionPoints(valueAddition);
      if (pts.length > 1) return `${pts.length} key points`;
      return truncatePreview(valueAddition, 48) || 'Revision notes';
    }
    if (Array.isArray(valueAddition)) {
      const firstTitle = valueAddition[0]?.title || valueAddition[0]?.heading;
      if (valueAddition.length > 1) return `${valueAddition.length} revision notes`;
      return truncatePreview(firstTitle || 'Revision notes', 48);
    }
    return 'Revision notes';
  })();

  const newsPreview = (() => {
    if (!inNews) return '';
    if (typeof inNews === 'string') return truncatePreview(inNews, 48);
    if (inNews.source && inNews.date) return `${inNews.source} · ${inNews.date}`;
    if (inNews.source) return inNews.source;
    return truncatePreview(inNews.headline || 'Current affairs context', 48);
  })();

  const tableRowsCount = Array.isArray(visualSuggestion?.tableData?.rows)
    ? visualSuggestion.tableData.rows.length
    : 0;
  const tablePreview = tableRowsCount > 0 ? `${tableRowsCount} rows` : 'Summary matrix';

  const similarPreview = currentSimilar
    ? `${currentSimilar.examName || 'UPSC'} ${currentSimilar.examYear || ''}`.trim()
    : 'Attach related PYQ';

  return (
    <div className="pq-deepdive pq-hm-dd">
      {/* Quiet Quota Utility Row (when free limit is active, or when locked without keywords) */}
      {showQuotaPill && (!hasKeywords || isLocked) && (
        <div className="pq-hm-utility-row">
          <Link href="/pricing" className={`pq-hm-quota-pill ${isLocked ? 'is-locked' : ''}`}>
            {usageState.used}/{usageState.limit} free today · Upgrade
          </Link>
        </div>
      )}

      {/* 1. KEY CONCEPTS (FIRST) */}
      {hasKeywords && (
        <div className="pq-hm-section">
          <div className="pq-hm-label-row">
            <span className="pq-hm-label">Key concepts</span>
            <div className="pq-hm-label-right">
              <span className="pq-hm-hint">Tap a term for notes</span>
              {showQuotaPill && !isLocked && (
                <Link href="/pricing" className="pq-hm-quota-pill">
                  {usageState.used}/{usageState.limit} free today · Upgrade
                </Link>
              )}
            </div>
          </div>

          <div className="pq-hm-kw-list">
            {coreKeywords.map((kw, i) => {
              const isSelected = activeKeywordIdx === i;
              return (
                <button
                  key={kw.slug || i}
                  type="button"
                  aria-expanded={isSelected}
                  onClick={() => setActiveKeywordIdx((prev) => (prev === i ? null : i))}
                  className={`pq-hm-kw-pill ${isSelected ? 'is-active' : ''}`}
                  title={`View concept note for ${kw.term}`}
                >
                  <span>{kw.term}</span>
                  {isSelected ? (
                    <ChevronUp size={13} className="pq-hm-kw-chev" />
                  ) : (
                    <ChevronDown size={13} className="pq-hm-kw-chev" />
                  )}
                </button>
              );
            })}
          </div>

          {selectedKw && (
            <div className="pq-hm-concept-note">
              <div className="pq-hm-concept-head">
                <strong className="pq-hm-concept-title">{selectedKw.term}</strong>
                <button
                  type="button"
                  className="pq-hm-concept-link"
                  onClick={() =>
                    setModalConcept({
                      ...selectedKw,
                      subject: subject || analysis?.srcSubject,
                      topic: topic || analysis?.srcTopic,
                    })
                  }
                >
                  <BookOpen size={13} />
                  <span>Study Concept &amp; Associated PYQs →</span>
                </button>
              </div>
              <p className="pq-hm-concept-body">
                {selectedKw.shortNote ||
                  `Core UPSC Prelims concept tested in this question. Open Concept Study to review notes and linked PYQs.`}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Paywall Gate when Daily Free Allowance is Reached */}
      {isLocked ? (
        <div className="pq-hm-paywall">
          <div className="pq-hm-paywall-icon">
            <Lock size={19} />
          </div>
          <h4 className="pq-hm-paywall-title">
            {usageState.authenticated
              ? `Daily Free Limit Reached (${usageState.used}/${usageState.limit} Solutions Used Today)`
              : `Visitor Limit Reached (${usageState.used}/${usageState.limit} Free Solutions Used)`}
          </h4>
          <p className="pq-hm-paywall-desc">
            {usageState.authenticated
              ? 'Your free daily quota resets at midnight IST. Unlock unlimited statement breakdowns, option elimination notes, value-addition facts, and custom practice with the Prelims Pass.'
              : 'Create a free account to unlock more daily detailed solutions, or get the Prelims Pass for unlimited access till Prelims 2027.'}
          </p>
          <div className="pq-hm-paywall-actions">
            {!usageState.authenticated && (
              <Link href="/login" className="pq-hm-paywall-btn-sec">
                Sign In for Free Quota
              </Link>
            )}
            <Link href="/pricing" className="pq-hm-paywall-btn-pri">
              <Zap size={15} /> Unlock Unlimited with Prelims Pass →
            </Link>
          </div>
        </div>
      ) : (
        <>
          {/* 2. STATEMENT BY STATEMENT (SECOND) */}
          {hasStatements && (
            <div className="pq-hm-section">
              <div className="pq-hm-label-row">
                <span className="pq-hm-label">Statement by statement</span>
              </div>
              <div className="pq-hm-stmt-list">
                {statementBreakdown.map((stmt, i) => {
                  const verdictRaw = String(stmt.verdict || '').toLowerCase();
                  const isCorrect =
                    (verdictRaw.includes('correct') || verdictRaw.includes('true')) &&
                    !verdictRaw.includes('incorrect') &&
                    !verdictRaw.includes('false');
                  const stmtNum = stmt.statementNo != null ? stmt.statementNo : i + 1;
                  const verdictLabel = stmt.verdict || (isCorrect ? 'True' : 'False');

                  return (
                    <div key={i} className="pq-hm-stmt-row">
                      <span
                        className={`pq-hm-glyph ${isCorrect ? 'is-ok' : 'is-bad'}`}
                        aria-label={verdictLabel}
                      >
                        {isCorrect ? '✓' : '✕'}
                      </span>
                      <div className="pq-hm-row-content">
                        <div className="pq-hm-row-head">
                          <span className="pq-hm-row-title">
                            Statement {stmtNum} · {verdictLabel}
                          </span>
                          {stmt.reference && (
                            <span className="pq-hm-ref">{stmt.reference}</span>
                          )}
                        </div>
                        {stmt.text && <p className="pq-hm-row-quote">{stmt.text}</p>}
                        {stmt.explanation && <p className="pq-hm-row-exp">{stmt.explanation}</p>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3. ELIMINATING THE OPTIONS (THIRD — rendered independently even when statements exist) */}
          {hasOptions && (
            <div className="pq-hm-section">
              <div className="pq-hm-label-row">
                <span className="pq-hm-label">Eliminating the options</span>
              </div>
              <div className="pq-hm-opt-list">
                {optionBreakdown.map((opt, i) => {
                  const verdictRaw = String(opt.verdict || '').toLowerCase();
                  const isCorrect =
                    (verdictRaw.includes('correct') || verdictRaw.includes('true')) &&
                    !verdictRaw.includes('incorrect') &&
                    !verdictRaw.includes('false');
                  const labelStr = String(opt.label || i + 1).toLowerCase();

                  return (
                    <div
                      key={i}
                      className={`pq-hm-opt-row ${isCorrect ? 'is-correct' : ''}`}
                    >
                      <span
                        className={`pq-hm-glyph ${isCorrect ? 'is-ok' : 'is-bad'}`}
                        aria-label={opt.verdict || (isCorrect ? 'Correct' : 'Eliminated')}
                      >
                        {isCorrect ? '✓' : '✕'}
                      </span>
                      <div className="pq-hm-row-content">
                        <div className="pq-hm-row-head">
                          <span className="pq-hm-row-title">
                            <span className="pq-hm-opt-key">({labelStr})</span>
                            {opt.text ? ` ${opt.text}` : ` · ${opt.verdict || (isCorrect ? 'Correct' : 'Eliminated')}`}
                          </span>
                          {opt.reference && (
                            <span className="pq-hm-ref">{opt.reference}</span>
                          )}
                        </div>
                        {opt.explanation && <p className="pq-hm-row-exp">{opt.explanation}</p>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 4. GO FURTHER (PROGRESSIVE DISCLOSURE DRAWERS — COLLAPSED BY DEFAULT) */}
          {availableDrawerKeys.length > 0 && (
            <div className="pq-hm-section pq-hm-further">
              <div className="pq-hm-further-head">
                <span className="pq-hm-label">Go further</span>
                {availableDrawerKeys.length > 1 && (
                  <button
                    type="button"
                    className="pq-hm-expand-all"
                    aria-expanded={allDrawersOpen}
                    onClick={toggleAllDrawers}
                  >
                    {allDrawersOpen ? 'Collapse all' : 'Expand all'}
                  </button>
                )}
              </div>

              <div className="pq-hm-drawers">
                {/* Drawer A: Notes worth remembering (valueAddition) */}
                {hasValueAdd && (
                  <details
                    className="pq-hm-drawer"
                    open={openDrawers.value}
                    onToggle={(e) => {
                      const next = e.currentTarget.open;
                      setOpenDrawers((prev) => (prev.value === next ? prev : { ...prev, value: next }));
                    }}
                  >
                    <summary className="pq-hm-drawer-summary">
                      <span className="pq-hm-drawer-title">Notes worth remembering</span>
                      <span className="pq-hm-drawer-preview">{valuePreview}</span>
                      <span className="pq-hm-drawer-chev" aria-hidden="true" />
                    </summary>
                    <div className="pq-hm-drawer-body">
                      <div className="pq-hm-margin-note is-amber">
                        {typeof valueAddition === 'string' ? (() => {
                          const points = parseValueAdditionPoints(valueAddition);
                          if (points.length <= 1) {
                            return <div className="pq-hm-va-plain">{valueAddition}</div>;
                          }
                          return (
                            <ul className="pq-hm-va-list">
                              {points.map((pt, idx) => {
                                const colonIdx = pt.indexOf(':');
                                const hasHeading = colonIdx > 0 && colonIdx < 80;
                                const heading = hasHeading ? pt.substring(0, colonIdx).trim() : null;
                                const body = hasHeading ? pt.substring(colonIdx + 1).trim() : pt;
                                return (
                                  <li key={idx}>
                                    {hasHeading ? (
                                      <>
                                        <strong>{heading}: </strong>
                                        <span>{body}</span>
                                      </>
                                    ) : (
                                      <span>{body}</span>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                          );
                        })() : Array.isArray(valueAddition) ? (
                          <div className="pq-hm-va-blocks">
                            {valueAddition.map((card, i) => {
                              if (typeof card === 'string') {
                                return (
                                  <p key={i} className="pq-hm-va-desc">
                                    {card}
                                  </p>
                                );
                              }
                              const title = card?.title || card?.heading;
                              const tag = card?.tag;
                              const bullets = card?.bullets || card?.points || card?.items;
                              const sections = card?.sections;

                              return (
                                <div key={i} className="pq-hm-va-block">
                                  {(title || tag) && (
                                    <div className="pq-hm-va-block-head">
                                      {title && <span className="pq-hm-va-block-title">{title}</span>}
                                      {tag && <span className="pq-hm-va-tag">{tag}</span>}
                                    </div>
                                  )}
                                  {card?.description && <p className="pq-hm-va-desc">{card.description}</p>}
                                  {Array.isArray(bullets) && bullets.length > 0 && (
                                    <ul className="pq-hm-va-list">
                                      {bullets.map((b, k) => (
                                        <li key={k}>{typeof b === 'string' ? b : JSON.stringify(b)}</li>
                                      ))}
                                    </ul>
                                  )}
                                  {Array.isArray(sections) &&
                                    sections.map((sec, j) => (
                                      <div key={j} className="pq-hm-va-subblock">
                                        {(sec.heading || sec.title) && (
                                          <div className="pq-hm-va-subtitle">{sec.heading || sec.title}</div>
                                        )}
                                        <ul className="pq-hm-va-list">
                                          {(sec.points || sec.bullets || []).map((pt, k) => (
                                            <SafeHtml
                                              as="li"
                                              key={k}
                                              html={typeof pt === 'string' ? pt : JSON.stringify(pt)}
                                            />
                                          ))}
                                        </ul>
                                      </div>
                                    ))}
                                </div>
                              );
                            })}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </details>
                )}

                {/* Drawer B: In the news (inNews) */}
                {hasNews && (
                  <details
                    className="pq-hm-drawer"
                    open={openDrawers.news}
                    onToggle={(e) => {
                      const next = e.currentTarget.open;
                      setOpenDrawers((prev) => (prev.news === next ? prev : { ...prev, news: next }));
                    }}
                  >
                    <summary className="pq-hm-drawer-summary">
                      <span className="pq-hm-drawer-title">In the news</span>
                      <span className="pq-hm-drawer-preview">{newsPreview}</span>
                      <span className="pq-hm-drawer-chev" aria-hidden="true" />
                    </summary>
                    <div className="pq-hm-drawer-body">
                      <div className="pq-hm-margin-note is-blue">
                        <div className="pq-hm-news-meta">
                          <span>
                            {inNews.source
                              ? `${inNews.source}${inNews.date ? ` · ${inNews.date}` : ''}`
                              : 'Current Affairs Linkage'}
                          </span>
                          {inNews.subheadline && (
                            <span className="pq-hm-news-sub">{inNews.subheadline}</span>
                          )}
                        </div>
                        {(inNews.headline || typeof inNews === 'string') && (
                          <div className="pq-hm-news-headline">
                            {inNews.headline || (typeof inNews === 'string' ? inNews : '')}
                          </div>
                        )}
                        {(inNews.relevance || inNews.context) && (
                          <p className="pq-hm-news-context">{inNews.relevance || inNews.context}</p>
                        )}
                        {Array.isArray(inNews.relatedArticles) && inNews.relatedArticles.length > 0 && (
                          <div className="pq-hm-news-related">
                            <span className="pq-hm-news-rel-label">Exam connections:</span>
                            <ul className="pq-hm-va-list">
                              {inNews.relatedArticles.map((art, i) => (
                                <li key={i}>{art}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    </div>
                  </details>
                )}

                {/* Drawer C: Comparison table (visualSuggestion) */}
                {hasTable && (
                  <details
                    className="pq-hm-drawer"
                    open={openDrawers.table}
                    onToggle={(e) => {
                      const next = e.currentTarget.open;
                      setOpenDrawers((prev) => (prev.table === next ? prev : { ...prev, table: next }));
                    }}
                  >
                    <summary className="pq-hm-drawer-summary">
                      <span className="pq-hm-drawer-title">
                        {visualSuggestion.title || 'Comparison table'}
                      </span>
                      <span className="pq-hm-drawer-preview">{tablePreview}</span>
                      <span className="pq-hm-drawer-chev" aria-hidden="true" />
                    </summary>
                    <div className="pq-hm-drawer-body">
                      <div
                        className="pq-visual-table-card"
                        tabIndex={0}
                        role="region"
                        aria-label={visualSuggestion.title || 'Comparison table'}
                      >
                        {visualSuggestion.tableData && Array.isArray(visualSuggestion.tableData.headers) && (
                          <table
                            className="pq-visual-table"
                            style={visualSuggestion.tableData.headers.reduce((acc, h, idx) => {
                              acc[`--label-${idx + 1}`] = `"${String(h || '').replace(/"/g, '\\"')}"`;
                              return acc;
                            }, {})}
                          >
                            <thead>
                              <tr>
                                {visualSuggestion.tableData.headers.map((h, hIdx) => (
                                  <th key={hIdx}>{h}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {Array.isArray(visualSuggestion.tableData.rows) &&
                                visualSuggestion.tableData.rows.map((row, rIdx) => (
                                  <tr key={rIdx}>
                                    {Array.isArray(row) &&
                                      row.map((cell, cIdx) => {
                                        const textVal = typeof cell === 'string' ? cell : JSON.stringify(cell);
                                        if (cIdx === 0) {
                                          return (
                                            <th key={cIdx} scope="row" className="pq-table-col-entity">
                                              {textVal}
                                            </th>
                                          );
                                        }
                                        return <td key={cIdx}>{textVal}</td>;
                                      })}
                                  </tr>
                                ))}
                            </tbody>
                          </table>
                        )}

                        {visualSuggestion.caption && (
                          <p className="pq-visual-table-caption">{visualSuggestion.caption}</p>
                        )}
                      </div>
                    </div>
                  </details>
                )}

                {/* Drawer D: Similar PYQ (currentSimilar / isAdmin) */}
                {hasSimilar && (
                  <details
                    className="pq-hm-drawer"
                    open={openDrawers.similar}
                    onToggle={(e) => {
                      const next = e.currentTarget.open;
                      setOpenDrawers((prev) => (prev.similar === next ? prev : { ...prev, similar: next }));
                    }}
                  >
                    <summary className="pq-hm-drawer-summary">
                      <span className="pq-hm-drawer-title">Similar PYQ</span>
                      <span className="pq-hm-drawer-preview">{similarPreview}</span>
                      <span className="pq-hm-drawer-chev" aria-hidden="true" />
                    </summary>
                    <div className="pq-hm-drawer-body">
                      {isAdmin && (
                        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
                          <button
                            type="button"
                            onClick={() => setSimilarModalOpen(true)}
                            className="pq-hm-curate-btn"
                          >
                            Edit / Curate Family
                          </button>
                        </div>
                      )}

                      {currentSimilar ? (
                        <div className="pq-hm-similar-box">
                          <div className="pq-hm-similar-meta">
                            <span className="pq-hm-similar-exam">
                              {currentSimilar.examName || 'UPSC CSE Pre'} {currentSimilar.examYear || ''}
                            </span>
                            {currentSimilar.srcTopic && (
                              <span className="pq-hm-similar-topic">{currentSimilar.srcTopic}</span>
                            )}
                            <span className={`pq-hm-similar-verify ${currentSimilar.isVerified ? 'is-ver' : ''}`}>
                              {currentSimilar.isVerified ? 'Faculty Verified' : 'Suggested Match'}
                            </span>
                          </div>
                          <p className="pq-hm-similar-stem">
                            {currentSimilar.stem || (typeof currentSimilar === 'string' ? currentSimilar : '')}
                          </p>
                          {currentSimilar.keyTakeaway && (
                            <p className="pq-hm-similar-takeaway">
                              Pattern insight: {currentSimilar.keyTakeaway}
                            </p>
                          )}
                          {currentSimilar.targetId && (() => {
                            const similarSlug = currentSimilar.stem
                              ? generateQuestionSlug({
                                  examName: currentSimilar.examName || 'UPSC CSE Pre',
                                  examYear: currentSimilar.examYear || '',
                                  stem: currentSimilar.stem,
                                  dedupHash: currentSimilar.dedupHash || currentSimilar.targetId,
                                  id: currentSimilar.targetId,
                                })
                              : encodeURIComponent(currentSimilar.targetId);
                            return (
                              <Link
                                href={`/prelims/pyq/${similarSlug}`}
                                className="pq-hm-similar-link"
                              >
                                <span>Attempt this Question on Portal</span>
                                <ArrowRight size={14} />
                              </Link>
                            );
                          })()}
                        </div>
                      ) : (
                        isAdmin && (
                          <div
                            onClick={() => setSimilarModalOpen(true)}
                            className="pq-hm-similar-empty"
                          >
                            No similar PYQ attached yet. Click to suggest &amp; attach a predecessor question.
                          </div>
                        )
                      )}
                    </div>
                  </details>
                )}
              </div>
            </div>
          )}
        </>
      )}

      <ConceptStudyModal
        isOpen={Boolean(modalConcept)}
        onClose={() => setModalConcept(null)}
        initialConcept={modalConcept}
        isAdmin={isAdmin}
      />

      <SimilarPyqModal
        isOpen={similarModalOpen}
        onClose={() => setSimilarModalOpen(false)}
        questionId={questionId}
        currentSimilarPyq={currentSimilar}
        onSuccess={(updated) => setCurrentSimilar(updated)}
      />
    </div>
  );
}
