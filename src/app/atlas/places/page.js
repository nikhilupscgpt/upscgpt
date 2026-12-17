import Link from 'next/link';
import FacultyByline from '@/components/FacultyByline';
import { buildAuthorPersonRef } from '@/lib/authorEntity';
import { safeJsonLd } from '@/lib/jsonLd';
import { formatLocationLine, getAllAtlasPlaces } from '@/lib/atlasPlaces';

export const revalidate = 86400;

export const metadata = {
  title: 'UPSC Places in News (PIN) & Geography Mapping Archive',
  description:
    'Complete India and World Places in News dossier archive for UPSC CSE & CDS Prelims: exact coordinates, bordering features, static geography facts, and linked solved PYQs.',
  keywords: [
    'Places in News UPSC',
    'UPSC Geography Mapping Archive',
    'India Places in News UPSC',
    'World Places in News UPSC',
    'UPSC Atlas Locations',
  ],
  robots: {
    index: true,
    follow: true,
  },
  alternates: {
    canonical: 'https://www.upscgpt.in/atlas/places',
  },
  openGraph: {
    title: 'UPSC Places in News (PIN) & Geography Mapping Archive | UPSCGPT',
    description:
      'Browse 269+ curated India & World Places in News with coordinates, bordering features, and solved UPSC Prelims PYQs.',
    url: 'https://www.upscgpt.in/atlas/places',
    siteName: 'UPSCGPT',
    type: 'website',
  },
};

export default async function AtlasPlacesDirectoryPage() {
  const places = await getAllAtlasPlaces();
  const indiaPlaces = places.filter(
    (p) => String(p.regionScope || '').toLowerCase() === 'india'
  );
  const worldPlaces = places.filter(
    (p) => String(p.regionScope || '').toLowerCase() !== 'india'
  );

  const authorRef = buildAuthorPersonRef();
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
          name: 'Geography Atlas',
          item: 'https://www.upscgpt.in/atlas',
        },
        {
          '@type': 'ListItem',
          position: 3,
          name: 'Places in News',
          item: 'https://www.upscgpt.in/atlas/places',
        },
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: 'UPSC Places in News & Geography Mapping Archive',
      description: `Directory of ${places.length} curated India and World locations for UPSC CSE & CDS Prelims mapping preparation.`,
      url: 'https://www.upscgpt.in/atlas/places',
      author: authorRef,
      reviewedBy: authorRef,
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: places.length,
        itemListElement: places.slice(0, 40).map((p, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          url: `https://www.upscgpt.in/atlas/places/${p.slug}`,
          name: p.place,
        })),
      },
    },
  ];

  const cardStyle = {
    background: 'var(--card-bg, var(--bg-secondary, rgba(255, 255, 255, 0.85)))',
    border: '1px solid var(--border-color, rgba(148, 163, 184, 0.28))',
    borderRadius: '14px',
    padding: '20px 22px',
  };

  const renderPlaceGrid = (items) => (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
        gap: '12px',
      }}
    >
      {items.map((p) => (
        <Link
          key={p.id}
          href={`/atlas/places/${p.slug}`}
          style={{
            display: 'block',
            padding: '14px 16px',
            borderRadius: '12px',
            border: '1px solid var(--border-color, rgba(148, 163, 184, 0.25))',
            background: 'var(--bg-primary, transparent)',
            textDecoration: 'none',
            color: 'inherit',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#2563eb' }}>
              {p.placeType || p.subject || 'Location'}
            </span>
            {p.date && (
              <span style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>{p.date}</span>
            )}
          </div>
          <div style={{ fontSize: '15px', fontWeight: 700, lineHeight: 1.35, marginBottom: '4px' }}>
            {p.place}
          </div>
          <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
            {formatLocationLine(p.locatedIn, p.regionScope)}
          </div>
        </Link>
      ))}
    </div>
  );

  return (
    <main
      style={{
        minHeight: '100vh',
        padding: '96px 20px 72px',
        color: 'var(--text-primary)',
        position: 'relative',
        zIndex: 1,
      }}
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />

      <div style={{ maxWidth: '1140px', margin: '0 auto', display: 'grid', gap: '24px' }}>
        <header style={cardStyle}>
          <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#2563eb', marginBottom: '8px' }}>
            UPSC GEOGRAPHY ATLAS &amp; PIN ARCHIVE
          </div>
          <h1
            style={{
              margin: '0 0 10px 0',
              fontSize: 'clamp(26px, 3.4vw, 36px)',
              fontWeight: 800,
              lineHeight: 1.2,
              letterSpacing: '-0.02em',
            }}
          >
            UPSC Places in News &amp; Spatial Dossiers
          </h1>
          <p style={{ margin: '0 0 16px 0', fontSize: '15.5px', lineHeight: 1.6, color: 'var(--text-secondary)', maxWidth: '780px' }}>
            {places.length} curated India ({indiaPlaces.length}) and World ({worldPlaces.length}) locations with exact coordinates, bordering geographical features, current affairs triggers, and linked solved UPSC Prelims PYQs.
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
            <a
              href="#india-places"
              style={{
                padding: '9px 14px',
                borderRadius: '10px',
                border: '1px solid var(--border-color, rgba(148, 163, 184, 0.35))',
                fontSize: '13.5px',
                fontWeight: 700,
                textDecoration: 'none',
                color: 'var(--text-primary)',
              }}
            >
              India Locations ({indiaPlaces.length})
            </a>
            <a
              href="#world-places"
              style={{
                padding: '9px 14px',
                borderRadius: '10px',
                border: '1px solid var(--border-color, rgba(148, 163, 184, 0.35))',
                fontSize: '13.5px',
                fontWeight: 700,
                textDecoration: 'none',
                color: 'var(--text-primary)',
              }}
            >
              World Locations ({worldPlaces.length})
            </a>
            <Link
              href="/atlas"
              style={{
                padding: '9px 16px',
                borderRadius: '10px',
                background: '#1d4ed8',
                color: '#ffffff',
                fontSize: '13.5px',
                fontWeight: 700,
                textDecoration: 'none',
              }}
            >
              Open Interactive GIS Map →
            </Link>
          </div>
        </header>

        <section id="india-places" style={cardStyle}>
          <h2 style={{ margin: '0 0 14px 0', fontSize: '20px', fontWeight: 700 }}>
            India Places in News ({indiaPlaces.length})
          </h2>
          {renderPlaceGrid(indiaPlaces)}
        </section>

        <section id="world-places" style={cardStyle}>
          <h2 style={{ margin: '0 0 14px 0', fontSize: '20px', fontWeight: 700 }}>
            World Places in News ({worldPlaces.length})
          </h2>
          {renderPlaceGrid(worldPlaces)}
        </section>

        <FacultyByline />
      </div>
    </main>
  );
}
