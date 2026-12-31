import prisma from '@/lib/prisma'
import { generateQuestionSlug } from '@/lib/pyqSlug'
import { isIssueJsonPopulated, isJsonPopulated, isQuestionPopulated } from '@/lib/seo'
import { isAtlasPlaceIndexable } from '@/lib/atlasPlaces'
import geoChaptersIndex from '@/data/geo-reader/index.json'

function normalizeText(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function normalizeOptionsKey(options) {
  let opts = options
  if (typeof opts === 'string') {
    try {
      opts = JSON.parse(opts)
    } catch {
      return normalizeText(opts)
    }
  }
  if (Array.isArray(opts)) {
    return opts.map((o) => normalizeText(o?.text ?? o)).join('|')
  }
  return ''
}

function normalizeQuestionKey(q) {
  const stem = normalizeText(q?.stem)
  if (!stem) return ''
  return `${stem}::${normalizeOptionsKey(q?.options)}`
}

// Cache sitemap.xml for 24 hours so bot fetches consume 0 database compute
export const revalidate = 86400

export default async function sitemap() {
  const baseUrl = 'https://www.upscgpt.in'

  let issues = []
  let articles = []
  let streaks = []
  let places = []
  let questions = []

  try {
    ;[issues, articles, streaks, places, questions] = await Promise.all([
      prisma.issue.findMany({
        select: {
          slug: true,
          lastUpdatedAt: true,
          metadata: true,
          prelimsNote: true,
          mainsNote: true,
          cumulativeSummary: true,
        },
        where: { status: 'ACTIVE' },
      }),
      prisma.article.findMany({
        select: {
          id: true,
          publishedAt: true,
          createdAt: true,
          structuredData: true,
          rawContent: true,
        },
        where: { status: 'DONE' },
      }),
      prisma.newsStreak.findMany({
        select: { id: true, updatedAt: true },
        where: { status: 'ACTIVE' },
      }),
      prisma.placeInNews.findMany({
        select: {
          slug: true,
          updatedAt: true,
          tier: true,
          priority: true,
          staticFacts: true,
          newsTriggers: true,
          upscAngle: true,
        },
        where: { slug: { not: '' } },
      }),
      prisma.questionDraft.findMany({
        where: {
          status: 'PUBLISHED',
          contentStatus: { not: 'broken' },
        },
        select: {
          id: true,
          dedupHash: true,
          stem: true,
          options: true,
          correctLabel: true,
          explanationJson: true,
          explanation: true,
          contentStatus: true,
          examName: true,
          examYear: true,
          updatedAt: true,
          reviewedAt: true,
          createdAt: true,
        },
      }),
    ])
  } catch (err) {
    console.error('[sitemap] Database fetch warning:', err?.message || err)
  }

  // Consolidate all syllabus/topic nodes under the master /node/[slug] canonical route
  // to prevent self-cannibalization across /issues/[slug] and /mains/node/[slug]
  // Only include URLs where the JSON content columns are populated
  const nodeUrls = issues
    .filter((issue) => isIssueJsonPopulated(issue))
    .map((issue) => ({
      url: `${baseUrl}/node/${issue.slug}`,
      lastModified: issue.lastUpdatedAt,
      changeFrequency: 'weekly',
      priority: 0.85,
    }))

  const articleUrls = articles
    .filter((article) => isJsonPopulated(article.structuredData) || Boolean(article.rawContent?.trim()))
    .map((article) => ({
      url: `${baseUrl}/news/article/${article.id}`,
      lastModified: article.publishedAt || article.createdAt,
      changeFrequency: 'weekly',
      priority: 0.7,
    }))

  const streakUrls = streaks.map((streak) => ({
    url: `${baseUrl}/news/streak/${streak.id}`,
    lastModified: streak.updatedAt,
    changeFrequency: 'daily',
    priority: 0.8,
  }))

  const atlasUrls = places
    .filter(isAtlasPlaceIndexable)
    .map((p) => ({
      url: `${baseUrl}/atlas/places/${p.slug}`,
      lastModified: p.updatedAt,
      changeFrequency: 'weekly',
      priority: p.tier === 'master' || p.priority === 'High' ? 0.85 : 0.8,
    }))

  const dedupedPyqMap = new Map()
  for (const q of questions) {
    if (!isQuestionPopulated(q)) continue
    const key = `${q.examYear || ''}|${normalizeQuestionKey(q) || q.dedupHash || q.id}`
    const existing = dedupedPyqMap.get(key)
    if (!existing) {
      dedupedPyqMap.set(key, q)
      continue
    }
    const qHasJson = isJsonPopulated(q.explanationJson) ? 1 : 0
    const exHasJson = isJsonPopulated(existing.explanationJson) ? 1 : 0
    const qExpLen = (q.explanation || '').length
    const exExpLen = (existing.explanation || '').length
    const qTime = new Date(q.updatedAt || q.reviewedAt || q.createdAt || 0).getTime()
    const exTime = new Date(existing.updatedAt || existing.reviewedAt || existing.createdAt || 0).getTime()
    if (
      qHasJson > exHasJson ||
      (qHasJson === exHasJson && qExpLen > exExpLen) ||
      (qHasJson === exHasJson && qExpLen === exExpLen && qTime > exTime)
    ) {
      dedupedPyqMap.set(key, q)
    }
  }

  const pyqUrls = Array.from(dedupedPyqMap.values()).map((q) => ({
    url: `${baseUrl}/prelims/pyq/${generateQuestionSlug(q)}`,
    lastModified: q.updatedAt || q.reviewedAt || q.createdAt || new Date(),
    changeFrequency: 'monthly',
    priority: 0.85,
  }))

  return [
    {
      url: baseUrl,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 1,
    },
    {
      url: `${baseUrl}/prelims/pyq`,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 0.95,
    },
    {
      url: `${baseUrl}/prelims/geography`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.95,
    },
    {
      url: `${baseUrl}/prelims/analysis`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.95,
    },
    {
      url: `${baseUrl}/environment`,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 0.95,
    },
    {
      url: `${baseUrl}/environment/species`,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 0.95,
    },
    {
      url: `${baseUrl}/mains`,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/atlas`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/atlas/places`,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 0.95,
    },
    {
      url: `${baseUrl}/issues`,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/news`,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/about`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.85,
    },
    {
      url: `${baseUrl}/pricing`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    {
      url: `${baseUrl}/terms`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.5,
    },
    {
      url: `${baseUrl}/privacy`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.5,
    },
    {
      url: `${baseUrl}/refund-policy`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.5,
    },
    {
      url: `${baseUrl}/contact`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.6,
    },
    ...nodeUrls,
    ...articleUrls,
    ...streakUrls,
    ...atlasUrls,
    ...geoChaptersIndex.map((ch) => ({
      url: `${baseUrl}/prelims/geography/${ch.slug}`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.85,
    })),
    ...pyqUrls,
  ]
}
