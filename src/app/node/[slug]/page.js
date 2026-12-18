import prisma from '@/lib/prisma';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { unstable_cache } from 'next/cache';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';
import { CURATED_MAPPING_NODES } from '@/lib/static-mapping-data';
import { getNodeBridgeContextBySlug } from '@/lib/nodeBridge';
import { generateQuestionSlug } from '@/lib/pyqSlug';
import './node-detail.css';
import { safeJsonLd } from '@/lib/jsonLd';
import {
  buildNodeSeoTitle,
  isIssueJsonPopulated,
  isJsonPopulated,
  stripBoilerplateFromStem,
  stripHtml,
} from '@/lib/seo';
import FacultyByline from '@/components/FacultyByline';
import FreeSignupPromptCard from '@/components/FreeSignupPromptCard';
import { buildAuthorPersonRef } from '@/lib/authorEntity';

// 24-hour ISR Cache: Ensures search crawlers consume 0 DB/server compute after initial cache
export const revalidate = 86400;

const GENERIC_NODE_PHRASES = new Set([
  'india',
  'indian',
  'history',
  'system',
  'policy',
  'issues',
  'reforms',
  'impact',
  'outcomes',
  'overview',
  'structure',
  'functions',
  'ancient india',
  'medieval india',
  'modern india',
]);

function normalizePyqKey(q) {
  const stem = String(q?.stem || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  let opts = q?.options;
  if (typeof opts === 'string') {
    try {
      opts = JSON.parse(opts);
    } catch {
      opts = [opts];
    }
  }
  const optText = Array.isArray(opts)
    ? opts.map((o) => String(o?.text ?? o ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()).join('|')
    : '';
  return `${q?.examYear || ''}|${stem}::${optText}`;
}

function extractNodeSearchPhrases(rawTitle) {
  const head = String(rawTitle || '')
    .split(/\s*[—–:]\s*/)[0]
    .replace(/^the\s+/i, '')
    .trim();
  const candidates = [];
  const parenMatch = head.match(/\(([A-Z0-9]{3,})\)/);
  if (parenMatch && parenMatch[1]) {
    candidates.push(parenMatch[1].trim());
  }
  const withoutParens = head.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
  for (const part of withoutParens.split(/\s*[&,]\s*/)) {
    const p = part.replace(/^the\s+/i, '').trim();
    if (p.length >= 4 && !GENERIC_NODE_PHRASES.has(p.toLowerCase())) {
      candidates.push(p);
    }
  }
  return [...new Set(candidates)].slice(0, 2);
}

const findLinkedPyqsForNode = unstable_cache(
  async (title, mappedTopics = [], subject = null) => {
    const phrases = extractNodeSearchPhrases(title);
    const seenKeys = new Set();
    const collected = [];

    const addCandidate = (q) => {
      if (!q || !q.stem) return;
      const stemKey = normalizePyqKey(q) || q.id;
      if (seenKeys.has(stemKey)) return;
      seenKeys.add(stemKey);
      const cleanStem = stripBoilerplateFromStem(q.stem) || q.stem.replace(/\s+/g, ' ').trim();
      collected.push({
        id: q.id,
        slug: generateQuestionSlug(q),
        examName: q.examName || 'UPSC CSE Pre',
        examYear: q.examYear || '',
        srcSubject: q.srcSubject || subject || 'General Studies',
        shortStem: cleanStem.length > 135 ? `${cleanStem.slice(0, 135).trim()}…` : cleanStem,
      });
    };

    if (phrases.length > 0) {
      const entityMatches = await prisma.questionDraft.findMany({
        where: {
          status: 'PUBLISHED',
          contentStatus: { not: 'broken' },
          OR: phrases.map((p) => ({ stem: { contains: p, mode: 'insensitive' } })),
        },
        take: 10,
        orderBy: [{ examYear: 'desc' }, { questionNo: 'asc' }],
        select: {
          id: true,
          dedupHash: true,
          examName: true,
          examYear: true,
          questionNo: true,
          srcSubject: true,
          stem: true,
          options: true,
        },
      });
      for (const q of entityMatches) {
        if (collected.length >= 6) break;
        addCandidate(q);
      }
    }

    if (collected.length < 6 && Array.isArray(mappedTopics) && mappedTopics.length > 0) {
      const topicMatches = await prisma.questionDraft.findMany({
        where: {
          status: 'PUBLISHED',
          contentStatus: { not: 'broken' },
          srcTopic: { in: mappedTopics },
          ...(subject && subject !== 'ALL' ? { srcSubject: subject } : {}),
        },
        take: 10,
        orderBy: [{ examYear: 'desc' }, { questionNo: 'asc' }],
        select: {
          id: true,
          dedupHash: true,
          examName: true,
          examYear: true,
          questionNo: true,
          srcSubject: true,
          stem: true,
          options: true,
        },
      });
      for (const q of topicMatches) {
        if (collected.length >= 6) break;
        addCandidate(q);
      }
    }

    return collected;
  },
  ['node-linked-pyqs-v1'],
  { revalidate: 86400, tags: ['pyq-data'] }
);

function stripMarkdownPreview(md) {
  if (!md || typeof md !== 'string') return '';
  return md
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+>|]+\s*/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractQuickAnswer(noteData, fallbackSummary) {
  if (typeof noteData === 'string' && noteData.trim() && !noteData.trim().startsWith('{')) {
    const firstPara = noteData
      .split(/\n{2,}/)
      .map((b) => stripMarkdownPreview(b))
      .find((b) => b.length >= 40 && !/^\|/.test(b));
    const lead = firstPara || stripMarkdownPreview(noteData);
    if (lead) {
      if (lead.length <= 300) return lead;
      const cut = lead.slice(0, 300);
      const lastDot = cut.lastIndexOf('.');
      return lastDot > 120 ? cut.slice(0, lastDot + 1) : `${cut.trim()}…`;
    }
  }
  return fallbackSummary ? fallbackSummary.slice(0, 300) : '';
}

function renderStructuredNoteBlocks(noteData) {
  if (!isJsonPopulated(noteData)) return null;

  if (typeof noteData === 'string') {
    const trimmed = noteData.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        return renderStructuredNoteBlocks(JSON.parse(trimmed));
      } catch {
        // treat as plain string
      }
    }
    return (
      <div className="node-markdown-body">
        <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
          {trimmed}
        </ReactMarkdown>
      </div>
    );
  }

  if (Array.isArray(noteData)) {
    return (
      <ul style={{ margin: 0, paddingLeft: 20, fontSize: 14.5, lineHeight: 1.7, color: '#334155' }}>
        {noteData.map((item, idx) => (
          <li key={idx} style={{ marginBottom: 6 }}>
            {typeof item === 'string' ? item : JSON.stringify(item)}
          </li>
        ))}
      </ul>
    );
  }

  if (typeof noteData === 'object') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {Object.entries(noteData).map(([rawKey, val]) => {
          if (!isJsonPopulated(val)) return null;
          const label = rawKey
            .replace(/_/g, ' ')
            .replace(/\b\w/g, (c) => c.toUpperCase());

          return (
            <div
              key={rawKey}
              style={{
                background: '#ffffff',
                border: '1px solid #e2e8f0',
                borderRadius: 10,
                padding: '14px 16px',
              }}
            >
              <h3 style={{ margin: '0 0 8px 0', fontSize: 14, fontWeight: 700, color: '#0f172a' }}>
                {label}
              </h3>
              {typeof val === 'string' ? (
                <div style={{ whiteSpace: 'pre-line', fontSize: 14, lineHeight: 1.65, color: '#334155' }}>
                  {val}
                </div>
              ) : Array.isArray(val) ? (
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, lineHeight: 1.65, color: '#334155' }}>
                  {val.map((item, i) => (
                    <li key={i} style={{ marginBottom: 4 }}>
                      {typeof item === 'string' ? item : JSON.stringify(item)}
                    </li>
                  ))}
                </ul>
              ) : typeof val === 'object' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {Object.entries(val).map(([subKey, subVal]) => {
                    if (!isJsonPopulated(subVal)) return null;
                    const subLabel = subKey
                      .replace(/_/g, ' ')
                      .replace(/\b\w/g, (c) => c.toUpperCase());
                    return (
                      <div key={subKey} style={{ fontSize: 13.5, lineHeight: 1.6, color: '#334155' }}>
                        <strong style={{ color: '#0f172a' }}>{subLabel}:</strong>{' '}
                        {typeof subVal === 'string' ? subVal : JSON.stringify(subVal)}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    );
  }

  return null;
}

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const issue = await prisma.issue.findUnique({
    where: { slug },
    select: {
      title: true,
      domain: true,
      topic: true,
      cumulativeSummary: true,
      metadata: true,
      prelimsNote: true,
      mainsNote: true,
      nodeContent: { select: { prelimsNote: true, mainsNote: true } },
    }
  });
  if (!issue) {
    return {
      title: 'Node Not Found | UPSCGPT',
      robots: { index: false, follow: true },
    };
  }
  const hasJsonContent =
    isIssueJsonPopulated(issue) ||
    isJsonPopulated(issue.nodeContent?.prelimsNote) ||
    isJsonPopulated(issue.nodeContent?.mainsNote);
  const canonicalUrl = `https://www.upscgpt.in/node/${slug}`;
  const noteLead =
    typeof issue.nodeContent?.prelimsNote === 'string'
      ? stripMarkdownPreview(issue.nodeContent.prelimsNote).slice(0, 155)
      : typeof issue.prelimsNote === 'string'
        ? stripMarkdownPreview(issue.prelimsNote).slice(0, 155)
        : '';
  const cleanSummary = stripHtml(issue.cumulativeSummary || '').slice(0, 155) || noteLead;
  const seoTitle = buildNodeSeoTitle(issue.title);
  const description = cleanSummary
    ? `${cleanSummary} (${issue.domain} – ${issue.topic})`
    : `Complete UPSC Prelims & Mains notes, key facts, and solved PYQs for ${issue.title} (${issue.domain} - ${issue.topic}).`;
  return {
    title: seoTitle,
    description,
    robots: {
      index: hasJsonContent,
      follow: true,
    },
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title: `${seoTitle} | UPSCGPT`,
      description,
      url: canonicalUrl,
      siteName: 'UPSCGPT',
      type: 'article',
    },
  };
}

export default async function NodeDetailPage({ params }) {
  const { slug } = await params;
  
  const node = await prisma.issue.findUnique({
    where: { slug },
    include: {
      nodeContent: true,
    }
  });

  if (!node) notFound();

  const metadata = node.metadata || {};
  const themes = Array.isArray(metadata.keyThemes) ? metadata.keyThemes : [];
  const subtopics = Array.isArray(metadata.subtopics) ? metadata.subtopics : [];
  const examAngles = Array.isArray(metadata.examAngles) && metadata.examAngles.length > 0
    ? metadata.examAngles
    : (Array.isArray(metadata.pyqAngles) ? metadata.pyqAngles : []);
  const gsPapers = node.gsPapers || metadata.gsPaper || [];
  const prelimsPayload = isJsonPopulated(node.prelimsNote)
    ? node.prelimsNote
    : (isJsonPopulated(node.nodeContent?.prelimsNote) ? node.nodeContent.prelimsNote : null);
  const mainsPayload = isJsonPopulated(node.mainsNote)
    ? node.mainsNote
    : (isJsonPopulated(node.nodeContent?.mainsNote) ? node.nodeContent.mainsNote : null);
  const cleanSummary = stripHtml(node.cumulativeSummary || '');
  const { catalogNode, relatedNodes, mappedTopics } = getNodeBridgeContextBySlug(slug);
  const linkedPyqs = await findLinkedPyqsForNode(
    node.title,
    mappedTopics,
    catalogNode?.subject || null
  );

  const mappedPlaces = CURATED_MAPPING_NODES.filter(
    (m) => m.linkedIssueSlug === slug || m.linkedIssueSlug === node.slug
  );

  const nodeCanonicalUrl = `https://www.upscgpt.in/node/${node.slug}`;
  const authorRef = buildAuthorPersonRef();
  const nodeJsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'UPSCGPT',
          item: 'https://www.upscgpt.in',
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'UPSC Syllabus Hub',
          item: 'https://www.upscgpt.in/issues',
        },
        {
          '@type': 'ListItem',
          position: 3,
          name: node.title,
          item: nodeCanonicalUrl,
        },
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: buildNodeSeoTitle(node.title),
      description:
        cleanSummary.slice(0, 220) ||
        `UPSC Prelims & Mains study guide, key facts, and solved PYQs for ${node.title}.`,
      url: nodeCanonicalUrl,
      mainEntityOfPage: nodeCanonicalUrl,
      ...(node.lastUpdatedAt ? { dateModified: node.lastUpdatedAt.toISOString() } : {}),
      author: authorRef,
      reviewedBy: authorRef,
      publisher: {
        '@type': 'Organization',
        name: 'UPSCGPT',
        url: 'https://www.upscgpt.in',
      },
      about: {
        '@type': 'Thing',
        name: node.topic,
        description: node.domain,
      },
    },
  ];

  return (
    <div className="node-detail-page">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(nodeJsonLd) }}
      />
      <div className="node-detail-container">
        {/* Breadcrumbs */}
        <nav className="breadcrumb">
          <Link href="/search">Search</Link>
          <span className="separator">/</span>
          <span className="current">{node.domain}</span>
        </nav>

        <header className="node-header">
          <div className="node-meta-top">
            <span className="node-gs-badge">{gsPapers.join(', ') || 'GS General'}</span>
            <span className="node-type-label">{node.nodeType}</span>
          </div>
          <h1 className="node-title">{node.title}</h1>
          <p className="node-domain-subtitle">{node.domain} • {node.topic}</p>
          <FacultyByline compact style={{ marginBottom: '12px' }} />
          {extractQuickAnswer(prelimsPayload, cleanSummary) && (
            <div className="quick-snapshot-box">
              <div className="quick-snapshot-label">Prelims Quick Answer</div>
              <p className="quick-snapshot-text">{extractQuickAnswer(prelimsPayload, cleanSummary)}</p>
            </div>
          )}
        </header>

        <div className="node-content-grid">
          <div className="node-main-column">
            {cleanSummary && (
              <section className="node-section" style={{ background: '#f8fafc', borderRadius: 12, padding: 20, border: '1px solid #e2e8f0' }}>
                <h2 className="section-title" style={{ marginBottom: 10 }}>Executive Syllabus Overview</h2>
                <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.7, color: '#334155' }}>
                  {cleanSummary}
                </p>
                {metadata.importanceNote && (
                  <p style={{ margin: '10px 0 0 0', fontSize: 13.5, lineHeight: 1.6, color: '#475569', fontStyle: 'italic' }}>
                    <strong>UPSC Exam Lens:</strong> {metadata.importanceNote}
                  </p>
                )}
              </section>
            )}

            {themes.length > 0 && (
              <section className="node-section">
                <h2 className="section-title">Knowledge Themes</h2>
                <div className="theme-grid">
                  {themes.map((theme, i) => (
                    <div key={i} className="theme-card">
                      <span className="theme-dot"></span>
                      {theme}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {subtopics.length > 0 && (
              <section className="node-section">
                <h2 className="section-title">Structural Subtopics</h2>
                <ul className="subtopics-list">
                  {subtopics.map((topic, i) => (
                    <li key={i}>{topic}</li>
                  ))}
                </ul>
              </section>
            )}

            {prelimsPayload ? (
              <section className="node-section" style={{ background: '#f8fafc', borderRadius: 12, padding: 22, border: '1px solid #e2e8f0' }}>
                <h2 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#0f172a', marginBottom: 16 }}>
                  <span>🎯</span> High-Yield Prelims Focus Points
                </h2>
                {renderStructuredNoteBlocks(prelimsPayload)}
              </section>
            ) : null}

            {mainsPayload ? (
              <section className="node-section" style={{ background: '#f8fafc', borderRadius: 12, padding: 22, border: '1px solid #e2e8f0', marginTop: 20 }}>
                <h2 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#0f172a', marginBottom: 16 }}>
                  <span>📘</span> Mains Structural Analysis &amp; Dimensions
                </h2>
                {renderStructuredNoteBlocks(mainsPayload)}
              </section>
            ) : null}

            {!prelimsPayload && !mainsPayload && (
              <section className="node-section content-status">
                <h2 className="section-title">Study Material</h2>
                <div className="coming-soon-box">
                  <p>Detailed faculty-curated notes for <strong>{node.title}</strong> are being updated.</p>
                  <Link href={`/prelims/pyq?subject=${encodeURIComponent(catalogNode?.subject || 'ALL')}`} className="legacy-link">Practice Prelims PYQs →</Link>
                </div>
              </section>
            )}

            {examAngles.length > 0 && (
              <section className="node-section" style={{ marginTop: 20 }}>
                <h2 className="section-title">UPSC Mains &amp; Analytical Framings</h2>
                <ul className="subtopics-list">
                  {examAngles.map((angle, i) => (
                    <li key={i}>{angle}</li>
                  ))}
                </ul>
              </section>
            )}

            {(linkedPyqs.length > 0 || mappedTopics.length > 0) && (
              <section className="node-section" style={{ marginTop: 24 }}>
                <h2 className="section-title">Practice Linked UPSC Prelims PYQs</h2>
                {linkedPyqs.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: mappedTopics.length > 0 ? 14 : 0 }}>
                    {linkedPyqs.map((pq) => (
                      <Link
                        key={pq.id}
                        href={`/prelims/pyq/${pq.slug}`}
                        style={{
                          display: 'block',
                          padding: '12px 14px',
                          borderRadius: 10,
                          background: '#ffffff',
                          border: '1px solid #e2e8f0',
                          textDecoration: 'none',
                          color: '#0f172a',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
                          <span style={{ fontSize: 11.5, fontWeight: 700, color: '#1d4ed8' }}>
                            {pq.examName} {pq.examYear} · {pq.srcSubject}
                          </span>
                          <span style={{ fontSize: 11.5, fontWeight: 700, color: '#2563eb' }}>
                            Solve &amp; Read Explanation →
                          </span>
                        </div>
                        <div style={{ fontSize: 13.5, lineHeight: 1.5, color: '#334155' }}>
                          {pq.shortStem}
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
                {mappedTopics.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                    {mappedTopics.map((t) => (
                      <Link
                        key={t}
                        href={`/prelims/pyq?subject=${encodeURIComponent(catalogNode?.subject || 'ALL')}&topic=${encodeURIComponent(t)}`}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '8px 14px',
                          borderRadius: 8,
                          background: '#eff6ff',
                          border: '1px solid #bfdbfe',
                          color: '#1d4ed8',
                          fontSize: 13,
                          fontWeight: 700,
                          textDecoration: 'none',
                        }}
                      >
                        <span>Solved PYQs: {t} →</span>
                      </Link>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>

          <aside className="node-sidebar">
            <div className="sidebar-card">
              <h3>Intelligence Actions</h3>
              <div className="action-btns">
                <Link href={`/atlas?node=${node.slug}`} className="action-btn atlas">Open on Strategic Map</Link>
                <Link
                  href={`/mains/node/${node.slug}`}
                  rel="nofollow"
                  className="action-btn bookmark"
                  style={{ textAlign: 'center', textDecoration: 'none' }}
                >
                  Open Interactive Study Workspace
                </Link>
              </div>
            </div>

            <FreeSignupPromptCard
              compact
              triggerSource="node_seo_sidebar_cta"
              title={`Save "${node.title}" & practice linked PYQs`}
              subtitle="Bookmark notes, highlight key facts, and test yourself on topic-wise PYQs for free."
              ctaHref={`/mains/node/${node.slug}`}
            />

            {relatedNodes.length > 0 && (
              <div className="sidebar-card">
                <h3>🔗 Related Syllabus Nodes</h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {relatedNodes.map((rn) => (
                    <Link
                      key={rn.slug}
                      href={rn.url}
                      style={{
                        display: 'block',
                        padding: '10px 12px',
                        background: '#f8fafc',
                        border: '1px solid #e2e8f0',
                        borderRadius: 8,
                        fontSize: 12.5,
                        textDecoration: 'none',
                        color: '#1e293b',
                      }}
                    >
                      <div style={{ fontWeight: 700, color: '#0f172a' }}>{rn.title}</div>
                      <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                        {rn.subject} · {rn.module}
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {mappedPlaces.length > 0 && (
              <div className="sidebar-card">
                <h3>📍 Mapped GIS Places ({mappedPlaces.length})</h3>
                <p style={{ fontSize: 12, color: '#64748b', marginBottom: 10 }}>
                  Directly linked spatial features with coordinates and PYQ evidence.
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {mappedPlaces.map((p) => (
                    <Link
                      key={p.id}
                      href={`/atlas?node=${p.slug}`}
                      style={{
                        display: 'block',
                        padding: '10px 12px',
                        background: '#f8fafc',
                        border: '1px solid #e2e8f0',
                        borderRadius: 8,
                        fontSize: 12.5,
                        textDecoration: 'none',
                        color: '#1e293b',
                        transition: 'border-color 0.15s ease',
                      }}
                    >
                      <div style={{ fontWeight: 700, color: '#0f172a' }}>{p.place}</div>
                      <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                        {p.placeType} · {p.similarPYQ?.length || 0} PYQs
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            <div className="sidebar-card">
              <h3>Exam Metadata</h3>
              <div className="meta-stats">
                <div className="meta-stat">
                  <span className="label">Relevance</span>
                  <span className="value">{(metadata.examRelevance || 'High').replace(/=GEMINI\(.*\)/, 'High')}</span>
                </div>
                <div className="meta-stat">
                  <span className="label">PYQs</span>
                  <span className="value">{linkedPyqs.length || node.pyqLinks?.length || 0}</span>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
