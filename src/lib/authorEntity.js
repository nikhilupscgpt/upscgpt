export const FOUNDER_PERSON_ID = 'https://www.upscgpt.in/about#nikhil-wandhe';
export const FOUNDER_ABOUT_URL = 'https://www.upscgpt.in/about';

export const FOUNDER_PERSON_SCHEMA = {
  '@type': 'Person',
  '@id': FOUNDER_PERSON_ID,
  name: 'Nikhil Wandhe',
  jobTitle: 'Founder & Academic Lead — Faculty for UPSC',
  description:
    'Founder and Academic Lead at UPSCGPT with 8 years of teaching experience mentoring UPSC Civil Services (CSE) aspirants across Geography, Environment, Ethics, and Current Affairs. Author of A Textbook of Geography of India (Physical, Human and Economic Geography).',
  url: FOUNDER_ABOUT_URL,
  worksFor: {
    '@type': 'Organization',
    name: 'UPSCGPT',
    url: 'https://www.upscgpt.in',
  },
  knowsAbout: [
    'Geography',
    'Environment',
    'Ethics',
    'Current Affairs',
    'UPSC Prelims PYQ Analysis',
  ],
  sameAs: [
    'https://www.upscgpt.in',
    'https://upscgpt.in',
    'https://www.youtube.com/@UPSC_GPT_COM',
    'https://www.instagram.com/upscgpt.in/',
  ],
};

/**
 * Compact Person reference for Article, QAPage, and WebPage JSON-LD blocks.
 */
export function buildAuthorPersonRef() {
  return {
    '@type': 'Person',
    '@id': FOUNDER_PERSON_ID,
    name: 'Nikhil Wandhe',
    jobTitle: 'Founder & Academic Lead — Faculty for UPSC',
    url: FOUNDER_ABOUT_URL,
  };
}

/**
 * Normalizes OCR/stem artifacts such as stray ordinal quotes (e.g. 26" -> 26th)
 * and strips unmatched ASCII double quotes for clean HTML <title>, <h1>, and JSON-LD.
 */
export function sanitizeSeoHeadline(text) {
  if (!text || typeof text !== 'string') return '';
  let s = text
    .replace(/(\d+)"(?=\s|$|[,.:;)\]])/g, (_, numStr) => {
      const n = parseInt(numStr, 10);
      const mod100 = n % 100;
      if (mod100 >= 11 && mod100 <= 13) return `${numStr}th`;
      const mod10 = n % 10;
      if (mod10 === 1) return `${numStr}st`;
      if (mod10 === 2) return `${numStr}nd`;
      if (mod10 === 3) return `${numStr}rd`;
      return `${numStr}th`;
    })
    .replace(/[\u201C\u201D]/g, '"');

  const quoteCount = (s.match(/"/g) || []).length;
  if (quoteCount % 2 !== 0) {
    s = s.replace(/"/g, '');
  }
  return s.replace(/\s+/g, ' ').trim();
}

const SUBJECT_REFERENCE_MAP = {
  'indian polity': {
    ncert: 'NCERT Class XI — Indian Constitution at Work & Political Theory',
    standardBook: 'M. Laxmikanth — Indian Polity',
  },
  geography: {
    ncert: 'NCERT Class XI–XII — Fundamentals of Physical Geography & India: Physical Environment',
    standardBook: 'Nikhil Wandhe — A Textbook of Geography of India; G.C. Leong — Certificate Physical and Human Geography',
  },
  environment: {
    ncert: 'NCERT Class XII Biology (Ecology Chapters 13–16)',
    standardBook: 'Shankar IAS Environment; MoEFCC & IUCN Official Compendiums',
  },
  agriculture: {
    ncert: 'NCERT Class X & XII — Contemporary India II & India People and Economy (Agriculture Chapters)',
    standardBook: 'Nikhil Wandhe — A Textbook of Geography of India (Agricultural Geography); ICAR & Economic Survey Reports',
  },
  economy: {
    ncert: 'NCERT Class XI–XII — Indian Economic Development & Introductory Macroeconomics',
    standardBook: 'Ramesh Singh / Vivek Singh — Indian Economy; Union Budget & Economic Survey',
  },
  'modern history': {
    ncert: 'NCERT Class XII — Themes in Indian History Part III; Bipan Chandra (Old NCERT)',
    standardBook: 'Rajiv Ahir (Spectrum) — A Brief History of Modern India',
  },
  'ancient history': {
    ncert: 'NCERT Class VI & XII — Our Pasts I & Themes in Indian History Part I; R.S. Sharma (Old NCERT)',
    standardBook: 'R.S. Sharma — India’s Ancient Past; Upinder Singh',
  },
  'medieval history': {
    ncert: 'NCERT Class VII & XII — Our Pasts II & Themes in Indian History Part II; Satish Chandra (Old NCERT)',
    standardBook: 'Satish Chandra — History of Medieval India',
  },
  'art & culture': {
    ncert: 'NCERT Class XI — An Introduction to Indian Art (Part I)',
    standardBook: 'Nitin Singhania — Indian Art and Culture; CCRT Portal',
  },
  'science & technology': {
    ncert: 'NCERT Class VI–X Science & Class XII Biology (Biotechnology Chapters)',
    standardBook: 'ISRO / DST / PIB Official Releases & Current Science Compendiums',
  },
};

function extractExplicitSourceFromText(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const match = raw.match(/(?:NCERT\s+Class\s+[IVX0-9]+[^.;\n]{0,90})/i);
  return match ? match[0].trim() : null;
}

/**
 * Extracts a safe public "Standard Reference & NCERT Source" block from PYQ metadata
 * without leaking gated PRO deep-dive explanations.
 */
export function extractStandardReferenceBlock(q) {
  if (!q) return null;
  const subjectKey = (q.srcSubject || '').toLowerCase().trim();
  const mapped =
    SUBJECT_REFERENCE_MAP[subjectKey] || {
      ncert: 'NCERT Class VI–XII Core UPSC Foundation Series',
      standardBook: 'Standard UPSC Reference Textbooks & Official Government Sources',
    };

  let explicitNcert = null;
  if (q.explanationJson && typeof q.explanationJson === 'object') {
    explicitNcert =
      q.explanationJson.ncertRef ||
      q.explanationJson.ncertSource ||
      q.explanationJson.source ||
      null;
  }
  if (!explicitNcert && typeof q.explanation === 'string') {
    explicitNcert = extractExplicitSourceFromText(q.explanation);
  }

  return {
    ncert: explicitNcert || mapped.ncert,
    standardBook: mapped.standardBook,
    topic: q.srcTopic || null,
  };
}
