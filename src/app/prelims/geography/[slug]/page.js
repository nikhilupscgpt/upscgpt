import fs from 'fs';
import path from 'path';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import chaptersIndex from '@/data/geo-reader/index.json';
import { safeJsonLd } from '@/lib/jsonLd';
import GeoPyqModalBridge from './GeoPyqModalBridge';
import '../geo-reader.css';

export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
  return chaptersIndex.map((c) => ({ slug: c.slug }));
}

function loadChapter(slug) {
  const safeSlug = String(slug || '').replace(/[^a-z0-9-]/g, '');
  if (!safeSlug) return null;
  const filePath = path.join(process.cwd(), 'src', 'data', 'geo-reader', 'chapters', `${safeSlug}.json`);
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const ch = loadChapter(slug);
  if (!ch) return { title: 'Chapter Not Found' };

  const canonicalUrl = `https://www.upscgpt.in/prelims/geography/${ch.slug}`;
  const description = `${ch.title} — ${ch.part} for UPSC Prelims 2027. ${ch.stats.words} words, ${ch.stats.tables} comparison tables, ${ch.stats.images} diagrams, and linked 2011–2026 solved PYQs.`;

  return {
    title: `${ch.title} | UPSC Prelims Geography Notes`,
    description,
    alternates: { canonical: canonicalUrl },
    robots: { index: true, follow: true },
    openGraph: {
      title: `${ch.title} | UPSC Prelims Geography`,
      description,
      url: canonicalUrl,
      siteName: 'UPSCGPT',
      type: 'article',
    },
  };
}

const PYQ_BRACKET_RE = /(\[(?:CSE|CDS)[^\]]+\])/g;

function renderRunText(text, pyqBySlug, blockPyqLinks, keyPrefix) {
  const parts = String(text || '').split(PYQ_BRACKET_RE);
  return parts.map((part, idx) => {
    if (part.startsWith('[') && part.endsWith(']') && /(CSE|CDS)\s+\d{4}/.test(part)) {
      const targetSlug = blockPyqLinks?.[part] || null;
      const targetPyq = targetSlug && pyqBySlug[targetSlug] ? pyqBySlug[targetSlug] : null;
      if (targetPyq) {
        return (
          <Link
            key={`${keyPrefix}-tag-${idx}`}
            href={`/prelims/pyq/${targetPyq.slug}`}
            data-pyq-slug={targetPyq.slug}
            className="gr-pyq-tag"
            title={`Quick preview ${targetPyq.exam} ${targetPyq.year} PYQ`}
          >
            {part}
          </Link>
        );
      }
      return (
        <span key={`${keyPrefix}-tag-${idx}`} className="gr-pyq-tag" style={{ cursor: 'default' }}>
          {part}
        </span>
      );
    }
    return <span key={`${keyPrefix}-txt-${idx}`}>{part}</span>;
  });
}

function renderRuns(runs, pyqBySlug, blockPyqLinks, keyPrefix) {
  if (!Array.isArray(runs)) return null;
  return runs.map((r, i) => {
    const content = renderRunText(r.t, pyqBySlug, blockPyqLinks, `${keyPrefix}-r${i}`);
    let node = content;
    if (r.v === 'superscript') node = <sup key={`${keyPrefix}-sup-${i}`}>{node}</sup>;
    else if (r.v === 'subscript') node = <sub key={`${keyPrefix}-sub-${i}`}>{node}</sub>;
    if (r.i) node = <em key={`${keyPrefix}-em-${i}`}>{node}</em>;
    if (r.b) node = <strong key={`${keyPrefix}-b-${i}`}>{node}</strong>;
    return <span key={`${keyPrefix}-w-${i}`}>{node}</span>;
  });
}

function renderTable(block, pyqBySlug, keyPrefix) {
  const rows = block.rows || [];
  if (rows.length === 0) return null;
  const blockLinks = block.pyqLinks || null;

  const renderRowCells = (row, rIdx, isHeader) =>
    row.map((cell, cIdx) => {
      if (cell.vmerge === 'continue') return null;
      let rowSpan = 1;
      if (cell.vmerge === 'restart') {
        for (let nr = rIdx + 1; nr < rows.length; nr++) {
          const nextCell = rows[nr]?.[cIdx];
          if (nextCell && nextCell.vmerge === 'continue') rowSpan++;
          else break;
        }
      }
      const CellTag = isHeader ? 'th' : 'td';
      return (
        <CellTag
          key={`${keyPrefix}-r${rIdx}-c${cIdx}`}
          colSpan={cell.colspan > 1 ? cell.colspan : undefined}
          rowSpan={rowSpan > 1 ? rowSpan : undefined}
        >
          {(cell.paras || []).map((pRuns, pIdx) => (
            <div key={`${keyPrefix}-r${rIdx}-c${cIdx}-p${pIdx}`} style={{ marginBottom: pIdx < cell.paras.length - 1 ? 4 : 0 }}>
              {renderRuns(pRuns, pyqBySlug, blockLinks, `${keyPrefix}-r${rIdx}-c${cIdx}-p${pIdx}`)}
            </div>
          ))}
        </CellTag>
      );
    });

  const headRow = rows[0];
  const bodyRows = rows.slice(1);

  return (
    <div key={keyPrefix} className="gr-table-wrap">
      <table className="gr-table">
        {headRow && (
          <thead>
            <tr>{renderRowCells(headRow, 0, true)}</tr>
          </thead>
        )}
        {bodyRows.length > 0 && (
          <tbody>
            {bodyRows.map((row, idx) => (
              <tr key={`${keyPrefix}-tr-${idx + 1}`}>{renderRowCells(row, idx + 1, false)}</tr>
            ))}
          </tbody>
        )}
      </table>
    </div>
  );
}

function renderFlowBlocks(blocks, pyqBySlug) {
  const out = [];
  let i = 0;

  while (i < blocks.length) {
    const b = blocks[i];

    if (b.type === 'bullet') {
      const listItems = [];
      while (i < blocks.length && blocks[i].type === 'bullet') {
        const cur = blocks[i];
        if (cur.level === 2 && listItems.length > 0) {
          listItems[listItems.length - 1].sub.push(cur);
        } else {
          listItems.push({ main: cur, sub: [] });
        }
        i++;
      }
      out.push(
        <ul key={`ul-${i}`}>
          {listItems.map((item, idx) => (
            <li key={`li-${i}-${idx}`}>
              {renderRuns(item.main.runs, pyqBySlug, item.main.pyqLinks || null, `li-${i}-${idx}`)}
              {item.sub.length > 0 && (
                <ul>
                  {item.sub.map((sb, sIdx) => (
                    <li key={`sub-${i}-${idx}-${sIdx}`}>
                      {renderRuns(sb.runs, pyqBySlug, sb.pyqLinks || null, `sub-${i}-${idx}-${sIdx}`)}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    if (b.type === 'h2') {
      out.push(<h2 key={`h2-${i}`}>{b.text}</h2>);
    } else if (b.type === 'h3') {
      out.push(<h3 key={`h3-${i}`}>{b.text}</h3>);
    } else if (b.type === 'callout') {
      out.push(
        <div key={`callout-${i}`} className="gr-callout">
          {renderRuns(b.runs, pyqBySlug, b.pyqLinks || null, `callout-${i}`)}
        </div>
      );
    } else if (b.type === 'p') {
      out.push(<p key={`p-${i}`}>{renderRuns(b.runs, pyqBySlug, b.pyqLinks || null, `p-${i}`)}</p>);
    } else if (b.type === 'table') {
      out.push(renderTable(b, pyqBySlug, `tbl-${i}`));
    } else if (b.type === 'image') {
      out.push(
        <figure key={`img-${i}`} className="gr-figure">
          <img src={b.src} alt={b.alt} loading="lazy" />
        </figure>
      );
    }
    i++;
  }

  return out;
}

export default async function GeographyChapterPage({ params }) {
  const { slug } = await params;
  const ch = loadChapter(slug);
  if (!ch) notFound();

  const curIdx = chaptersIndex.findIndex((c) => c.slug === ch.slug);
  const prevCh = curIdx > 0 ? chaptersIndex[curIdx - 1] : null;
  const nextCh = curIdx >= 0 && curIdx < chaptersIndex.length - 1 ? chaptersIndex[curIdx + 1] : null;

  const pyqBySlug = {};
  for (const p of ch.linkedPyqs || []) {
    if (p?.slug) pyqBySlug[p.slug] = p;
  }

  const canonicalUrl = `https://www.upscgpt.in/prelims/geography/${ch.slug}`;
  const articleSchema = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: ch.title,
    url: canonicalUrl,
    author: { '@type': 'Organization', name: 'UPSCGPT' },
    publisher: { '@type': 'Organization', name: 'UPSCGPT', url: 'https://www.upscgpt.in' },
  };
  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://www.upscgpt.in' },
      { '@type': 'ListItem', position: 2, name: 'Geography Reading Material', item: 'https://www.upscgpt.in/prelims/geography' },
      { '@type': 'ListItem', position: 3, name: ch.title, item: canonicalUrl },
    ],
  };

  return (
    <main className="gr-shell">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(articleSchema) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbSchema) }} />

      <nav className="gr-crumb" aria-label="Breadcrumb">
        <Link href="/">Home</Link>
        <span>›</span>
        <Link href="/prelims/geography">Geography</Link>
        <span>›</span>
        <span>{ch.part}</span>
        <span>›</span>
        <strong>{ch.chapterLabel}</strong>
      </nav>

      <header className="gr-card">
        <div className="gr-kicker">{ch.kicker} · {ch.chapterLabel}</div>
        <h1 className="gr-title">{ch.title}</h1>
        <div className="gr-meta-row">
          <span>
            {ch.stats.readMinutes} min read · {ch.stats.words.toLocaleString()} words · {ch.stats.tables} tables · {ch.stats.images} diagrams
          </span>
          <Link href="/prelims/pyq/practice?subject=Geography&mode=practice&n=20" className="gr-cta-btn">
            Practice Geography PYQs →
          </Link>
        </div>

        {Array.isArray(ch.linkedPlaces) && ch.linkedPlaces.length > 0 && (
          <div className="gr-chips">
            <span style={{ color: 'var(--text-secondary)', fontWeight: 700 }}>Linked Atlas Places:</span>
            {ch.linkedPlaces.map((pl) => (
              <Link key={pl.slug} href={`/atlas/places/${pl.slug}`} className="gr-chip">
                {pl.place}
              </Link>
            ))}
          </div>
        )}
      </header>

      <GeoPyqModalBridge pyqs={ch.linkedPyqs || []}>
        <article className="gr-card gr-article">
          {renderFlowBlocks(ch.blocks, pyqBySlug)}

          {Array.isArray(ch.linkedPyqs) && ch.linkedPyqs.length > 0 && (
            <section id="chapter-pyqs" style={{ marginTop: 32, paddingTop: 20, borderTop: '1px solid var(--border-color)' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <h2 style={{ margin: 0, borderBottom: 'none', paddingBottom: 0 }}>
                  Solved Prelims PYQs Linked to This Chapter
                </h2>
                <Link
                  href="/prelims/pyq/practice?subject=Geography&mode=practice&n=20"
                  style={{ fontSize: 13, fontWeight: 700, color: '#2563eb', textDecoration: 'none' }}
                >
                  Launch Practice Mode →
                </Link>
              </div>
              <div className="gr-pyq-grid">
                {ch.linkedPyqs.map((q) => (
                  <Link
                    key={q.slug}
                    href={`/prelims/pyq/${q.slug}`}
                    data-pyq-slug={q.slug}
                    className="gr-pyq-item"
                  >
                    <div style={{ fontSize: 11.5, fontWeight: 800, color: '#2563eb', marginBottom: 4 }}>
                      {q.exam} {q.year} · {q.topic}
                    </div>
                    <div style={{ fontSize: 13, lineHeight: 1.45, color: 'var(--text-primary)' }}>
                      {q.stem}
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </article>
      </GeoPyqModalBridge>

      <nav className="gr-nav-footer" aria-label="Chapter navigation">
        {prevCh ? (
          <Link href={`/prelims/geography/${prevCh.slug}`} className="gr-nav-link">
            ← {prevCh.chapterLabel}: {prevCh.title}
          </Link>
        ) : (
          <Link href="/prelims/geography" className="gr-nav-link">
            ← All 51 Geography Chapters
          </Link>
        )}

        <Link href="/prelims/geography" className="gr-chip">
          Chapter Index ({curIdx + 1} / {chaptersIndex.length})
        </Link>

        {nextCh ? (
          <Link href={`/prelims/geography/${nextCh.slug}`} className="gr-nav-link">
            {nextCh.chapterLabel}: {nextCh.title} →
          </Link>
        ) : (
          <Link href="/prelims/geography" className="gr-nav-link">
            Back to Geography Hub →
          </Link>
        )}
      </nav>
    </main>
  );
}
