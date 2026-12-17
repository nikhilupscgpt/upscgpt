import { unstable_cache } from 'next/cache';
import prisma from '@/lib/prisma';
import { generateQuestionSlug } from '@/lib/pyqSlug';
import { stripBoilerplateFromStem } from '@/lib/seo';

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

/**
 * Formats locatedIn JSON ({ country, stateOrProvince, district, placeLine }) into a readable line.
 */
export function formatLocationLine(locatedIn, regionScope = '') {
  let loc = locatedIn;
  if (typeof loc === 'string') {
    try {
      loc = JSON.parse(loc);
    } catch {
      return loc.trim() || regionScope || 'India / World';
    }
  }
  if (!loc || typeof loc !== 'object') {
    return regionScope || 'Global / Regional';
  }
  if (loc.placeLine && typeof loc.placeLine === 'string') {
    return loc.placeLine.trim();
  }
  const parts = [loc.district, loc.stateOrProvince, loc.country]
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter(Boolean);
  return [...new Set(parts)].join(', ') || regionScope || 'Global / Regional';
}

/**
 * Formats lat/lng numbers into a clean N/S, E/W coordinate string.
 */
export function formatCoordinates(lat, lng, coordinates) {
  let la = typeof lat === 'number' && Number.isFinite(lat) ? lat : null;
  let ln = typeof lng === 'number' && Number.isFinite(lng) ? lng : null;
  if ((la === null || ln === null) && coordinates) {
    let c = coordinates;
    if (typeof c === 'string') {
      try {
        c = JSON.parse(c);
      } catch {
        c = null;
      }
    }
    if (c && typeof c === 'object') {
      if (typeof c.lat === 'number' && Number.isFinite(c.lat)) la = c.lat;
      if (typeof c.lng === 'number' && Number.isFinite(c.lng)) ln = c.lng;
    }
  }
  if (la === null || ln === null) return null;
  const latDir = la >= 0 ? 'N' : 'S';
  const lngDir = ln >= 0 ? 'E' : 'W';
  return {
    lat: la,
    lng: ln,
    label: `${Math.abs(la).toFixed(2)}°${latDir}, ${Math.abs(ln).toFixed(2)}°${lngDir}`,
  };
}

/**
 * Safely normalizes PlaceInNews.newsTriggers JSON into an array of { date, source, url, newsHook }.
 */
export function parseNewsTriggers(newsTriggers) {
  let raw = newsTriggers;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return raw.trim() ? [{ date: '', source: '', url: '', newsHook: raw.trim() }] : [];
    }
  }
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => item && (item.newsHook || item.hook || item.title))
    .map((item) => ({
      date: typeof item.date === 'string' ? item.date.trim() : '',
      source: typeof item.source === 'string' ? item.source.trim() : '',
      url: typeof item.url === 'string' ? item.url.trim() : '',
      newsHook: String(item.newsHook || item.hook || item.title || '').trim(),
    }));
}

/**
 * Safely normalizes PlaceInNews.upscAngle JSON.
 */
export function parseUpscAngle(upscAngle) {
  let raw = upscAngle;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return raw.trim() ? { framing: raw.trim(), pyqBullets: [], distractorPool: [], preferredFormat: '' } : null;
    }
  }
  if (!raw || typeof raw !== 'object') return null;
  const framing = typeof raw.framing === 'string' ? raw.framing.trim() : '';
  const preferredFormat = typeof raw.preferredFormat === 'string' ? raw.preferredFormat.trim() : '';
  const pyqBullets = Array.isArray(raw.pyqBullets)
    ? raw.pyqBullets.map((b) => String(b || '').trim()).filter(Boolean)
    : [];
  const distractorPool = Array.isArray(raw.distractorPool)
    ? raw.distractorPool.map((d) => String(d || '').trim()).filter(Boolean)
    : [];
  if (!framing && !preferredFormat && pyqBullets.length === 0 && distractorPool.length === 0) {
    return null;
  }
  return { framing, preferredFormat, pyqBullets, distractorPool };
}

function toPyqSummary(q, fallbackSubject = 'Geography') {
  const cleanStem = stripBoilerplateFromStem(q.stem || '') || String(q.stem || '').replace(/\s+/g, ' ').trim();
  return {
    id: q.id,
    slug: generateQuestionSlug(q),
    examName: q.examName || q.exam || 'UPSC CSE Pre',
    examYear: q.examYear || '',
    srcSubject: q.srcSubject || q.subject || fallbackSubject,
    shortStem: cleanStem.length > 140 ? `${cleanStem.slice(0, 140).trim()}…` : cleanStem,
  };
}

/**
 * Content-based SEO gate: requires a non-empty slug, at least 1 static fact,
 * and either UPSC angle framing or news triggers so draft placeholders stay noindex.
 */
export function isAtlasPlaceIndexable(place) {
  if (!place || !String(place.slug || '').trim()) return false;
  const factCount = Array.isArray(place.staticFacts)
    ? place.staticFacts.filter((f) => String(f || '').trim().length > 0).length
    : 0;
  if (factCount < 1) return false;
  const hasAngle = Boolean(parseUpscAngle(place.upscAngle));
  const hasTriggers = parseNewsTriggers(place.newsTriggers).length > 0;
  return hasAngle || hasTriggers;
}

export const getAllAtlasPlaces = unstable_cache(
  async () => {
    const rows = await prisma.placeInNews.findMany({
      where: {
        slug: { not: '' },
      },
      select: {
        id: true,
        pinId: true,
        slug: true,
        date: true,
        targetExamYear: true,
        subject: true,
        mapCategory: true,
        priority: true,
        place: true,
        aliases: true,
        placeType: true,
        regionScope: true,
        locatedIn: true,
        lat: true,
        lng: true,
        tier: true,
        isCurated: true,
        updatedAt: true,
        staticFacts: true,
        newsTriggers: true,
        upscAngle: true,
      },
      orderBy: [{ isCurated: 'desc' }, { date: 'desc' }, { place: 'asc' }],
    });
    return rows
      .filter(isAtlasPlaceIndexable)
      .map(({ staticFacts, newsTriggers, upscAngle, ...rest }) => rest);
  },
  ['atlas-places-list-v2'],
  { revalidate: 86400, tags: ['atlas-places'] }
);

export const getAtlasPlaceBySlug = unstable_cache(
  async (slug) => {
    const cleanSlug = decodeURIComponent(String(slug || '')).trim();
    if (!cleanSlug) return null;

    const place = await prisma.placeInNews.findUnique({
      where: { slug: cleanSlug },
    });
    if (!place) return null;

    const codes = Array.isArray(place.similarPYQ)
      ? [...new Set(place.similarPYQ.map((c) => String(c || '').trim()).filter(Boolean))]
      : [];

    const linkedPyqs = [];
    const seenSlugs = new Set();

    const addPyq = (summary) => {
      if (!summary || !summary.slug || seenSlugs.has(summary.slug)) return;
      if (linkedPyqs.length >= 8) return;
      seenSlugs.add(summary.slug);
      linkedPyqs.push(summary);
    };

    if (codes.length > 0) {
      const directDrafts = await prisma.questionDraft.findMany({
        where: {
          contentStatus: { not: 'broken' },
          OR: [{ dedupHash: { in: codes } }, { id: { in: codes } }],
        },
        select: {
          id: true,
          dedupHash: true,
          examName: true,
          examYear: true,
          questionNo: true,
          srcSubject: true,
          stem: true,
        },
      });

      const matchedCodeSet = new Set();
      for (const d of directDrafts) {
        matchedCodeSet.add(d.dedupHash);
        matchedCodeSet.add(d.id);
        addPyq(toPyqSummary(d, place.subject));
      }

      const missingCodes = codes.filter((c) => !matchedCodeSet.has(c));
      if (missingCodes.length > 0 && linkedPyqs.length < 8) {
        const [legacyQuestions, mappingPyqs] = await Promise.all([
          prisma.question.findMany({
            where: {
              OR: [{ dedupHash: { in: missingCodes } }, { id: { in: missingCodes } }],
            },
            select: {
              id: true,
              dedupHash: true,
              examName: true,
              examYear: true,
              stem: true,
              options: true,
              subject: { select: { name: true } },
            },
          }),
          prisma.mappingPyq.findMany({
            where: { id: { in: missingCodes } },
            select: {
              id: true,
              exam: true,
              examYear: true,
              subject: true,
              stem: true,
              options: true,
              question: {
                select: {
                  id: true,
                  dedupHash: true,
                  examName: true,
                  examYear: true,
                  stem: true,
                  options: true,
                },
              },
            },
          }),
        ]);

        const fallbackSources = [
          ...legacyQuestions,
          ...mappingPyqs.map((m) => m.question || {
            id: m.id,
            dedupHash: m.id,
            examName: m.exam,
            examYear: m.examYear,
            srcSubject: m.subject,
            stem: m.stem,
            options: m.options,
          }),
        ];

        const years = [...new Set(fallbackSources.map((s) => s.examYear).filter(Boolean))];
        const yearDrafts = years.length > 0
          ? await prisma.questionDraft.findMany({
              where: {
                examYear: { in: years },
                contentStatus: { not: 'broken' },
              },
              select: {
                id: true,
                dedupHash: true,
                examName: true,
                examYear: true,
                srcSubject: true,
                stem: true,
                options: true,
                explanation: true,
                explanationJson: true,
              },
            })
          : [];

        for (const src of fallbackSources) {
          if (linkedPyqs.length >= 8) break;
          const srcKey = normalizeQuestionKey(src);
          const srcStem = normalizeText(src.stem);
          let matched = yearDrafts.filter(
            (d) =>
              (!src.examYear || d.examYear === src.examYear) &&
              normalizeQuestionKey(d) === srcKey
          );
          if (matched.length === 0 && srcStem.length >= 75) {
            const stemOnly = yearDrafts.filter(
              (d) =>
                (!src.examYear || d.examYear === src.examYear) &&
                normalizeText(d.stem) === srcStem
            );
            if (stemOnly.length === 1) matched = stemOnly;
          }
          if (matched.length > 0) {
            matched.sort((a, b) => {
              const aj = a.explanationJson != null ? 1 : 0;
              const bj = b.explanationJson != null ? 1 : 0;
              if (bj !== aj) return bj - aj;
              return (b.explanation || '').length - (a.explanation || '').length;
            });
            addPyq(toPyqSummary(matched[0], place.subject));
          }
        }
      }
    }

    const regionPool = await prisma.placeInNews.findMany({
      where: {
        id: { not: place.id },
        slug: { not: '' },
        regionScope: place.regionScope || 'India',
      },
      take: 30,
      orderBy: [{ isCurated: 'desc' }, { date: 'desc' }],
      select: {
        id: true,
        slug: true,
        place: true,
        placeType: true,
        regionScope: true,
        locatedIn: true,
        subject: true,
        mapCategory: true,
        date: true,
      },
    });

    const placeCats = new Set(Array.isArray(place.mapCategory) ? place.mapCategory : []);
    regionPool.sort((a, b) => {
      const aOverlap = (a.mapCategory || []).filter((c) => placeCats.has(c)).length;
      const bOverlap = (b.mapCategory || []).filter((c) => placeCats.has(c)).length;
      const aSubj = a.subject === place.subject ? 1 : 0;
      const bSubj = b.subject === place.subject ? 1 : 0;
      if (bOverlap !== aOverlap) return bOverlap - aOverlap;
      if (bSubj !== aSubj) return bSubj - aSubj;
      return String(b.date || '').localeCompare(String(a.date || ''));
    });

    return {
      place,
      linkedPyqs,
      relatedPlaces: regionPool.slice(0, 6),
    };
  },
  ['atlas-place-detail-v1'],
  { revalidate: 86400, tags: ['atlas-places'] }
);
