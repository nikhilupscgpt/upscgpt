import Link from 'next/link';
import FacultyByline from '@/components/FacultyByline';
import { buildAuthorPersonRef } from '@/lib/authorEntity';
import { safeJsonLd } from '@/lib/jsonLd';
import AnalysisDeckClient from './AnalysisDeckClient';

export const revalidate = 86400;

const PAGE_URL = 'https://www.upscgpt.in/prelims/analysis';
const PAGE_TITLE = 'UPSC Prelims PYQ Analysis (2015–2026): 12-Year Data & Trends | UPSCGPT';
const PAGE_DESC =
  'Data-backed 12-year UPSC CSE Prelims GS Paper 1 analysis (2015–2026): PYQ vs Current Affairs mix, cutoff math, cognitive nature, concept load, and subject trends.';

export const metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESC,
  keywords: [
    'UPSC Prelims PYQ Analysis',
    'UPSC GS Paper 1 Trend Analysis 2015-2026',
    'UPSC Prelims Cutoff Analysis',
    'UPSC Factual vs Conceptual Questions',
    'UPSC Subject Wise Weightage Prelims',
  ],
  robots: {
    index: true,
    follow: true,
  },
  alternates: {
    canonical: PAGE_URL,
  },
  openGraph: {
    title: PAGE_TITLE,
    description: PAGE_DESC,
    url: PAGE_URL,
    siteName: 'UPSCGPT',
    type: 'article',
  },
  twitter: {
    card: 'summary_large_image',
    title: PAGE_TITLE,
    description: PAGE_DESC,
  },
};

const YEAR_ROWS = [
  { year: 2015, pyq: 77, ca: 11, stat: 12, fac: '70.0%', con: '24.0%', mix: '6.0%', c100: 162, words: '5,439', cutoff: '107.34' },
  { year: 2016, pyq: 37, ca: 42, stat: 21, fac: '80.2%', con: '12.5%', mix: '7.3%', c100: 134, words: '6,126', cutoff: '116.00' },
  { year: 2017, pyq: 48, ca: 23, stat: 29, fac: '66.7%', con: '26.3%', mix: '7.1%', c100: 153, words: '6,298', cutoff: '105.34' },
  { year: 2018, pyq: 58, ca: 21, stat: 21, fac: '67.0%', con: '24.0%', mix: '9.0%', c100: 170, words: '6,467', cutoff: '98.00' },
  { year: 2019, pyq: 56, ca: 15, stat: 29, fac: '66.3%', con: '25.5%', mix: '8.2%', c100: 176, words: '6,215', cutoff: '98.00' },
  { year: 2020, pyq: 71, ca: 12, stat: 17, fac: '56.6%', con: '28.3%', mix: '15.2%', c100: 214, words: '6,755', cutoff: '92.51' },
  { year: 2021, pyq: 60, ca: 12, stat: 28, fac: '61.2%', con: '30.1%', mix: '8.7%', c100: 187, words: '6,036', cutoff: '87.54' },
  { year: 2022, pyq: 53, ca: 21, stat: 26, fac: '70.4%', con: '23.5%', mix: '6.1%', c100: 207, words: '6,718', cutoff: '88.22' },
  { year: 2023, pyq: 47, ca: 20, stat: 33, fac: '69.0%', con: '22.0%', mix: '9.0%', c100: 196, words: '6,971', cutoff: '75.41' },
  { year: 2024, pyq: 47, ca: 28, stat: 25, fac: '64.6%', con: '21.2%', mix: '14.1%', c100: 204, words: '6,348', cutoff: '87.98' },
  { year: 2025, pyq: 66, ca: 25, stat: 9, fac: '71.0%', con: '20.0%', mix: '9.0%', c100: 209, words: '7,450', cutoff: '92.66' },
  { year: 2026, pyq: 54, ca: 37, stat: 9, fac: '66.7%', con: '13.5%', mix: '19.8%', c100: 183, words: '8,428', cutoff: 'TBA' },
];

const SUBJECT_ROWS = [
  {
    subject: 'Economy',
    query: 'Economy',
    n: 216,
    split: '55.6% Factual · 34.3% Conceptual · 10.2% Mixed',
    shift: '65% → 46% Factual',
    conceptsShift: '1.35 → 1.98',
    priority: 'Core Conceptual Anchor — master RBI policy, fiscal mechanics & external sector transmission.',
  },
  {
    subject: 'Geography',
    query: 'Geography',
    n: 137,
    split: '64.2% Factual · 23.4% Conceptual · 12.4% Mixed',
    shift: '71% → 48% Factual',
    conceptsShift: '2.26 → 2.52',
    priority: 'Conceptual + Map Reasoning — link drainage, climate & chokepoints with spatial logic.',
  },
  {
    subject: 'Science & Technology',
    query: 'Science & Technology',
    n: 167,
    split: '40.7% Factual · 44.9% Conceptual · 14.4% Mixed',
    shift: '46% → 48% Factual',
    conceptsShift: '1.50 → 1.77',
    priority: 'Application-Heavy — understand how biotech, computing, space & materials actually work.',
  },
  {
    subject: 'Environment',
    query: 'Environment',
    n: 179,
    split: '69.3% Factual · 14.5% Conceptual · 16.2% Mixed',
    shift: '70% → 68% Factual',
    conceptsShift: '1.48 → 1.97',
    priority: 'Species + Ecology Hybrid — pair IUCN/protected-area anchors with trophic & habitat traits.',
  },
  {
    subject: 'Indian Polity',
    query: 'Indian Polity',
    n: 173,
    split: '69.4% Factual · 22.5% Conceptual · 8.1% Mixed',
    shift: '59% → 89% Factual',
    conceptsShift: '1.47 → 1.85',
    priority: 'Core PYQ Anchor — drill exact Constitutional Articles, statutory rules & new criminal codes.',
  },
  {
    subject: 'Agriculture',
    query: 'Agriculture',
    n: 57,
    split: '64.9% Factual · 26.3% Conceptual · 8.8% Mixed',
    shift: '71% → 92% Factual',
    conceptsShift: '1.83 → 1.92',
    priority: 'Capped-Time Static — focus on crops, soils, irrigation schemes & water-efficiency PYQs.',
  },
  {
    subject: 'Modern History',
    query: 'Modern History',
    n: 88,
    split: '90.9% Factual · 6.8% Conceptual · 2.3% Mixed',
    shift: '90% → 94% Factual',
    conceptsShift: '1.72 → 1.39',
    priority: 'PYQ-Driven Recall — Acts, personalities, reform movements & chronological anchors.',
  },
  {
    subject: 'Art & Culture',
    query: 'Art & Culture',
    n: 65,
    split: '96.9% Factual · 1.5% Conceptual · 1.5% Mixed',
    shift: '96% → 100% Factual',
    conceptsShift: '1.79 → 1.54',
    priority: 'High-Retention Facts — architecture, texts, Buddhist/Jain iconography & pairs.',
  },
  {
    subject: 'International Relations',
    query: 'International Relations',
    n: 48,
    split: '97.9% Factual · 0.0% Conceptual · 2.1% Mixed',
    shift: '97% → 100% Factual',
    conceptsShift: '1.52 → 3.20',
    priority: 'News-Led Bloc & Map Scatter — track groupings, borders & maritime chokepoints.',
  },
  {
    subject: 'Ancient History',
    query: 'Ancient History',
    n: 33,
    split: '90.9% Factual · 0.0% Conceptual · 9.1% Mixed',
    shift: '100% → 82% Factual',
    conceptsShift: '2.17 → 2.06',
    priority: 'Text & Site Precision — Vedic/Mauryan terms, inscriptions & archaeological sites.',
  },
];

export default function PrelimsAnalysisPage() {
  const authorRef = buildAuthorPersonRef();
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'UPSCGPT', item: 'https://www.upscgpt.in' },
        { '@type': 'ListItem', position: 2, name: 'Prelims PYQ Explorer', item: 'https://www.upscgpt.in/prelims/pyq' },
        { '@type': 'ListItem', position: 3, name: '12-Year PYQ Analysis', item: PAGE_URL },
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: PAGE_TITLE,
      description: PAGE_DESC,
      url: PAGE_URL,
      mainEntityOfPage: PAGE_URL,
      author: authorRef,
      reviewedBy: authorRef,
      publisher: {
        '@type': 'Organization',
        name: 'UPSCGPT',
        url: 'https://www.upscgpt.in',
      },
      about: {
        '@type': 'Thing',
        name: 'UPSC Civil Services Preliminary Examination GS Paper 1',
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Dataset',
      name: 'UPSC CSE Prelims GS Paper 1 Analysis Dataset (2015–2026)',
      description:
        'Deterministic 12-year dataset of 1,200 GS Paper 1 questions classified by PYQ topic vs current affairs source, General-category cutoff, paper length, question formats, cognitive nature (factual/conceptual/mixed), and distinct concept load.',
      url: PAGE_URL,
      creator: authorRef,
      temporalCoverage: '2015/2026',
    },
  ];

  const cardStyle = {
    background: 'var(--card-bg, var(--bg-secondary, rgba(255, 255, 255, 0.88)))',
    border: '1px solid var(--border-color, rgba(148, 163, 184, 0.28))',
    borderRadius: '14px',
    padding: '20px 22px',
  };

  return (
    <main
      style={{
        minHeight: '100vh',
        padding: '88px 20px 72px',
        color: 'var(--text-primary)',
        position: 'relative',
        zIndex: 1,
      }}
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />

      <div style={{ maxWidth: '1240px', margin: '0 auto', display: 'grid', gap: '24px' }}>
        {/* Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '8px',
            fontSize: '13.5px',
            color: 'var(--text-secondary)',
          }}
        >
          <Link href="/" style={{ color: 'inherit', textDecoration: 'none' }}>Home</Link>
          <span>/</span>
          <Link href="/prelims/pyq" style={{ color: 'inherit', textDecoration: 'none' }}>Prelims PYQ</Link>
          <span>/</span>
          <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>12-Year Analysis (2015–2026)</span>
        </nav>

        {/* Hero Header */}
        <header style={cardStyle}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
            <span
              style={{
                padding: '4px 10px',
                borderRadius: '999px',
                fontSize: '12px',
                fontWeight: 700,
                background: 'rgba(29, 78, 216, 0.12)',
                color: '#2563eb',
              }}
            >
              GS Paper 1 · 2015–2026
            </span>
            <span
              style={{
                padding: '4px 10px',
                borderRadius: '999px',
                fontSize: '12px',
                fontWeight: 700,
                background: 'rgba(148, 163, 184, 0.14)',
                color: 'var(--text-primary)',
              }}
            >
              41 Interactive Slides · 8 Lectures
            </span>
          </div>

          <h1
            style={{
              margin: '0 0 10px 0',
              fontSize: 'clamp(24px, 3.4vw, 36px)',
              fontWeight: 800,
              lineHeight: 1.2,
              letterSpacing: '-0.02em',
            }}
          >
            UPSC Prelims GS Paper 1 Analysis (2015–2026)
          </h1>

          <p
            style={{
              margin: '0 0 14px 0',
              fontSize: '15.5px',
              lineHeight: 1.65,
              color: 'var(--text-secondary)',
              maxWidth: '78ch',
            }}
          >
            Every UPSC CSE Prelims GS Paper 1 question from 2015 to 2026 measured against the General-category cutoff, negative marking math, paper length, format shifts, factual-vs-conceptual depth, and subject-wise return on time.
          </p>

          <FacultyByline compact />
        </header>

        {/* Interactive 41-Slide Deck */}
        <AnalysisDeckClient />

        {/* Key Numbers Strip */}
        <section aria-label="Headline Analysis Findings">
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '14px',
            }}
          >
            <div style={cardStyle}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                PYQ TOPICS AVG SHARE
              </div>
              <div style={{ fontSize: '28px', fontWeight: 800, color: '#2563eb', marginBottom: '4px' }}>56%</div>
              <div style={{ fontSize: '13.5px', color: 'var(--text-secondary)' }}>
                Cleared cutoff÷2 in 9 of 11 years; news-linked PYQs rose sharply.
              </div>
            </div>

            <div style={cardStyle}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                DISTINCT CONCEPTS / 100 Q
              </div>
              <div style={{ fontSize: '28px', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '4px' }}>
                159 → 199
              </div>
              <div style={{ fontSize: '13.5px', color: 'var(--text-secondary)' }}>
                3+ entity scatter doubled (13% → 24%); Mixed hybrids doubled (7.5% → 14.2%).
              </div>
            </div>

            <div style={cardStyle}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                WORDS PER PAPER
              </div>
              <div style={{ fontSize: '28px', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '4px' }}>
                5,439 → 8,428
              </div>
              <div style={{ fontSize: '13.5px', color: 'var(--text-secondary)' }}>
                55% longer since 2015; long stems (&gt;75w) rose from 14% to 62%.
              </div>
            </div>

            <div style={cardStyle}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                POST-2021 CUTOFF BAND
              </div>
              <div style={{ fontSize: '28px', fontWeight: 800, color: '#b45309', marginBottom: '4px' }}>
                88–93 / 200
              </div>
              <div style={{ fontSize: '13.5px', color: 'var(--text-secondary)' }}>
                Stable apart from 75.41 in 2023 when “How many” hit 39 questions.
              </div>
            </div>
          </div>
        </section>

        {/* SSR 12-Year Master Summary Table */}
        <section style={cardStyle}>
          <h2 style={{ margin: '0 0 8px 0', fontSize: '20px', fontWeight: 800 }}>
            12-Year Paper Profile: Source Mix, Cognitive Nature &amp; Cutoff (2015–2026)
          </h2>
          <p style={{ margin: '0 0 14px 0', fontSize: '14px', color: 'var(--text-secondary)' }}>
            Source columns follow the 1,200-question syllabus split (PYQ topics, Current affairs, Static beyond PYQs). Cognitive columns classify the 1,188 published GS Paper 1 rows in <code>QuestionDraft</code> (3 stray 2026 Ethics rows Q51–Q53 excluded).
          </p>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13.5px' }}>
              <thead>
                <tr style={{ borderBottom: '2px solid var(--border-color, rgba(148, 163, 184, 0.35))', textAlign: 'right' }}>
                  <th style={{ padding: '10px 8px', textAlign: 'left' }}>Year</th>
                  <th style={{ padding: '10px 8px' }}>PYQ Topics</th>
                  <th style={{ padding: '10px 8px' }}>Current Affairs</th>
                  <th style={{ padding: '10px 8px' }}>Static Beyond</th>
                  <th style={{ padding: '10px 8px' }}>Factual %</th>
                  <th style={{ padding: '10px 8px' }}>Conceptual %</th>
                  <th style={{ padding: '10px 8px' }}>Mixed %</th>
                  <th style={{ padding: '10px 8px' }}>Concepts / 100 Q</th>
                  <th style={{ padding: '10px 8px' }}>Words</th>
                  <th style={{ padding: '10px 8px' }}>Gen. Cutoff</th>
                </tr>
              </thead>
              <tbody>
                {YEAR_ROWS.map((r) => (
                  <tr
                    key={r.year}
                    style={{
                      borderBottom: '1px solid var(--border-color, rgba(148, 163, 184, 0.2))',
                      textAlign: 'right',
                    }}
                  >
                    <td style={{ padding: '9px 8px', textAlign: 'left', fontWeight: 700 }}>{r.year}</td>
                    <td style={{ padding: '9px 8px', fontWeight: 700, color: '#2563eb' }}>{r.pyq}</td>
                    <td style={{ padding: '9px 8px' }}>{r.ca}</td>
                    <td style={{ padding: '9px 8px' }}>{r.stat}</td>
                    <td style={{ padding: '9px 8px' }}>{r.fac}</td>
                    <td style={{ padding: '9px 8px' }}>{r.con}</td>
                    <td style={{ padding: '9px 8px' }}>{r.mix}</td>
                    <td style={{ padding: '9px 8px', fontWeight: 600 }}>{r.c100}</td>
                    <td style={{ padding: '9px 8px' }}>{r.words}</td>
                    <td style={{ padding: '9px 8px', fontWeight: 700 }}>{r.cutoff}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* SSR Subject Divergence & Prep Action Table */}
        <section style={cardStyle}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '12px' }}>
            <div>
              <h2 style={{ margin: '0 0 6px 0', fontSize: '20px', fontWeight: 800 }}>
                Subject-Wise Shift: Conceptual vs. Factual Strategy (2015–19 vs 2024–26)
              </h2>
              <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-secondary)' }}>
                Economy &amp; Geography shifted strongly toward conceptual/mixed synthesis, while Indian Polity &amp; Agriculture tightened around exact statutory/factual anchors.
              </p>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              <Link
                href="/prelims/pyq"
                style={{
                  padding: '8px 14px',
                  borderRadius: '9px',
                  background: '#1d4ed8',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 700,
                  textDecoration: 'none',
                }}
              >
                Practice Solved PYQs →
              </Link>
              <Link
                href="/atlas/places"
                style={{
                  padding: '8px 14px',
                  borderRadius: '9px',
                  border: '1px solid var(--border-color, rgba(148, 163, 184, 0.35))',
                  color: 'var(--text-primary)',
                  fontSize: '13px',
                  fontWeight: 700,
                  textDecoration: 'none',
                }}
              >
                Places in News Archive →
              </Link>
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13.5px' }}>
              <thead>
                <tr style={{ borderBottom: '2px solid var(--border-color, rgba(148, 163, 184, 0.35))', textAlign: 'left' }}>
                  <th style={{ padding: '10px 8px' }}>Subject (12-yr n)</th>
                  <th style={{ padding: '10px 8px' }}>12-Year Cognitive Split</th>
                  <th style={{ padding: '10px 8px' }}>Factual Shift</th>
                  <th style={{ padding: '10px 8px' }}>Concepts / Q</th>
                  <th style={{ padding: '10px 8px' }}>2027 Preparation Rule</th>
                </tr>
              </thead>
              <tbody>
                {SUBJECT_ROWS.map((row) => (
                  <tr
                    key={row.subject}
                    style={{ borderBottom: '1px solid var(--border-color, rgba(148, 163, 184, 0.2))' }}
                  >
                    <td style={{ padding: '10px 8px', fontWeight: 700, whiteSpace: 'nowrap' }}>
                      <Link
                        href={`/prelims/pyq?subject=${encodeURIComponent(row.query)}`}
                        style={{ color: '#2563eb', textDecoration: 'none' }}
                      >
                        {row.subject}
                      </Link>{' '}
                      <span style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>({row.n})</span>
                    </td>
                    <td style={{ padding: '10px 8px', color: 'var(--text-secondary)' }}>{row.split}</td>
                    <td style={{ padding: '10px 8px', fontWeight: 700, whiteSpace: 'nowrap' }}>{row.shift}</td>
                    <td style={{ padding: '10px 8px', fontWeight: 600, whiteSpace: 'nowrap' }}>{row.conceptsShift}</td>
                    <td style={{ padding: '10px 8px' }}>{row.priority}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <FacultyByline />
      </div>
    </main>
  );
}
