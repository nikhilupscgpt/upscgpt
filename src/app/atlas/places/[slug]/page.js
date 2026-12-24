import Link from 'next/link';
import { notFound } from 'next/navigation';
import FacultyByline from '@/components/FacultyByline';
import { buildAuthorPersonRef } from '@/lib/authorEntity';
import { safeJsonLd } from '@/lib/jsonLd';
import { buildPlaceMetaDescription, buildPlaceSeoTitle } from '@/lib/seo';
import {
  formatCoordinates,
  formatLocationLine,
  getAtlasPlaceBySlug,
  isAtlasPlaceIndexable,
  parseNewsTriggers,
  parseUpscAngle,
} from '@/lib/atlasPlaces';

export const revalidate = 86400;

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const data = await getAtlasPlaceBySlug(slug);

  if (!data?.place) {
    return {
      title: 'Place Not Found',
      robots: { index: false, follow: true },
    };
  }

  const { place } = data;
  const canonicalUrl = `https://www.upscgpt.in/atlas/places/${place.slug}`;
  const title = buildPlaceSeoTitle(place.place, place.regionScope);
  const description = buildPlaceMetaDescription(place);

  return {
    title,
    description,
    keywords: [
      place.place,
      ...(Array.isArray(place.aliases) ? place.aliases.slice(0, 4) : []),
      place.placeType,
      `${place.regionScope || 'UPSC'} Places in News`,
      'UPSC Geography Mapping',
      'UPSC Prelims Places in News',
    ].filter(Boolean),
    robots: {
      index: isAtlasPlaceIndexable(place),
      follow: true,
    },
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title: `${title} | UPSCGPT`,
      description,
      url: canonicalUrl,
      siteName: 'UPSCGPT',
      type: 'article',
    },
    twitter: {
      card: 'summary_large_image',
      title: `${title} | UPSCGPT`,
      description,
    },
  };
}

export default async function AtlasPlaceDetailPage({ params }) {
  const { slug } = await params;
  const data = await getAtlasPlaceBySlug(slug);

  if (!data?.place) {
    notFound();
  }

  const { place, linkedPyqs, relatedPlaces } = data;
  const canonicalUrl = `https://www.upscgpt.in/atlas/places/${place.slug}`;
  const locationLine = formatLocationLine(place.locatedIn, place.regionScope);
  const coords = formatCoordinates(place.lat, place.lng, place.coordinates);
  const triggers = parseNewsTriggers(place.newsTriggers);
  const upscAngle = parseUpscAngle(place.upscAngle);
  const staticFacts = Array.isArray(place.staticFacts)
    ? place.staticFacts.map((f) => String(f || '').trim()).filter(Boolean)
    : [];
  const neighbours = Array.isArray(place.neighbours)
    ? place.neighbours.map((n) => String(n || '').trim()).filter(Boolean)
    : [];
  const aliases = Array.isArray(place.aliases)
    ? place.aliases.map((a) => String(a || '').trim()).filter(Boolean)
    : [];
  const mapCategories = Array.isArray(place.mapCategory)
    ? place.mapCategory.map((c) => String(c || '').trim()).filter(Boolean)
    : [];

  const title = buildPlaceSeoTitle(place.place, place.regionScope);
  const description = buildPlaceMetaDescription(place);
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
        {
          '@type': 'ListItem',
          position: 4,
          name: place.place,
          item: canonicalUrl,
        },
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Place',
      name: place.place,
      ...(aliases.length > 0 ? { alternateName: aliases } : {}),
      description,
      url: canonicalUrl,
      ...(coords
        ? {
            geo: {
              '@type': 'GeoCoordinates',
              latitude: coords.lat,
              longitude: coords.lng,
            },
          }
        : {}),
      containedInPlace: {
        '@type': 'Place',
        name: locationLine,
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: title,
      description,
      url: canonicalUrl,
      mainEntityOfPage: canonicalUrl,
      ...(place.date ? { datePublished: place.date } : {}),
      ...(place.updatedAt
        ? {
            dateModified:
              typeof place.updatedAt === 'string'
                ? place.updatedAt
                : place.updatedAt instanceof Date
                  ? place.updatedAt.toISOString()
                  : new Date(place.updatedAt).toISOString(),
          }
        : {}),
      author: authorRef,
      reviewedBy: authorRef,
      publisher: {
        '@type': 'Organization',
        name: 'UPSCGPT',
        url: 'https://www.upscgpt.in',
      },
      about: {
        '@type': 'Place',
        name: place.place,
      },
    },
  ];

  const cardStyle = {
    background: 'var(--card-bg, var(--bg-secondary, rgba(255, 255, 255, 0.85)))',
    border: '1px solid var(--border-color, rgba(148, 163, 184, 0.28))',
    borderRadius: '14px',
    padding: '20px 22px',
  };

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

      <div style={{ maxWidth: '960px', margin: '0 auto', display: 'grid', gap: '20px' }}>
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
          <Link href="/atlas" style={{ color: 'inherit', textDecoration: 'none' }}>Geography Atlas</Link>
          <span>/</span>
          <Link href="/atlas/places" style={{ color: 'inherit', textDecoration: 'none' }}>Places in News</Link>
          <span>/</span>
          <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{place.place}</span>
        </nav>

        {/* Hero Card */}
        <header style={cardStyle}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
            <span
              style={{
                padding: '4px 10px',
                borderRadius: '999px',
                fontSize: '12px',
                fontWeight: 700,
                background: 'rgba(37, 99, 235, 0.12)',
                color: '#2563eb',
              }}
            >
              {place.regionScope || 'Global'}
            </span>
            {place.placeType && (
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
                {place.placeType}
              </span>
            )}
            {place.priority && (
              <span
                style={{
                  padding: '4px 10px',
                  borderRadius: '999px',
                  fontSize: '12px',
                  fontWeight: 700,
                  background: 'rgba(245, 158, 11, 0.14)',
                  color: '#b45309',
                }}
              >
                {place.priority} Priority
              </span>
            )}
          </div>

          <h1
            style={{
              margin: '0 0 8px 0',
              fontSize: 'clamp(24px, 3.2vw, 34px)',
              fontWeight: 800,
              lineHeight: 1.2,
              letterSpacing: '-0.02em',
            }}
          >
            {place.place} — UPSC Geography &amp; Places in News
          </h1>

          {aliases.length > 0 && (
            <p style={{ margin: '0 0 12px 0', fontSize: '14px', color: 'var(--text-secondary)' }}>
              <strong>Also known as:</strong> {aliases.join(' · ')}
            </p>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginTop: '14px' }}>
            <FacultyByline compact />
            <Link
              href={`/atlas?slug=${encodeURIComponent(place.slug)}`}
              rel="nofollow"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '10px 16px',
                borderRadius: '10px',
                background: '#1d4ed8',
                color: '#ffffff',
                fontSize: '14px',
                fontWeight: 700,
                textDecoration: 'none',
              }}
            >
              Inspect on Interactive GIS Map →
            </Link>
          </div>
        </header>

        {/* AEO Quick Location & Fact Box */}
        <section aria-label="Quick Location Summary" style={cardStyle}>
          <h2 style={{ margin: '0 0 14px 0', fontSize: '18px', fontWeight: 700 }}>
            Where is {place.place} located?
          </h2>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
              gap: '12px',
            }}
          >
            <div style={{ padding: '12px 14px', borderRadius: '10px', border: '1px solid var(--border-color, rgba(148, 163, 184, 0.25))' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                LOCATION &amp; REGION
              </div>
              <div style={{ fontSize: '14.5px', fontWeight: 600 }}>{locationLine}</div>
            </div>

            {coords && (
              <div style={{ padding: '12px 14px', borderRadius: '10px', border: '1px solid var(--border-color, rgba(148, 163, 184, 0.25))' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                  COORDINATES
                </div>
                <div style={{ fontSize: '14.5px', fontWeight: 600 }}>{coords.label}</div>
              </div>
            )}

            <div style={{ padding: '12px 14px', borderRadius: '10px', border: '1px solid var(--border-color, rgba(148, 163, 184, 0.25))' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                SYLLABUS &amp; EXAM CYCLE
              </div>
              <div style={{ fontSize: '14.5px', fontWeight: 600 }}>
                {place.subject || 'Geography'} · UPSC {place.targetExamYear || 2027}
              </div>
            </div>

            <div style={{ padding: '12px 14px', borderRadius: '10px', border: '1px solid var(--border-color, rgba(148, 163, 184, 0.25))' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                FEATURE CATEGORY
              </div>
              <div style={{ fontSize: '14.5px', fontWeight: 600 }}>
                {place.placeType || mapCategories[0] || 'Mapped Feature'}
              </div>
            </div>
          </div>

          {mapCategories.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '14px' }}>
              {mapCategories.map((cat) => (
                <span
                  key={cat}
                  style={{
                    fontSize: '12.5px',
                    padding: '4px 10px',
                    borderRadius: '8px',
                    background: 'rgba(148, 163, 184, 0.12)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {cat}
                </span>
              ))}
            </div>
          )}
        </section>

        {/* News Trigger */}
        {triggers.length > 0 && (
          <section style={cardStyle}>
            <h2 style={{ margin: '0 0 12px 0', fontSize: '18px', fontWeight: 700 }}>
              Why was {place.place} in the news?
            </h2>
            <div style={{ display: 'grid', gap: '10px' }}>
              {triggers.map((t, i) => (
                <div
                  key={i}
                  style={{
                    padding: '12px 14px',
                    borderRadius: '10px',
                    border: '1px solid var(--border-color, rgba(148, 163, 184, 0.25))',
                  }}
                >
                  {(t.date || t.source) && (
                    <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#2563eb', marginBottom: '4px' }}>
                      {[t.date, t.source].filter(Boolean).join(' · ')}
                    </div>
                  )}
                  <p style={{ margin: 0, fontSize: '15px', lineHeight: 1.65 }}>{t.newsHook}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Static Geography & Key UPSC Facts */}
        {staticFacts.length > 0 && (
          <section style={cardStyle}>
            <h2 style={{ margin: '0 0 12px 0', fontSize: '18px', fontWeight: 700 }}>
              Static Geography &amp; Key UPSC Facts
            </h2>
            <ul style={{ margin: 0, paddingLeft: '20px', display: 'grid', gap: '10px', fontSize: '15px', lineHeight: 1.65 }}>
              {staticFacts.map((fact, idx) => (
                <li key={idx}>{fact}</li>
              ))}
            </ul>
          </section>
        )}

        {/* Bordering & Neighbouring Features */}
        {neighbours.length > 0 && (
          <section style={cardStyle}>
            <h2 style={{ margin: '0 0 12px 0', fontSize: '18px', fontWeight: 700 }}>
              Bordering &amp; Neighbouring Features
            </h2>
            <ul style={{ margin: 0, paddingLeft: '20px', display: 'grid', gap: '8px', fontSize: '14.5px', lineHeight: 1.6 }}>
              {neighbours.map((nb, idx) => (
                <li key={idx}>{nb}</li>
              ))}
            </ul>
          </section>
        )}

        {/* UPSC Prelims Angle & Trap Analysis */}
        {upscAngle && (
          <section style={cardStyle}>
            <h2 style={{ margin: '0 0 12px 0', fontSize: '18px', fontWeight: 700 }}>
              UPSC Prelims Framing &amp; Trap Check
            </h2>
            {upscAngle.framing && (
              <p style={{ margin: '0 0 12px 0', fontSize: '15px', lineHeight: 1.65 }}>
                {upscAngle.framing}
              </p>
            )}
            {upscAngle.pyqBullets.length > 0 && (
              <ul style={{ margin: '0 0 12px 0', paddingLeft: '20px', display: 'grid', gap: '6px', fontSize: '14.5px', lineHeight: 1.6 }}>
                {upscAngle.pyqBullets.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            )}
            {upscAngle.preferredFormat && (
              <div style={{ fontSize: '13.5px', color: 'var(--text-secondary)', marginBottom: upscAngle.distractorPool.length > 0 ? '10px' : 0 }}>
                <strong>Likely Question Format:</strong> {upscAngle.preferredFormat}
              </div>
            )}
            {upscAngle.distractorPool.length > 0 && (
              <div>
                <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '8px' }}>
                  Common Exam Distractors to Watch Out For:
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {upscAngle.distractorPool.map((d, i) => (
                    <span
                      key={i}
                      style={{
                        padding: '5px 11px',
                        borderRadius: '8px',
                        fontSize: '13px',
                        background: 'rgba(220, 38, 38, 0.08)',
                        border: '1px solid rgba(220, 38, 38, 0.2)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {d}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* Linked Solved PYQs */}
        <section style={cardStyle}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '12px' }}>
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>
              Linked Solved UPSC Prelims PYQs
            </h2>
            <Link
              href={`/prelims/pyq?subject=${encodeURIComponent(place.subject || 'Geography')}`}
              style={{ fontSize: '13.5px', fontWeight: 700, color: '#2563eb', textDecoration: 'none' }}
            >
              Browse All {place.subject || 'Geography'} PYQs →
            </Link>
          </div>

          {linkedPyqs.length > 0 ? (
            <div style={{ display: 'grid', gap: '10px' }}>
              {linkedPyqs.map((pq) => (
                <Link
                  key={pq.id}
                  href={`/prelims/pyq/${pq.slug}`}
                  style={{
                    display: 'block',
                    padding: '12px 14px',
                    borderRadius: '10px',
                    border: '1px solid var(--border-color, rgba(148, 163, 184, 0.25))',
                    textDecoration: 'none',
                    color: 'inherit',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', marginBottom: '4px' }}>
                    <span style={{ fontSize: '12px', fontWeight: 700, color: '#2563eb' }}>
                      {pq.examName} {pq.examYear} · {pq.srcSubject}
                    </span>
                    <span style={{ fontSize: '12px', fontWeight: 700, color: '#2563eb' }}>
                      Solve &amp; Read Explanation →
                    </span>
                  </div>
                  <div style={{ fontSize: '14px', lineHeight: 1.55, color: 'var(--text-secondary)' }}>
                    {pq.shortStem}
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <p style={{ margin: 0, fontSize: '14.5px', color: 'var(--text-secondary)' }}>
              Practice related {place.subject || 'Geography'} mapping questions in the{' '}
              <Link href="/prelims/pyq?subject=Geography" style={{ color: '#2563eb', fontWeight: 600 }}>
                UPSC Prelims PYQ Archive
              </Link>.
            </p>
          )}
        </section>

        {/* Related Places in Same Region */}
        {relatedPlaces.length > 0 && (
          <section style={cardStyle}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '12px' }}>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>
                More {place.regionScope || 'Mapped'} Places in News
              </h2>
              <Link href="/atlas/places" style={{ fontSize: '13.5px', fontWeight: 700, color: '#2563eb', textDecoration: 'none' }}>
                View Full Places Directory ({place.regionScope || 'All'}) →
              </Link>
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                gap: '10px',
              }}
            >
              {relatedPlaces.map((rp) => (
                <Link
                  key={rp.id}
                  href={`/atlas/places/${rp.slug}`}
                  style={{
                    display: 'block',
                    padding: '12px 14px',
                    borderRadius: '10px',
                    border: '1px solid var(--border-color, rgba(148, 163, 184, 0.25))',
                    textDecoration: 'none',
                    color: 'inherit',
                  }}
                >
                  <div style={{ fontSize: '14.5px', fontWeight: 700, marginBottom: '4px' }}>{rp.place}</div>
                  <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                    {rp.placeType || rp.subject} · {formatLocationLine(rp.locatedIn, rp.regionScope)}
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        <FacultyByline />
      </div>
    </main>
  );
}
