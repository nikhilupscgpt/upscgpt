import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { createDecision, topChoiceEntries, DECISIONS_MODEL } from '@/lib/geminiDecisions';
import { getClientIp, rateLimit } from '@/lib/rateLimit';

const MAX_QUESTION_CHARS = 400;
const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;
const CACHE_TTL_MS = 60 * 60 * 1000;

const decisionCache = globalThis.__pyqDecisionCache || (globalThis.__pyqDecisionCache = new Map());
let cachedCatalog = null;

function buildCatalog() {
  if (cachedCatalog) return cachedCatalog;

  const dataPath = path.join(process.cwd(), 'public', 'pyq', 'data', 'questions.json');
  const raw = fs.readFileSync(dataPath, 'utf8');
  const questions = JSON.parse(raw);

  const subjectMap = {};
  const themeMap = {};
  const themeSubs = {};

  for (const q of questions) {
    if (q.subjectKey && q.subject && !subjectMap[q.subjectKey]) {
      subjectMap[q.subjectKey] = q.subject;
    }
    if (q.themeKey && q.theme) {
      if (!themeMap[q.themeKey]) {
        themeMap[q.themeKey] = {
          key: q.themeKey,
          subjectKey: q.subjectKey,
          subject: q.subject,
          theme: q.theme,
        };
        themeSubs[q.themeKey] = new Map();
      }
      if (q.sub && !/^general$/i.test(q.sub)) {
        const m = themeSubs[q.themeKey];
        m.set(q.sub, (m.get(q.sub) || 0) + 1);
      }
    }
  }

  const subjectCriteria = {};
  for (const [sKey, sName] of Object.entries(subjectMap)) {
    const cleanKey = String(sKey).trim();
    if (cleanKey.length >= 1 && cleanKey.length <= 128) {
      subjectCriteria[cleanKey] = sName;
    }
  }
  subjectCriteria.all_subjects = 'Question spans all subjects, the whole Prelims paper, or does not specify a subject.';

  const themeCriteria = {};
  for (const [tKey, info] of Object.entries(themeMap)) {
    const cleanKey = String(tKey).trim();
    if (cleanKey.length < 1 || cleanKey.length > 128) continue;
    const topSubs = [...(themeSubs[tKey]?.entries() || [])]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([sub]) => sub);
    themeCriteria[cleanKey] = topSubs.length
      ? `${info.subject}: ${info.theme} (${topSubs.join(', ')})`
      : `${info.subject}: ${info.theme}`;
  }
  themeCriteria.whole_subject_or_general =
    'Question asks about an entire subject, overall paper trends, or does not target a single specific syllabus theme.';

  cachedCatalog = {
    subjectMap,
    themeMap,
    subjectCriteria,
    themeCriteria,
  };
  return cachedCatalog;
}

const INTENT_CRITERIA = {
  always: 'Themes or topics asked almost every year consistently across UPSC Prelims papers.',
  ca: 'Current affairs vs static share or proportion of questions needing current-affairs knowledge.',
  compare: 'Compare weightage, trends, or difficulty between two subjects or two themes.',
  count: 'Exact number or count of PYQs in a subject, theme, or year range.',
  define_concept: 'Define, explain, or clarify a specific term, concept, article, treaty, or difference between terms.',
  formats: 'Question framing patterns/formats (Statement I-II, How many pairs correct, Match pairs, Assertion-Reason, Direct).',
  overview: 'General summary or overview of a subject or theme without a narrower question.',
  questions: 'Show, list, find, search, or display actual PYQ questions matching a topic, year, or keyword.',
  quiz: 'Quiz, test, or give interactive practice MCQs to the user.',
  repeated: 'Recurring concepts, repeatedly tested sub-topics, or frequently asked areas inside a subject or theme.',
  strategy: 'How to prepare, study plan, priority, or exam strategy for a subject or theme.',
  top: 'Rankings of top N heaviest or highest-weightage subjects, themes, or sub-topics.',
  trend: 'Whether weightage of a subject or theme is rising, falling, or changing over 2011–2026.',
  when: 'Which specific years or papers a theme or subject was asked, or when it was last asked.',
};

function getCache(key) {
  const hit = decisionCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > CACHE_TTL_MS) {
    decisionCache.delete(key);
    return null;
  }
  // Refresh LRU position
  decisionCache.delete(key);
  decisionCache.set(key, hit);
  return hit.value;
}

function setCache(key, value) {
  if (decisionCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = decisionCache.keys().next().value;
    if (oldestKey) decisionCache.delete(oldestKey);
  }
  decisionCache.set(key, { ts: Date.now(), value });
}

export async function POST(req) {
  try {
    const body = await req.json().catch(() => ({}));
    const rawQuestion = typeof body?.question === 'string' ? body.question.trim().slice(0, MAX_QUESTION_CHARS) : '';
    if (rawQuestion.length < 2) {
      return NextResponse.json({ ok: false, fallback: true, reason: 'short_question' }, { status: 400 });
    }

    const prevCtx = body?.context && typeof body.context === 'object' ? body.context : {};
    const prevSubjectKey = typeof prevCtx.subjectKey === 'string' ? prevCtx.subjectKey.slice(0, 80) : '';
    const prevThemeKey = typeof prevCtx.themeKey === 'string' ? prevCtx.themeKey.slice(0, 128) : '';
    const prevIntent = typeof prevCtx.intent === 'string' ? prevCtx.intent.slice(0, 40) : '';

    const ip = getClientIp(req);
    const rl = await rateLimit({
      bucket: 'pyq-decide',
      key: `ip:${ip}`,
      limit: RATE_LIMIT_MAX,
      windowMs: RATE_LIMIT_WINDOW_MS,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { ok: false, fallback: true, reason: 'rate_limited' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec || 600) } }
      );
    }

    const cacheKey = `${rawQuestion.toLowerCase()}|${prevSubjectKey}|${prevThemeKey}|${prevIntent}`;
    const cached = getCache(cacheKey);
    if (cached) {
      return NextResponse.json({
        ok: true,
        cached: true,
        latencyMs: 0,
        model: DECISIONS_MODEL,
        decision: cached,
        usage: null,
      });
    }

    const catalog = buildCatalog();

    const inputPayload = JSON.stringify({
      user_question: rawQuestion,
      previous_turn_context: {
        subject: prevCtx.subject || null,
        subjectKey: prevSubjectKey || null,
        theme: prevCtx.theme || null,
        themeKey: prevThemeKey || null,
        intent: prevIntent || null,
      },
    });

    const questions = {
      in_scope: {
        type: 'noul',
        instructions:
          'Is user_question related to UPSC Civil Services Prelims preparation, GS subjects, syllabus themes, PYQ trends/counts/analysis, exam concepts, or practice quizzes (including Hindi/Marathi/Hinglish phrasing)?',
        criteria: {
          true_description: 'Question is about UPSC Prelims syllabus, PYQs, trends, subjects, concepts, or quiz practice.',
          false_description: 'Clearly unrelated chatter, coding help, entertainment, or spam with no UPSC link.',
        },
      },
      engine: {
        type: 'choice',
        instructions: 'Which PrelimsGPT engine should answer user_question?',
        criteria: {
          stats:
            'Counts, trends (rising/falling), years asked, top/high-weightage themes, question formats, current-affairs share, subject/theme overviews, comparisons, study strategy, repeated concepts, or showing PYQs by topic/year.',
          tutor:
            'Defining or explaining a specific concept/term (e.g. "what is ...", "difference between ..."), quizzing/testing the student with MCQs, or explaining a specific PYQ solution/statement/option.',
        },
      },
      intent: {
        type: 'choice',
        instructions: 'What is the user primary goal in user_question?',
        criteria: INTENT_CRITERIA,
      },
      subject: {
        type: 'choice',
        instructions: 'Which UPSC Prelims GS subject does user_question focus on?',
        criteria: catalog.subjectCriteria,
      },
      theme: {
        type: 'choice',
        instructions: 'Which specific UPSC Prelims syllabus theme best matches user_question?',
        criteria: catalog.themeCriteria,
      },
      uses_previous_context: {
        type: 'noul',
        instructions:
          'Does user_question rely on, follow up on, or continue the subject or theme stored in previous_turn_context?',
        criteria: {
          true_description: 'Short follow-up like "in 2022?", "what about its trend?", "show them", or pronoun referring to previous_turn_context.',
          false_description: 'Self-contained question naming its own topic/subject or asking across all subjects.',
        },
      },
      needs_conceptual_explanation: {
        type: 'noul',
        instructions:
          'Is user_question asking for conceptual explanation, definition, or why/how reasoning beyond raw PYQ numbers or listing questions?',
        criteria: {
          true_description: 'Asks meaning, concept clarity, why/how something works, or conceptual distinction.',
          false_description: 'Purely asks for counts, trends, years, formats, top themes, quizzes, or a list of PYQs.',
        },
      },
    };

    const result = await createDecision({
      input: inputPayload,
      questions,
      feature: 'pyq-decide',
      timeoutMs: 4500,
    });

    if (!result.ok || !result.answers) {
      return NextResponse.json({
        ok: false,
        fallback: true,
        reason: result.reason || 'decisions_unavailable',
        latencyMs: result.latencyMs || 0,
      });
    }

    const a = result.answers;
    const inScopeProb = Number(a.in_scope?.noul ?? 1);
    const engineChoice = a.engine?.choice || 'stats';
    const engineConfidence = Number(a.engine?.confidence || 0);
    const intentChoice = a.intent?.choice || 'overview';
    const intentConfidence = Number(a.intent?.confidence || 0);

    const rawSubjectKey = a.subject?.choice;
    const subjectConfidence = Number(a.subject?.confidence || 0);
    let subjectKey =
      rawSubjectKey && rawSubjectKey !== 'all_subjects' && catalog.subjectMap[rawSubjectKey]
        ? rawSubjectKey
        : null;

    const rawThemeKey = a.theme?.choice;
    const themeConfidence = Number(a.theme?.confidence || 0);
    const themeKey =
      rawThemeKey && rawThemeKey !== 'whole_subject_or_general' && catalog.themeMap[rawThemeKey]
        ? rawThemeKey
        : null;

    const themeInfo = themeKey ? catalog.themeMap[themeKey] : null;
    if (!subjectKey && themeInfo && themeConfidence >= 0.45) {
      subjectKey = themeInfo.subjectKey;
    }

    const topThemes = topChoiceEntries(a.theme, 3, ['whole_subject_or_general'])
      .filter((entry) => catalog.themeMap[entry.key] && entry.prob >= 0.08)
      .map((entry) => ({
        key: entry.key,
        subjectKey: catalog.themeMap[entry.key].subjectKey,
        subject: catalog.themeMap[entry.key].subject,
        theme: catalog.themeMap[entry.key].theme,
        prob: Math.round(entry.prob * 1000) / 1000,
      }));

    const usesContextProb = Number(a.uses_previous_context?.noul ?? 0);
    const needsExplanationProb = Number(a.needs_conceptual_explanation?.noul ?? 0);

    const decision = {
      inScope: inScopeProb >= 0.3,
      inScopeProb: Math.round(inScopeProb * 1000) / 1000,
      engine: engineChoice,
      engineConfidence: Math.round(engineConfidence * 1000) / 1000,
      intent: intentChoice,
      intentConfidence: Math.round(intentConfidence * 1000) / 1000,
      subjectKey,
      subjectName: subjectKey ? catalog.subjectMap[subjectKey] : null,
      subjectConfidence: Math.round(subjectConfidence * 1000) / 1000,
      themeKey,
      themeName: themeInfo?.theme || null,
      themeSubjectKey: themeInfo?.subjectKey || null,
      themeConfidence: Math.round(themeConfidence * 1000) / 1000,
      topThemes,
      usesPreviousContext: usesContextProb >= 0.65,
      usesContextProb: Math.round(usesContextProb * 1000) / 1000,
      needsExplanation: needsExplanationProb >= 0.65,
      needsExplanationProb: Math.round(needsExplanationProb * 1000) / 1000,
    };

    setCache(cacheKey, decision);

    return NextResponse.json({
      ok: true,
      cached: false,
      latencyMs: result.latencyMs,
      model: result.model,
      decision,
      usage: result.usage,
    });
  } catch (err) {
    console.error('[POST /api/pyq/decide] Error:', err?.message || err);
    return NextResponse.json({
      ok: false,
      fallback: true,
      reason: 'server_error',
    });
  }
}
