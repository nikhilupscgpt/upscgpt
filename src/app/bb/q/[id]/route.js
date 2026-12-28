import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { generateQuestionSlug } from '@/lib/pyqSlug';

const APP_BASE = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'https://www.upscgpt.in';

export async function GET(_req, { params }) {
  const { id } = await params;
  const qId = decodeURIComponent(String(id || '')).trim();

  if (!qId) {
    return NextResponse.redirect(`${APP_BASE}/prelims/pyq?utm_source=bluebook&utm_medium=pdf_link`, 302);
  }

  try {
    const q = await prisma.questionDraft.findUnique({
      where: { id: qId },
      select: {
        id: true,
        dedupHash: true,
        examName: true,
        examYear: true,
        stem: true,
      },
    });

    if (q) {
      const slug = generateQuestionSlug(q);
      return NextResponse.redirect(
        `${APP_BASE}/prelims/pyq/${encodeURIComponent(slug)}?utm_source=bluebook&utm_medium=pdf_link`,
        302
      );
    }
  } catch (err) {
    console.error('[BlueBook Question Redirect] Error:', err?.message || err);
  }

  return NextResponse.redirect(`${APP_BASE}/prelims/pyq?utm_source=bluebook&utm_medium=pdf_link`, 302);
}
