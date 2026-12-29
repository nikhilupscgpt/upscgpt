import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

const APP_BASE = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'https://www.upscgpt.in';

const SUBJECT_MAP = {
  econ: 'Economy',
  economy: 'Economy',
  polity: 'Indian Polity',
  env: 'Environment',
  environment: 'Environment',
  geo: 'Geography',
  geography: 'Geography',
  agri: 'Agriculture',
  agriculture: 'Agriculture',
  modern: 'Modern History',
  'modern-history': 'Modern History',
  sci: 'Science & Technology',
  snt: 'Science & Technology',
  art: 'Art & Culture',
  ancient: 'Ancient History',
  medieval: 'Medieval History',
};

// Syllabus-ordered chapter lists matching Blue Book chapter numbering (01..N)
const SUBJECT_CHAPTERS = {
  Economy: [
    'Basic Economic Concepts',
    'National Income & Growth',
    'Inflation',
    'Planning',
    'Poverty, Unemployment & Human Development',
    'Banking & RBI',
    'Monetary Policy',
    'Capital Markets & Financial Instruments',
    'Fiscal Policy & Budget',
    'Taxation & GST',
    'Balance of Payments & Exchange Rate',
    'International Economic Organisations & Trade',
    'Foreign Investment',
    'Industry & Infrastructure',
    'Social Sector Schemes',
  ],
  'Indian Polity': [
    'Political Theory & Concepts',
    'Schedules of the Constitution',
    'Citizenship',
    'Fundamental Rights',
    'Directive Principles of State Policy',
    'Constitutional Amendments',
    'Scheduled & Tribal Areas',
    'President',
    'Governor',
    'Parliament',
    'Supreme Court',
    'Comptroller and Auditor General',
    'Statutory & Non-Constitutional Bodies',
    'Elections & Representation',
    'Miscellaneous',
    'International Organisations & Relations',
  ],
  Environment: [
    'Ecology & Ecosystems',
    'Biodiversity & Conservation',
    'Environmental Pollution',
    'Climate Change',
    'Environmental Laws, Policies & Institutions',
  ],
  Geography: [
    'Universe & Solar System',
    'Geomorphology',
    'Climatology',
    'Oceanography',
    'Agriculture & Resources',
    'Indian Physiography & Drainage',
    'World Geography & Places',
    'Soils & Natural Vegetation',
    'Industry, Transport & Trade',
    'Population & Human Geography',
  ],
  Agriculture: [
    'Soil, Fertilizers & Farming Practices',
    'Major Crops',
    'Cropping Patterns & Systems',
    'Irrigation & Water Management',
    'Agriculture & Economy',
    'Agricultural Pricing & Procurement (MSP)',
    'Agricultural Credit & Schemes',
    'Agricultural Marketing & Trade',
  ],
  'Modern History': [
    'Advent of Europeans & British Expansion',
    'Revolt of 1857, Tribal & Peasant Movements',
    'Socio-Religious Reform Movements',
    'Early Nationalism & Congress (1885-1919)',
    'Gandhian Era & Mass Movements (1915-1947)',
    'Constitutional & Administrative Developments',
    'Personalities, Press & Culture',
    'Miscellaneous',
  ],
};

async function resolveTopicForChapter(subject, chapterIndex1Based) {
  const staticList = SUBJECT_CHAPTERS[subject];
  if (staticList && staticList[chapterIndex1Based - 1]) {
    return staticList[chapterIndex1Based - 1];
  }
  const rows = await prisma.questionDraft.findMany({
    where: {
      status: 'PUBLISHED',
      srcSubject: subject,
      examName: { in: ['UPSC CSE Pre', 'UPSC_CSE_PRE'] },
    },
    select: { srcTopic: true },
  });
  const topics = Array.from(new Set(rows.map((r) => r.srcTopic || 'Miscellaneous'))).sort();
  return topics[chapterIndex1Based - 1] || null;
}

export async function GET(_req, { params }) {
  const { code } = await params;
  const raw = decodeURIComponent(String(code || '')).trim().toLowerCase();

  // Match <subj>-<ch> (e.g. econ-06) or <subj> (e.g. econ)
  const chMatch = raw.match(/^([a-z-]+)-(\d{1,2})$/);
  const subjKey = chMatch ? chMatch[1] : raw;
  const chNum = chMatch ? Number.parseInt(chMatch[2], 10) : null;
  const subject = SUBJECT_MAP[subjKey];

  if (!subject) {
    return NextResponse.redirect(`${APP_BASE}/prelims/pyq?utm_source=bluebook&utm_medium=qr&utm_campaign=bb_fallback`, 302);
  }

  const url = new URL(`${APP_BASE}/prelims/pyq`);
  url.searchParams.set('subject', subject);
  url.searchParams.set('utm_source', 'bluebook');
  url.searchParams.set('utm_medium', 'qr');

  if (chNum && chNum >= 1) {
    const topic = await resolveTopicForChapter(subject, chNum).catch(() => null);
    if (topic) {
      url.searchParams.set('topic', topic);
    }
    url.searchParams.set('utm_campaign', `bb_${subjKey}_ch${String(chNum).padStart(2, '0')}`);
  } else {
    url.searchParams.set('utm_campaign', `bb_${subjKey}_cover`);
  }

  return NextResponse.redirect(url.toString(), 302);
}
