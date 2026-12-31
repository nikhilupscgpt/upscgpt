import Link from 'next/link';
import chaptersIndex from '@/data/geo-reader/index.json';
import { safeJsonLd } from '@/lib/jsonLd';
import './geo-reader.css';

export const dynamic = 'force-static';

export const metadata = {
  title: 'UPSC Prelims 2027 Geography Complete Reading Material (51 Chapters)',
  description:
    'Complete 51-chapter UPSC Prelims Geography revision notes covering Astronomical Geography, Climatology, Geomorphology, Oceanography, Biogeography, and Indian Geography with inline 2011–2026 PYQ tags and comparison tables.',
  alternates: {
    canonical: 'https://www.upscgpt.in/prelims/geography',
  },
  robots: {
    index: true,
    follow: true,
  },
};

const PARTS = [
  'Part I: Astronomical Geography',
  'Part II: Climatology',
  'Part III: Geomorphology',
  'Part IV: Oceanography & Biogeography',
  'Part V: Geography of India',
];

export default function GeographyReaderHubPage() {
  const totalWords = chaptersIndex.reduce((acc, c) => acc + (c.stats?.words || 0), 0);
  const totalTables = chaptersIndex.reduce((acc, c) => acc + (c.stats?.tables || 0), 0);
  const totalImages = chaptersIndex.reduce((acc, c) => acc + (c.stats?.images || 0), 0);

  const schema = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'UPSC Prelims 2027 Geography Reading Material',
    url: 'https://www.upscgpt.in/prelims/geography',
    numberOfItems: chaptersIndex.length,
  };

  return (
    <main className="gr-shell">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(schema) }}
      />

      <nav className="gr-crumb" aria-label="Breadcrumb">
        <Link href="/">Home</Link>
        <span>›</span>
        <Link href="/prelims/pyq">Prelims</Link>
        <span>›</span>
        <strong>Geography Reading Material</strong>
      </nav>

      <header className="gr-card">
        <div className="gr-kicker">UPSC Prelims 2027 · Complete Geography Reader</div>
        <h1 className="gr-title">Geography Prelims Reading Material (51 Chapters)</h1>
        <div className="gr-meta-row">
          <span>
            {chaptersIndex.length} syllabus-ordered chapters · {totalWords.toLocaleString()} words · {totalTables} comparison tables · {totalImages} diagrams
          </span>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Link href="/atlas/places" className="gr-chip">
              Places in News Atlas
            </Link>
            <Link href="/prelims/pyq/practice?subject=Geography&mode=practice&n=20" className="gr-cta-btn">
              Practice Geography PYQs →
            </Link>
          </div>
        </div>
      </header>

      {PARTS.map((partName) => {
        const items = chaptersIndex.filter((c) => c.part === partName);
        if (items.length === 0) return null;
        return (
          <section key={partName} style={{ marginBottom: 28 }}>
            <h2 style={{ fontSize: '1.2rem', fontWeight: 800, margin: '0 0 4px' }}>{partName}</h2>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0 }}>
              {items.length} chapter{items.length === 1 ? '' : 's'}
            </p>
            <div className="gr-hub-grid">
              {items.map((ch) => (
                <Link
                  key={ch.slug}
                  href={`/prelims/geography/${ch.slug}`}
                  className="gr-ch-card"
                >
                  <div>
                    <div style={{ fontSize: 11.5, fontWeight: 800, color: '#0284c7', marginBottom: 4 }}>
                      {ch.chapterLabel}
                    </div>
                    <div style={{ fontSize: 15, fontWeight: 700, lineHeight: 1.35, marginBottom: 8 }}>
                      {ch.title}
                    </div>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748b)' }}>
                    {ch.stats?.readMinutes || 5} min · {ch.stats?.tables || 0} tables · {ch.stats?.images || 0} diagrams
                  </div>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </main>
  );
}
