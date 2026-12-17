import { notFound, permanentRedirect } from 'next/navigation';
import { unstable_cache } from 'next/cache';
import prisma from '@/lib/prisma';
import StandaloneQuestionClient from './StandaloneQuestionClient';
import { generateQuestionSlug, extractQuestionIdFromSlug } from '@/lib/pyqSlug';
import {
  buildPyqSeoTitle,
  buildPyqMetaDescription,
  buildPyqSchemaTeaser,
  extractCoreSubjectEntity,
  stripBoilerplateFromStem,
  isQuestionPopulated,
  isJsonPopulated,
} from '@/lib/seo';
import { resolveSyllabusNodesForQuestion } from '@/lib/nodeBridge';
import { safeJsonLd } from '@/lib/jsonLd';
import { applyDeepDiveGate } from '@/lib/tier-gate';
import FacultyByline from '@/components/FacultyByline';
import {
  buildAuthorPersonRef,
  extractStandardReferenceBlock,
  sanitizeSeoHeadline,
} from '@/lib/authorEntity';

// 24-hour ISR Cache: Ensures search crawlers consume 0 DB/server compute after initial cache
export const revalidate = 86400;

function normalizeText(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeOptionsKey(options) {
  let opts = options;
  if (typeof opts === 'string') {
    try {
      opts = JSON.parse(opts);
    } catch {
      return normalizeText(opts);
    }
  }
  if (Array.isArray(opts)) {
    return opts.map((o) => normalizeText(o?.text ?? o)).join('|');
  }
  return '';
}

function normalizeQuestionKey(q) {
  const stem = normalizeText(q?.stem);
  if (!stem) return '';
  return `${stem}::${normalizeOptionsKey(q?.options)}`;
}

const findQuestion = unstable_cache(
  async (decodedId) => {
    const targetId = extractQuestionIdFromSlug(decodedId);

    // 1. Check QuestionDraft first (master admin-curated PYQ table with latest explanations)
    const draft = await prisma.questionDraft.findFirst({
      where: {
        OR: [
          { dedupHash: targetId },
          { id: targetId },
          { dedupHash: decodedId },
          { id: decodedId }
        ]
      }
    });

    if (draft) {
      return { ...draft, _source: 'draft' };
    }

    // 2. Fallback to published Question table
    const published = await prisma.question.findFirst({
      where: {
        OR: [
          { dedupHash: targetId },
          { id: targetId },
          { dedupHash: decodedId },
          { id: decodedId }
        ]
      },
      include: { subject: true, topic: true }
    });

    if (published) {
      const targetKey = normalizeQuestionKey(published);
      const targetFullStem = normalizeText(published.stem);
      if (targetKey) {
        const candidates = await prisma.questionDraft.findMany({
          where: {
            ...(published.examYear ? { examYear: published.examYear } : {}),
            contentStatus: { not: 'broken' },
          },
          select: {
            id: true,
            dedupHash: true,
            examName: true,
            examYear: true,
            stem: true,
            options: true,
            explanation: true,
            explanationJson: true,
          },
        });

        let matching = candidates.filter(
          (d) => normalizeQuestionKey(d) === targetKey
        );

        // Fallback only when stem itself is distinctive (>= 75 chars) and unique in that year
        if (matching.length === 0 && targetFullStem.length >= 75) {
          const stemOnly = candidates.filter(
            (d) => normalizeText(d.stem) === targetFullStem
          );
          if (stemOnly.length === 1) {
            matching = stemOnly;
          }
        }

        if (matching.length > 0) {
          matching.sort((a, b) => {
            const aJson = a.explanationJson != null ? 1 : 0;
            const bJson = b.explanationJson != null ? 1 : 0;
            if (bJson !== aJson) return bJson - aJson;
            return (b.explanation || '').length - (a.explanation || '').length;
          });
          const fullDraft = await prisma.questionDraft.findUnique({
            where: { id: matching[0].id },
          });
          if (fullDraft) {
            return { ...fullDraft, _source: 'draft-matched-from-question' };
          }
        }
      }

      return {
        ...published,
        srcSubject: published.subject?.name,
        srcTopic: published.topic?.name,
        _source: 'question-only',
      };
    }

    return null;
  },
  ['pyq-find-question-v2'],
  { revalidate: 86400, tags: ['pyq-data'] }
);

const findRelatedQuestions = unstable_cache(
  async (qId, srcTopic, srcSubject) => {
    return prisma.questionDraft.findMany({
      where: {
        id: { not: qId },
        contentStatus: { not: 'broken' },
        ...(srcTopic ? { srcTopic } : srcSubject ? { srcSubject } : {}),
      },
      take: 6,
      orderBy: [{ examYear: 'desc' }, { questionNo: 'asc' }],
      select: {
        id: true,
        dedupHash: true,
        examName: true,
        examYear: true,
        questionNo: true,
        srcSubject: true,
        srcTopic: true,
        stem: true,
        correctLabel: true,
      },
    });
  },
  ['pyq-related-questions'],
  { revalidate: 86400, tags: ['pyq-data'] }
);

export async function generateMetadata({ params }) {
  const { id } = await params;
  const decodedId = decodeURIComponent(id);

  const q = await findQuestion(decodedId);

  if (!q) {
    return {
      title: 'Question Not Found | UPSCGPT',
      robots: { index: false, follow: true },
    };
  }

  const hasValidContent = isQuestionPopulated(q);
  const hasExplanation =
    isJsonPopulated(q.explanationJson) || isJsonPopulated(q.explanation);
  const shouldIndex =
    hasValidContent && (q._source !== 'question-only' || hasExplanation);
  const canonicalSlug = generateQuestionSlug(q);
  if (decodedId !== canonicalSlug) {
    permanentRedirect(`/prelims/pyq/${canonicalSlug}`);
  }
  const canonicalUrl = `https://www.upscgpt.in/prelims/pyq/${canonicalSlug}`;
  const ogImageUrl = `https://www.upscgpt.in/api/og/pyq/${canonicalSlug}`;
  const examLabel = `${q.examName || 'UPSC Prelims'} ${q.examYear || ''}`.trim();
  const coreEntity = extractCoreSubjectEntity(q);
  const syllabusNodes = resolveSyllabusNodesForQuestion(q, 3);

  const title = buildPyqSeoTitle(q);
  const description = buildPyqMetaDescription(q);

  return {
    title,
    description,
    robots: {
      index: shouldIndex,
      follow: true,
    },
    keywords: [
      coreEntity,
      examLabel,
      q.srcSubject || 'UPSC Prelims',
      q.srcTopic || 'PYQ',
      ...syllabusNodes.map(n => n.title),
      `${examLabel} Solved Question`,
      'UPSC Prelims PYQ with Explanation',
    ].filter(Boolean),
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title,
      description,
      type: 'article',
      url: canonicalUrl,
      siteName: 'UPSCGPT',
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: `${title} - UPSCGPT Question Card`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogImageUrl],
    }
  };
}

export default async function StandaloneQuestionPage({ params }) {
  const { id } = await params;
  const decodedId = decodeURIComponent(id);

  const q = await findQuestion(decodedId);

  if (!q) {
    notFound();
  }

  const canonicalSlug = generateQuestionSlug(q);

  // Automatically permanent-redirect raw IDs, old hashes, or matched Question shadow URLs to the canonical slug
  if (decodedId !== canonicalSlug) {
    permanentRedirect(`/prelims/pyq/${canonicalSlug}`);
  }

  const canonicalUrl = `https://www.upscgpt.in/prelims/pyq/${canonicalSlug}`;

  // Fetch up to 6 related questions in the same Topic/Subject for internal crawl spidering (cached 24h)
  const relatedRaw = await findRelatedQuestions(q.id, q.srcTopic || null, q.srcSubject || null);

  const relatedQuestions = relatedRaw.map(rq => ({
    id: rq.id,
    slug: generateQuestionSlug(rq),
    examName: rq.examName || 'UPSC CSE Pre',
    examYear: rq.examYear || '',
    srcSubject: rq.srcSubject || q.srcSubject || 'General',
    srcTopic: rq.srcTopic || q.srcTopic || 'General',
    shortStem: (stripBoilerplateFromStem(rq.stem || '') || (rq.stem || '').replace(/\s+/g, ' ').trim()).slice(0, 140),
  }));

  // Parse options
  let opts = [];
  if (typeof q.options === 'string') {
    try { opts = JSON.parse(q.options); } catch (e) { opts = []; }
  } else if (Array.isArray(q.options)) {
    opts = q.options;
  }

  // Resolve corresponding static /node/[slug] syllabus pages for high-impact internal linking
  const syllabusNodes = resolveSyllabusNodesForQuestion(q, 3);
  const primaryNode = syllabusNodes[0] || null;
  const coreEntity = sanitizeSeoHeadline(extractCoreSubjectEntity(q));
  const cleanQuestionHeading = sanitizeSeoHeadline(
    `${coreEntity}: ${stripBoilerplateFromStem(q.stem || '') || (q.stem || '').replace(/\s+/g, ' ').trim()}`
  ).slice(0, 160);
  const standardRef = extractStandardReferenceBlock(q);
  const authorPersonRef = buildAuthorPersonRef();

  // Truncated teaser for QAPage schema to prevent zero-click SERP answer leakage
  const schemaAnswerTeaser = buildPyqSchemaTeaser(q, canonicalUrl);

  // Schema.org QAPage + BreadcrumbList Structured Data for Google Rich Snippets & GEO AI Search engines
  const jsonLd = [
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
          name: 'UPSC Prelims PYQ Explorer',
          item: 'https://www.upscgpt.in/prelims/pyq',
        },
        ...(primaryNode
          ? [
              {
                '@type': 'ListItem',
                position: 3,
                name: primaryNode.title,
                item: `https://www.upscgpt.in/node/${primaryNode.slug}`,
              },
              {
                '@type': 'ListItem',
                position: 4,
                name: `${q.examName || 'UPSC'} ${q.examYear || ''} Q#${q.questionNo || ''}`.trim(),
                item: canonicalUrl,
              },
            ]
          : [
              {
                '@type': 'ListItem',
                position: 3,
                name: q.srcSubject || 'Subject',
                item: `https://www.upscgpt.in/prelims/pyq?subject=${encodeURIComponent(q.srcSubject || 'ALL')}`,
              },
              {
                '@type': 'ListItem',
                position: 4,
                name: `${q.examName || 'UPSC'} ${q.examYear || ''} Q#${q.questionNo || ''}`.trim(),
                item: canonicalUrl,
              },
            ]),
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'QAPage',
      mainEntity: {
        '@type': 'Question',
        name: cleanQuestionHeading,
        text: q.stem,
        image: `https://www.upscgpt.in/api/og/pyq/${canonicalSlug}`,
        answerCount: 1,
        acceptedAnswer: {
          '@type': 'Answer',
          text: schemaAnswerTeaser,
          url: `${canonicalUrl}#answer`,
          upvoteCount: 42
        },
        suggestedAnswer: opts.map(opt => ({
          '@type': 'Answer',
          text: `(${(opt.label || '').toUpperCase()}) ${opt.text}`
        })),
        inLanguage: 'en-IN',
        author: authorPersonRef,
        reviewedBy: authorPersonRef,
        about: [
          { '@type': 'Thing', name: coreEntity },
          { '@type': 'Thing', name: q.srcSubject || 'UPSC Civil Services Examination' },
          { '@type': 'Thing', name: q.srcTopic || 'General Studies' },
          ...syllabusNodes.map(n => ({
            '@type': 'Course',
            name: n.title,
            url: `https://www.upscgpt.in/node/${n.slug}`,
          })),
        ],
        isPartOf: {
          '@type': 'WebSite',
          name: 'UPSCGPT',
          url: 'https://www.upscgpt.in'
        }
      }
    }
  ];

  // This page is ISR-cached for everyone, so the PRO deep-dive is never embedded here.
  // The client unlocks it per user via POST /api/monetisation/usage (quota/PRO checked server-side).
  const combinedExplanation =
    q.analysis && typeof q.analysis === 'object'
      ? JSON.stringify({ explanation: q.explanation || '', analysis: q.analysis })
      : q.explanation || null;
  const [gated] = applyDeepDiveGate(
    [{ id: q.id, correctLabel: q.correctLabel, explanation: combinedExplanation }],
    null
  );

  const questionData = {
    id: q.id,
    dedupHash: q.dedupHash,
    canonicalSlug,
    questionNo: q.questionNo,
    examName: q.examName || 'UPSC CSE Pre',
    examYear: q.examYear || '',
    srcSubject: q.srcSubject || 'Indian Polity',
    srcTopic: q.srcTopic || 'General',
    coreEntity,
    stem: q.stem,
    options: opts,
    correctLabel: q.correctLabel,
    explanation: gated.deepDiveLocked ? gated.explanation : q.explanation || null,
    analysis: gated.deepDiveLocked ? null : q.analysis || null,
    deepDiveLocked: Boolean(gated.deepDiveLocked),
    relatedQuestions,
    syllabusNodes,
  };

  return (
    <div style={{ minHeight: '100vh', backgroundColor: 'transparent', color: 'var(--text-primary)', fontFamily: 'var(--font-outfit), system-ui, -apple-system, sans-serif' }}>
      {/* Google Schema.org JSON-LD Script */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />
      <StandaloneQuestionClient question={questionData} />
      <div style={{ maxWidth: '880px', margin: '0 auto 48px', padding: '0 20px', display: 'grid', gap: '12px' }}>
        {standardRef && (
          <section
            aria-label="Standard Reference and NCERT Source"
            style={{
              background: 'var(--bg-secondary, rgba(148, 163, 184, 0.08))',
              border: '1px solid var(--border-color, rgba(148, 163, 184, 0.25))',
              borderRadius: '12px',
              padding: '14px 16px',
              fontSize: '13.5px',
              lineHeight: 1.6,
            }}
          >
            <div style={{ fontWeight: 700, marginBottom: '4px' }}>
              Standard Reference &amp; NCERT Source
            </div>
            <div style={{ color: 'var(--text-secondary, #475569)' }}>
              <strong>NCERT:</strong> {standardRef.ncert}
            </div>
            <div style={{ color: 'var(--text-secondary, #475569)' }}>
              <strong>Standard Reference:</strong> {standardRef.standardBook}
            </div>
          </section>
        )}
        <FacultyByline />
      </div>
    </div>
  );
}
