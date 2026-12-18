import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import {
  getIstDayBounds,
  getIstMonthBounds,
  sendOpsAlertWithCooldown,
  toIstDateStr,
} from '@/lib/analytics/rollups';
import { recordPipelineHealth } from '@/lib/analytics/server';
import { canSendLifecycleMessage, signUnsubscribeToken } from '@/lib/analytics/marketing';
import { sendEmail, getLifecycleEmailHtml } from '@/lib/comms';

export async function GET(req) {
  const authHeader = req.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized: Invalid or missing CRON_SECRET' }, { status: 401 });
  }

  const now = new Date();
  const alerts = [];

  try {
    // 1. Mark stale created/attempted Orders (>24h) as abandoned
    const cutoff24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const abandonedRes = await prisma.order.updateMany({
      where: {
        status: { in: ['created', 'attempted'] },
        createdAt: { lt: cutoff24h },
      },
      data: { status: 'abandoned' },
    });

    // 2. BudgetLimit checks (50%, 80%, 100% of monthlyUsd) + 3x 7-day spike check
    const todayIst = toIstDateStr(now);
    const { startUtc: monthStart, endUtc: monthEnd } = getIstMonthBounds(todayIst);
    const { startUtc: dayStart, endUtc: dayEnd } = getIstDayBounds(todayIst);
    const sevenDaysAgo = new Date(dayStart.getTime() - 7 * 24 * 60 * 60 * 1000);

    const [budgetLimits, monthSpendAgg, todaySpendAgg, weekSpendAgg] = await Promise.all([
      prisma.budgetLimit.findMany(),
      prisma.usageLedger.aggregate({
        where: { at: { gte: monthStart, lt: monthEnd } },
        _sum: { costPaise: true },
      }),
      prisma.usageLedger.aggregate({
        where: { at: { gte: dayStart, lt: dayEnd } },
        _sum: { costPaise: true },
      }),
      prisma.usageLedger.aggregate({
        where: { at: { gte: sevenDaysAgo, lt: dayStart } },
        _sum: { costPaise: true },
      }),
    ]);

    const monthSpendPaise = Number(monthSpendAgg._sum.costPaise || 0);
    const todaySpendPaise = Number(todaySpendAgg._sum.costPaise || 0);
    const avg7dDailyPaise = Number(weekSpendAgg._sum.costPaise || 0) / 7;

    for (const limit of budgetLimits) {
      const cap = Number(limit.monthlyPaise || 0);
      if (cap <= 0) continue;

      let scopedSpend = monthSpendPaise;
      if (limit.category !== 'total') {
        const scopedAgg = await prisma.usageLedger.aggregate({
          where: {
            at: { gte: monthStart, lt: monthEnd },
            category: limit.category,
          },
          _sum: { costPaise: true },
        });
        scopedSpend = Number(scopedAgg._sum.costPaise || 0);
      }

      const pct = Math.round((scopedSpend / cap) * 100);
      const thresholds = Array.isArray(limit.alertAt) ? limit.alertAt : [50, 80, 100];
      const hitThreshold = [...thresholds].sort((a, b) => b - a).find((t) => pct >= t);
      if (hitThreshold) {
        const msg = `Budget "${limit.category}" reached ${pct}% (Rs ${(scopedSpend / 100).toFixed(2)} / Rs ${(cap / 100).toFixed(2)})`;
        alerts.push(msg);
        await sendOpsAlertWithCooldown(prisma, {
          alertKey: `budget_${limit.category}_${hitThreshold}`,
          subject: `${hitThreshold}% Budget Alert (${limit.category})`,
          message: msg,
        });
      }
    }

    if (avg7dDailyPaise > 0 && todaySpendPaise >= avg7dDailyPaise * 3) {
      const msg = `Today's cost (Rs ${(todaySpendPaise / 100).toFixed(2)}) is >= 3x 7-day daily avg (Rs ${(avg7dDailyPaise / 100).toFixed(2)})`;
      alerts.push(msg);
      await sendOpsAlertWithCooldown(prisma, {
        alertKey: `cost_spike_3x_${todayIst}`,
        subject: '3x Daily Cost Spike Detected',
        message: msg,
      });
    }

    // 3. Hourly OTP verify rate (< 40% with >= 10 requests)
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    const [otpTotal, otpVerified] = await Promise.all([
      prisma.otpRequest.count({ where: { createdAt: { gte: oneHourAgo } } }),
      prisma.otpRequest.count({ where: { createdAt: { gte: oneHourAgo }, verified: true } }),
    ]);

    const otpVerifyRate = otpTotal > 0 ? otpVerified / otpTotal : 1;
    if (otpTotal >= 10 && otpVerifyRate < 0.4) {
      const msg = `Hourly OTP verify rate dropped to ${(otpVerifyRate * 100).toFixed(1)}% (${otpVerified}/${otpTotal})`;
      alerts.push(msg);
      await sendOpsAlertWithCooldown(prisma, {
        alertKey: 'otp_low_verify_rate',
        subject: 'Low OTP Verify Rate Alert',
        message: msg,
      });
    }

    // 4. Pipeline freshness check (daily rollup > 26h old)
    const lastDaily = await prisma.pipelineHealthLog
      .findFirst({
        where: { component: 'cron_daily', status: 'ok' },
        orderBy: { createdAt: 'desc' },
      })
      .catch(() => null);
    if (lastDaily && now.getTime() - new Date(lastDaily.createdAt).getTime() > 26 * 60 * 60 * 1000) {
      const msg = `Daily analytics rollup is stale (last OK at ${lastDaily.createdAt.toISOString()})`;
      alerts.push(msg);
      await sendOpsAlertWithCooldown(prisma, {
        alertKey: 'cron_daily_stale',
        subject: 'Analytics Daily Rollup Stale',
        message: msg,
      });
    }

    // 5. Bucket A 15m payment-failed recovery (failed 15m..2h ago, no subsequent paid order)
    let recoveredEmailsSent = 0;
    const min15Ago = new Date(now.getTime() - 15 * 60 * 1000);
    const hours2Ago = new Date(now.getTime() - 2 * 60 * 60 * 1000);
    const failedOrders = await prisma.order.findMany({
      where: {
        status: 'failed',
        createdAt: { gte: hours2Ago, lte: min15Ago },
      },
      take: 25,
    }).catch(() => []);

    const appBase = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'https://www.upscgpt.in';
    for (const fo of failedOrders) {
      const paidSince = await prisma.order.count({
        where: { userId: fo.userId, status: 'paid', createdAt: { gte: fo.createdAt } },
      }).catch(() => 0);
      if (paidSince > 0) continue;

      const user = await prisma.user.findUnique({ where: { id: fo.userId } }).catch(() => null);
      if (!user || !canSendLifecycleMessage(user)) continue;

      const cycleKey = fo.id;
      const already = await prisma.lifecycleDispatch.findUnique({
        where: { userId_flow_cycleKey: { userId: user.id, flow: 'payment_failed_15m', cycleKey } },
      }).catch(() => null);
      if (already) continue;

      const unsubUrl = `${appBase}/api/unsubscribe?token=${encodeURIComponent(signUnsubscribeToken(user.id))}`;
      try {
        await sendEmail({
          to: user.email,
          subject: 'Your UPSCGPT payment did not go through — resume in 1 click',
          html: getLifecycleEmailHtml({
            recipientName: user.name || 'Aspirant',
            title: 'Your payment did not go through',
            bodyHtml: `<p style="margin: 0 0 14px; font-size: 15px; line-height: 1.65; color: #334155;">Your recent payment attempt for <strong>${fo.plan}</strong> did not complete. You can resume safely below without starting over.</p>`,
            ctaLabel: 'Resume Checkout',
            ctaUrl: `${appBase}/pricing`,
            unsubscribeUrl: unsubUrl,
          }),
          text: `Your payment for ${fo.plan} did not complete. Resume at ${appBase}/pricing`,
          purpose: 'marketing',
          template: 'lifecycle_payment_failed_15m',
          userId: user.id,
        });
        await prisma.lifecycleDispatch.create({
          data: { userId: user.id, flow: 'payment_failed_15m', cycleKey, channel: 'email', status: 'sent' },
        });
        recoveredEmailsSent++;
      } catch {}
    }

    await recordPipelineHealth(prisma, 'cron_15m', 'ok', {
      abandonedOrders: abandonedRes.count,
      recoveredEmailsSent,
      alertsCount: alerts.length,
    });

    return NextResponse.json({
      success: true,
      abandonedOrders: abandonedRes.count,
      recoveredEmailsSent,
      monthSpendPaise,
      todaySpendPaise,
      avg7dDailyPaise,
      otpTotal,
      otpVerifyRate,
      alerts,
      timestamp: now.toISOString(),
    });
  } catch (error) {
    console.error('[Cron analytics-15m Error]:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
