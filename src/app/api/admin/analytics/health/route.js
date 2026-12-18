import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/prisma';
import {
  ensureUpcomingEventPartitions,
  getMonthPartitionMeta,
  listEventRawPartitions,
} from '@/lib/analytics/partitions';
import {
  rebuildDailyRollups,
  rebuildPeriodKpi,
  rebuildQuestionStats,
  toIstDateStr,
} from '@/lib/analytics/rollups';
import { recordPipelineHealth } from '@/lib/analytics/server';

export const dynamic = 'force-dynamic';

function shiftIstDate(istDateStr, deltaDays) {
  const [y, m, d] = istDateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

async function computeHealthSnapshot() {
  const now = new Date();
  const todayIst = toIstDateStr(now);
  const [y, m] = todayIst.split('-').map(Number);
  const currMeta = getMonthPartitionMeta(y, m);
  const nextDt = new Date(Date.UTC(y, m, 1));
  const nextMeta = getMonthPartitionMeta(nextDt.getUTCFullYear(), nextDt.getUTCMonth() + 1);
  const since24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  const [eventAgg, partitions, lastCronDaily, dropLogs24h] = await Promise.all([
    prisma.$queryRaw`
      SELECT
        MAX(created_at) AS last_event_at,
        COUNT(*) FILTER (WHERE created_at >= ${since24h})::int AS events_24h
      FROM event_raw
    `.catch(() => [{ last_event_at: null, events_24h: 0 }]),
    listEventRawPartitions(prisma).catch(() => []),
    prisma.pipelineHealthLog
      .findFirst({
        where: { component: 'cron_daily' },
        orderBy: { createdAt: 'desc' },
      })
      .catch(() => null),
    prisma.pipelineHealthLog
      .findMany({
        where: { component: 'ingest_e', createdAt: { gte: since24h } },
        select: { details: true },
      })
      .catch(() => []),
  ]);

  let dropped24h = 0;
  const dropReasons24h = {};
  for (const row of dropLogs24h) {
    const det = row?.details && typeof row.details === 'object' ? row.details : {};
    dropped24h += Number(det.droppedCount || 0);
    if (det.reasons && typeof det.reasons === 'object') {
      for (const [k, v] of Object.entries(det.reasons)) {
        dropReasons24h[k] = (dropReasons24h[k] || 0) + Number(v || 0);
      }
    }
  }

  const aggRow = Array.isArray(eventAgg) ? eventAgg[0] : eventAgg;
  const events24h = Number(aggRow?.events_24h || 0);
  const totalReceived24h = events24h + dropped24h;
  const dropRatePct =
    totalReceived24h > 0 ? Number(((dropped24h / totalReceived24h) * 100).toFixed(2)) : 0;

  return {
    todayIst,
    lastEventAt: aggRow?.last_event_at ? new Date(aggRow.last_event_at).toISOString() : null,
    events24h,
    dropped24h,
    dropRatePct,
    dropReasons24h,
    partitions,
    hasCurrentMonthPartition: partitions.includes(currMeta.partName),
    hasNextMonthPartition: partitions.includes(nextMeta.partName),
    lastCronDaily: lastCronDaily
      ? {
          status: lastCronDaily.status,
          createdAt: lastCronDaily.createdAt.toISOString(),
          details: lastCronDaily.details,
        }
      : null,
  };
}

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session || session.user?.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const health = await computeHealthSnapshot();
    return NextResponse.json({ success: true, health });
  } catch (err) {
    return NextResponse.json({ error: err?.message || 'Failed to read pipeline health' }, { status: 500 });
  }
}

export async function POST() {
  const session = await getServerSession(authOptions);
  if (!session || session.user?.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const todayIst = toIstDateStr(new Date());
    const yesterdayIst = shiftIstDate(todayIst, -1);

    const partitionStatus = await ensureUpcomingEventPartitions(prisma, todayIst, 3);
    await rebuildDailyRollups(prisma, yesterdayIst);
    await rebuildDailyRollups(prisma, todayIst);
    await rebuildPeriodKpi(prisma, 'day', yesterdayIst);
    await rebuildPeriodKpi(prisma, 'day', todayIst);
    await rebuildPeriodKpi(prisma, 'week', todayIst);
    await rebuildPeriodKpi(prisma, 'month', todayIst);
    await rebuildQuestionStats(prisma);

    await recordPipelineHealth(prisma, 'cron_daily', 'ok', {
      manualTriggerBy: session.user?.email || session.user?.id,
      rebuiltDates: [yesterdayIst, todayIst],
      createdPartitions: partitionStatus.created,
    });

    const health = await computeHealthSnapshot();
    return NextResponse.json({
      success: true,
      rebuiltDates: [yesterdayIst, todayIst],
      createdPartitions: partitionStatus.created,
      health,
    });
  } catch (err) {
    await recordPipelineHealth(prisma, 'cron_daily', 'error', {
      manualTriggerBy: session.user?.email || session.user?.id,
      message: err?.message || 'Manual rollup failed',
    });
    return NextResponse.json({ error: err?.message || 'Failed to run rollup' }, { status: 500 });
  }
}
