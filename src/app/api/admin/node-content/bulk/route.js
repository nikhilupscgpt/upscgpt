import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireApiRole } from '@/lib/security/requireRole';
import prisma from '@/lib/prisma';

function parseIncomingPayload(body) {
  if (Array.isArray(body.items)) return body.items;
  if (Array.isArray(body.nodes)) return body.nodes;

  if (typeof body.rawText === 'string') {
    const trimmed = body.rawText.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      const parsed = JSON.parse(trimmed);
      if (!Array.isArray(parsed)) throw new Error('JSON array expected');
      return parsed;
    }
    if (trimmed.startsWith('{') && !trimmed.includes('\n{')) {
      try {
        return [JSON.parse(trimmed)];
      } catch {
        // Fall through to line-by-line JSONL parsing
      }
    }
    const lines = trimmed.split('\n').map((l) => l.trim()).filter(Boolean);
    return lines.map((line, idx) => {
      try {
        return JSON.parse(line);
      } catch (err) {
        throw new Error(`JSONL parse error on line ${idx + 1}: ${err.message}`);
      }
    });
  }

  return [];
}

function normalizeTextField(val) {
  if (val === undefined || val === null) return undefined;
  if (Array.isArray(val)) {
    return val.map((item) => `- ${String(item).trim()}`).join('\n');
  }
  return String(val);
}

function normalizeJsonArrayField(val) {
  if (val === undefined || val === null) return undefined;
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    const lines = val
      .split('\n')
      .map((l) => l.replace(/^\s*[-*•]\s*/, '').trim())
      .filter(Boolean);
    return lines;
  }
  return [val];
}

export async function POST(req) {
  try {
    const auth = await requireApiRole(['ADMIN']);
    if (auth.response) return auth.response;
    const session = auth.session;

    const body = await req.json();
    const mode = body.mode || 'upsert'; // 'upsert' | 'update_only' | 'insert_only'

    let items;
    try {
      items = parseIncomingPayload(body);
    } catch (parseErr) {
      return NextResponse.json({ error: parseErr.message }, { status: 400 });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ error: 'No valid reading material items provided.' }, { status: 400 });
    }

    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const errors = [];
    const updatedSlugs = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const label = `Item #${i + 1}`;

      try {
        if (!item || typeof item !== 'object') {
          errors.push(`${label}: Expected JSON object`);
          continue;
        }

        const issueId = item.issueId || item.nodeId || item.id;
        const slug = item.slug ? String(item.slug).trim() : null;
        const title = item.title ? String(item.title).trim() : null;

        let issue = null;
        if (issueId) {
          issue = await prisma.issue.findUnique({
            where: { id: String(issueId) },
            include: { nodeContent: true },
          });
        }
        if (!issue && slug) {
          issue = await prisma.issue.findUnique({
            where: { slug },
            include: { nodeContent: true },
          });
        }
        if (!issue && title) {
          issue = await prisma.issue.findFirst({
            where: { title: { equals: title, mode: 'insensitive' } },
            include: { nodeContent: true },
          });
        }

        if (!issue) {
          errors.push(`${label}: Target syllabus node not found (slug=${slug || 'none'}, issueId=${issueId || 'none'}, title=${title || 'none'})`);
          continue;
        }

        const existingContent = issue.nodeContent;
        if (existingContent && mode === 'insert_only') {
          skippedCount++;
          continue;
        }
        if (!existingContent && mode === 'update_only') {
          skippedCount++;
          continue;
        }

        const prelimsNote = normalizeTextField(item.prelimsNote);
        const mainsNote = normalizeTextField(item.mainsNote);
        const factsJson = normalizeJsonArrayField(item.facts);
        const factsText = normalizeTextField(item.facts);
        const caseStudiesJson = normalizeJsonArrayField(item.caseStudies);
        const recommendationsJson = normalizeJsonArrayField(item.recommendations);
        const status = item.status ? String(item.status).toUpperCase() : existingContent?.status || 'DRAFT';

        if (
          prelimsNote === undefined &&
          mainsNote === undefined &&
          factsJson === undefined &&
          caseStudiesJson === undefined &&
          recommendationsJson === undefined
        ) {
          errors.push(`${label} (${issue.slug}): No content fields (prelimsNote, mainsNote, facts, caseStudies, recommendations) supplied`);
          continue;
        }

        const contentPatch = {
          status: status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT',
          lastEditedBy: session.user.email || 'admin',
        };
        if (prelimsNote !== undefined) contentPatch.prelimsNote = prelimsNote;
        if (mainsNote !== undefined) contentPatch.mainsNote = mainsNote;
        if (factsJson !== undefined) contentPatch.facts = factsJson;
        if (caseStudiesJson !== undefined) contentPatch.caseStudies = caseStudiesJson;
        if (recommendationsJson !== undefined) contentPatch.recommendations = recommendationsJson;

        await prisma.nodeContent.upsert({
          where: { issueId: issue.id },
          update: contentPatch,
          create: {
            issueId: issue.id,
            ...contentPatch,
          },
        });

        // Sync to parent Issue without mutating issue.slug (preserves indexed SEO URLs)
        const issuePatch = {};
        if (prelimsNote !== undefined) issuePatch.prelimsNote = prelimsNote;
        if (mainsNote !== undefined) issuePatch.mainsNote = mainsNote;
        if (factsText !== undefined) issuePatch.valueAddition = factsText;

        if (Object.keys(issuePatch).length > 0) {
          await prisma.issue.update({
            where: { id: issue.id },
            data: issuePatch,
          });
        }

        if (existingContent) {
          updatedCount++;
        } else {
          createdCount++;
        }
        updatedSlugs.push(issue.slug);

        try {
          revalidatePath(`/node/${issue.slug}`);
        } catch {
          // Ignore revalidation errors outside request cache context
        }
      } catch (rowErr) {
        errors.push(`${label}: ${rowErr.message || 'Unknown error'}`);
      }
    }

    return NextResponse.json({
      success: true,
      createdCount,
      updatedCount,
      skippedCount,
      totalProcessed: createdCount + updatedCount,
      updatedSlugs,
      errors,
    });
  } catch (err) {
    console.error('[POST /api/admin/node-content/bulk] Error:', err);
    return NextResponse.json({ error: err.message || 'Bulk import failed.' }, { status: 500 });
  }
}
