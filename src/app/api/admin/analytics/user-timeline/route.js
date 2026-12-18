import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET(req) {
  const session = await getServerSession(authOptions);
  if (!session || session.user?.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const q = (searchParams.get('q') || '').trim();
    if (!q) {
      return NextResponse.json({ error: 'Query ?q= required (email, userId, anonId, or orderId)' }, { status: 400 });
    }

    // Resolve User by email, id, or orderId
    let user = await prisma.user.findFirst({
      where: {
        OR: [
          { id: q },
          { email: { equals: q, mode: 'insensitive' } },
          { username: { equals: q, mode: 'insensitive' } },
        ],
      },
      select: {
        id: true,
        name: true,
        email: true,
        username: true,
        role: true,
        tier: true,
        validUntil: true,
        examYear: true,
        firstTouchSource: true,
        firstTouchMedium: true,
        firstTouchCampaign: true,
        firstTouchLanding: true,
        firstTouchPartner: true,
        lastTouchSource: true,
        createdAt: true,
      },
    });

    if (!user) {
      const ord = await prisma.order.findFirst({
        where: { OR: [{ id: q }, { razorpayOrderId: q }] },
        select: { userId: true },
      });
      if (ord?.userId) {
        user = await prisma.user.findUnique({
          where: { id: ord.userId },
          select: {
            id: true,
            name: true,
            email: true,
            username: true,
            role: true,
            tier: true,
            validUntil: true,
            examYear: true,
            firstTouchSource: true,
            firstTouchMedium: true,
            firstTouchCampaign: true,
            firstTouchLanding: true,
            firstTouchPartner: true,
            lastTouchSource: true,
            createdAt: true,
          },
        });
      }
    }

    let anonProfiles = [];
    if (user) {
      anonProfiles = await prisma.anonProfile.findMany({
        where: { userId: user.id },
        select: { anonId: true, utmSource: true, utmCampaign: true, landingPath: true, firstSeenAt: true },
      });
    } else {
      anonProfiles = await prisma.anonProfile.findMany({
        where: { anonId: q },
        select: { anonId: true, userId: true, utmSource: true, utmCampaign: true, landingPath: true, firstSeenAt: true },
      });
      if (anonProfiles[0]?.userId) {
        user = await prisma.user.findUnique({
          where: { id: anonProfiles[0].userId },
          select: {
            id: true,
            name: true,
            email: true,
            username: true,
            role: true,
            tier: true,
            validUntil: true,
            examYear: true,
            firstTouchSource: true,
            firstTouchMedium: true,
            firstTouchCampaign: true,
            firstTouchLanding: true,
            firstTouchPartner: true,
            lastTouchSource: true,
            createdAt: true,
          },
        });
      }
    }

    const anonIds = Array.from(new Set([
      ...anonProfiles.map((a) => a.anonId),
      ...(!user ? [q] : []),
    ])).filter(Boolean);

    const since90d = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);

    const [events, attempts, orders, devices] = await Promise.all([
      user
        ? prisma.$queryRaw`
            SELECT created_at, name, module, entity_type, entity_id, props, device
            FROM event_raw
            WHERE created_at >= ${since90d}
              AND (user_id = ${user.id} OR (cardinality(${anonIds}::text[]) > 0 AND anon_id = ANY(${anonIds}::text[])))
            ORDER BY created_at DESC
            LIMIT 150
          `.catch(() => [])
        : prisma.$queryRaw`
            SELECT created_at, name, module, entity_type, entity_id, props, device
            FROM event_raw
            WHERE created_at >= ${since90d} AND anon_id = ${q}
            ORDER BY created_at DESC
            LIMIT 150
          `.catch(() => []),
      user
        ? prisma.attempt.findMany({
            where: { userId: user.id },
            select: {
              id: true,
              mode: true,
              correct: true,
              total: true,
              score: true,
              startedAt: true,
              completedAt: true,
            },
            orderBy: { startedAt: 'desc' },
            take: 30,
          })
        : [],
      user
        ? prisma.order.findMany({
            where: { userId: user.id },
            select: {
              id: true,
              plan: true,
              amountPaise: true,
              status: true,
              razorpayOrderId: true,
              failureCode: true,
              failureReason: true,
              wasRetryAfterFail: true,
              lastTouchTrigger: true,
              createdAt: true,
              paidAt: true,
            },
            orderBy: { createdAt: 'desc' },
            take: 20,
          })
        : [],
      user
        ? prisma.userDevice.findMany({
            where: { userId: user.id },
            select: { deviceId: true, uaFamily: true, firstSeen: true, lastSeen: true, revokedAt: true },
            orderBy: { lastSeen: 'desc' },
          })
        : [],
    ]);

    const timeline = [
      ...(events || []).map((e) => ({
        at: new Date(e.created_at).toISOString(),
        kind: 'event',
        title: e.name,
        detail: e.props || {},
        meta: [e.module, e.entity_type, e.entity_id, e.device].filter(Boolean).join(' · '),
      })),
      ...(attempts || []).map((a) => ({
        at: new Date(a.startedAt).toISOString(),
        kind: 'attempt',
        title: `Attempt (${a.mode || 'practice'})`,
        detail: { correct: a.correct, total: a.total, score: a.score, completedAt: a.completedAt },
        meta: `${a.correct ?? 0}/${a.total ?? 0}`,
      })),
      ...(orders || []).map((o) => ({
        at: new Date(o.createdAt).toISOString(),
        kind: 'order',
        title: `Order ${o.status.toUpperCase()} (${o.plan})`,
        detail: {
          amountPaise: o.amountPaise,
          razorpayOrderId: o.razorpayOrderId,
          failureCode: o.failureCode,
          wasRetryAfterFail: o.wasRetryAfterFail,
          lastTouchTrigger: o.lastTouchTrigger,
        },
        meta: `₹${(Number(o.amountPaise || 0) / 100).toFixed(2)}`,
      })),
    ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

    const ltvPaise = (orders || [])
      .filter((o) => o.status === 'paid')
      .reduce((acc, o) => acc + Number(o.amountPaise || 0), 0);

    return NextResponse.json({
      success: true,
      user,
      anonProfiles,
      devices,
      summary: {
        ltvPaise,
        totalAttempts: attempts.length,
        totalEvents90d: events.length,
      },
      timeline: timeline.slice(0, 200),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err?.message || 'Failed to load user timeline' },
      { status: 500 }
    );
  }
}
