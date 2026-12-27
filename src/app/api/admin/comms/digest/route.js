import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { getWeeklyAtlasDigestStatus, sendWeeklyAtlasDigest } from '@/lib/weeklyAtlasDigest';

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session || session.user?.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const status = await getWeeklyAtlasDigestStatus();
    return NextResponse.json(status);
  } catch (error) {
    console.error('[AdminCommsDigest:GET] Error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req) {
  const session = await getServerSession(authOptions);
  if (!session || session.user?.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const force = Boolean(body?.force);
    const result = await sendWeeklyAtlasDigest({ force });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    console.error('[AdminCommsDigest:POST] Error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
