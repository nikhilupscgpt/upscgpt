import Link from 'next/link';
import { safeJsonLd } from '@/lib/jsonLd';
import { FOUNDER_ABOUT_URL, FOUNDER_PERSON_ID, FOUNDER_PERSON_SCHEMA } from '@/lib/authorEntity';

export const metadata = {
  title: 'About Nikhil Wandhe — Founder & Academic Lead',
  description:
    'Meet Nikhil Wandhe, Founder & Academic Lead at UPSCGPT (upscgpt.in). UPSC Faculty for Geography, Environment, Ethics & Current Affairs with 8 years of teaching experience and author of A Textbook of Geography of India.',
  alternates: {
    canonical: FOUNDER_ABOUT_URL,
  },
  openGraph: {
    title: 'Nikhil Wandhe — Founder & Academic Lead | UPSCGPT',
    description:
      'Faculty profile, authored works, and first-principles PYQ deconstruction methodology behind UPSCGPT.',
    url: FOUNDER_ABOUT_URL,
    type: 'profile',
  },
};

const METHODOLOGY_PILLARS = [
  {
    title: '1. First-Principles NCERT Mechanics',
    body: 'Every concept and PYQ explanation starts from primary Class VI–XII NCERTs and standard reference texts, establishing causal mechanisms rather than rote trivia.',
  },
  {
    title: '2. Statement-Wise Elimination Logic',
    body: 'Multi-statement UPSC Prelims questions are audited statement by statement so aspirants learn how to verify truth conditions and eliminate distractors reliably.',
  },
  {
    title: '3. Keyword Trap Identification',
    body: 'Recurring UPSC distractor patterns—extreme qualifiers ("only", "always"), swapped river tributaries, and statutory vs. constitutional confusions—are flagged explicitly.',
  },
  {
    title: '4. Spatial & Diagrammatic Framing',
    body: 'Geography, Ecology, and Places in News are anchored directly to coordinates, drainage basins, and protected area boundaries inside the interactive Geography Atlas.',
  },
];

export default function AboutPage() {
  const profileJsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'ProfilePage',
      url: FOUNDER_ABOUT_URL,
      name: 'Nikhil Wandhe — Founder & Academic Lead | UPSCGPT',
      description:
        'Canonical faculty profile and editorial methodology of Nikhil Wandhe, Founder & Academic Lead of UPSCGPT (upscgpt.in).',
      mainEntity: FOUNDER_PERSON_SCHEMA,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Home',
          item: 'https://www.upscgpt.in',
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'About & Faculty Lead',
          item: FOUNDER_ABOUT_URL,
        },
      ],
    },
  ];

  const cardStyle = {
    background: 'var(--card-bg, var(--bg-secondary, rgba(255, 255, 255, 0.72)))',
    border: '1px solid var(--border-color, rgba(148, 163, 184, 0.28))',
    borderRadius: '14px',
    padding: '22px',
  };

  return (
    <main
      style={{
        minHeight: '100vh',
        padding: '108px 20px 72px',
        color: 'var(--text-primary)',
        position: 'relative',
        zIndex: 1,
      }}
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(profileJsonLd) }}
      />

      <div style={{ maxWidth: '880px', margin: '0 auto', display: 'grid', gap: '20px' }}>
        {/* Hero / Profile Header */}
        <section style={cardStyle}>
          <div
            style={{
              fontSize: '12px',
              fontWeight: 700,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              color: 'var(--accent-primary, #2563eb)',
              marginBottom: '6px',
            }}
          >
            Founder &amp; Academic Lead &middot; UPSCGPT
          </div>
          <h1
            id="nikhil-wandhe"
            style={{
              fontSize: 'clamp(1.6rem, 3vw, 2.2rem)',
              fontWeight: 800,
              lineHeight: 1.2,
              margin: '0 0 10px 0',
            }}
          >
            Nikhil Wandhe &mdash; Faculty for UPSC
          </h1>
          <p
            style={{
              fontSize: '1rem',
              lineHeight: 1.65,
              color: 'var(--text-secondary, #475569)',
              margin: '0 0 16px 0',
            }}
          >
            Built for serious UPSC aspirants. With <strong>8 years of teaching experience</strong>{' '}
            mentoring Civil Services candidates across <strong>Geography, Environment, Ethics, and Current Affairs</strong>,
            Nikhil Wandhe leads academic curation, PYQ verification, and spatial curriculum design at{' '}
            <Link href="/" style={{ color: 'var(--accent-primary, #2563eb)', fontWeight: 600 }}>
              upscgpt.in
            </Link>
            .
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', fontSize: '13px' }}>
            {[
              '8 Years Teaching Experience',
              'Geography & Spatial Atlas',
              'Environment & Biodiversity',
              'GS-IV Ethics',
              'Current Affairs & PIN',
              'Nagpur, Maharashtra',
            ].map((pill) => (
              <span
                key={pill}
                style={{
                  padding: '5px 11px',
                  borderRadius: '999px',
                  border: '1px solid var(--border-color, rgba(148, 163, 184, 0.35))',
                  background: 'var(--bg-primary, transparent)',
                  fontWeight: 600,
                }}
              >
                {pill}
              </span>
            ))}
          </div>
        </section>

        {/* Published Work & Curriculum Mapping */}
        <section style={cardStyle}>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 700, margin: '0 0 10px 0' }}>
            Published Work &amp; Standard Reference Mapping
          </h2>
          <p
            style={{
              fontSize: '0.96rem',
              lineHeight: 1.65,
              color: 'var(--text-secondary, #475569)',
              margin: '0 0 12px 0',
            }}
          >
            Author of{' '}
            <strong>
              <em>A Textbook of Geography of India (Physical, Human and Economic Geography)</em>
            </strong>
            . Every module and Previous Year Question on UPSCGPT is cross-referenced against
            foundational Class VI&ndash;XII NCERTs and established UPSC standard textbooks so aspirants
            can trace each answer back to verifiable primary sources.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', fontSize: '13.5px' }}>
            <a
              href="https://www.youtube.com/@UPSC_GPT_COM"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: 'var(--accent-primary, #2563eb)', fontWeight: 600 }}
            >
              YouTube (@UPSC_GPT_COM) &rarr;
            </a>
            <a
              href="https://www.instagram.com/upscgpt.in/"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: 'var(--accent-primary, #2563eb)', fontWeight: 600 }}
            >
              Instagram (@upscgpt.in) &rarr;
            </a>
            <Link
              href="/prelims/pyq"
              style={{ color: 'var(--accent-primary, #2563eb)', fontWeight: 600 }}
            >
              Explore Prelims PYQs (2011&ndash;2026) &rarr;
            </Link>
          </div>
        </section>

        {/* Methodology Section */}
        <section style={cardStyle}>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 700, margin: '0 0 8px 0' }}>
            How Content &amp; PYQs Are Deconstructed
          </h2>
          <p
            style={{
              fontSize: '0.95rem',
              lineHeight: 1.6,
              color: 'var(--text-secondary, #475569)',
              margin: '0 0 16px 0',
            }}
          >
            Unlike raw, unverified LLM summaries, UPSCGPT study tools and PYQ solutions follow a
            structured faculty-audited review pipeline:
          </p>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: '12px',
            }}
          >
            {METHODOLOGY_PILLARS.map((item) => (
              <div
                key={item.title}
                style={{
                  border: '1px solid var(--border-color, rgba(148, 163, 184, 0.25))',
                  borderRadius: '10px',
                  padding: '14px',
                  background: 'var(--bg-primary, transparent)',
                }}
              >
                <h3 style={{ fontSize: '0.95rem', fontWeight: 700, margin: '0 0 6px 0' }}>
                  {item.title}
                </h3>
                <p
                  style={{
                    fontSize: '0.88rem',
                    lineHeight: 1.55,
                    color: 'var(--text-secondary, #475569)',
                    margin: 0,
                  }}
                >
                  {item.body}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
