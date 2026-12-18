import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/prisma';
import { toIp24 } from '@/lib/cost/recordUsage';

export async function POST(req) {
  try {
    const body = await req.json().catch(() => ({}));
    const analyticsGranted = Boolean(body?.analyticsGranted);
    const bannerVersion = String(body?.bannerVersion || 'v1').slice(0, 32);
    const anonId = String(body?.anonId || req.cookies?.get('upsc_anon_id')?.value || 'anon_pending').slice(0, 64);

    const session = await getServerSession(authOptions).catch(() => null);
    const fwd = req.headers.get('x-forwarded-for');
    const rawIp = fwd ? fwd.split(',')[0].trim() : req.headers.get('x-real-ip') || null;

    await prisma.consentLog.create({
      data: {
        anonId,
        userId: session?.user?.id || null,
        bannerVersion,
        analyticsGranted,
        ip24: toIp24(rawIp),
      },
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
