import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { sendEmail, getLifecycleEmailHtml } from '@/lib/comms';
import { canSendLifecycleMessage, signUnsubscribeToken } from '@/lib/analytics/marketing';
import { computeUserStreaks } from '@/lib/analytics/streaks';
import { sendWeeklyAtlasDigest } from '@/lib/weeklyAtlasDigest';

const APP_BASE_URL = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'https://www.upscgpt.in';
const MILESTONES = new Set([3, 7, 14, 30, 50, 100]);

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function sendDedupLifecycleEmail({ user, flow, cycleKey, subject, eyebrow, urgent, title, bodyHtml, ctaLabel, ctaUrl, text }) {
  if (!canSendLifecycleMessage(user)) return 'skipped_optout';

  const existing = await prisma.lifecycleDispatch
    .findUnique({ where: { userId_flow_cycleKey: { userId: user.id, flow, cycleKey } } })
    .catch(() => null);
  if (existing) return 'already_sent';

  const unsubUrl = `${APP_BASE_URL}/api/unsubscribe?token=${encodeURIComponent(signUnsubscribeToken(user.id))}`;
  const html = getLifecycleEmailHtml({
    recipientName: user.name || 'Aspirant',
    eyebrow,
    urgent,
    title,
    bodyHtml,
    ctaLabel,
    ctaUrl,
    unsubscribeUrl: unsubUrl,
  });

  try {
    await sendEmail({
      to: user.email,
      subject,
      html,
      text: `${text}\n\nUnsubscribe: ${unsubUrl}`,
      purpose: 'marketing',
      template: `lifecycle_${flow}`,
      userId: user.id,
    });
    await prisma.lifecycleDispatch
      .create({ data: { userId: user.id, flow, cycleKey, channel: 'email', status: 'sent' } })
      .catch(() => null);
    return 'sent';
  } catch {
    await prisma.lifecycleDispatch
      .create({ data: { userId: user.id, flow, cycleKey, channel: 'email', status: 'failed' } })
      .catch(() => null);
    return 'failed';
  }
}

export async function GET(req) {
  const authHeader = req.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const mode = searchParams.get('mode') || 'all';
  const summary = {
    streakAtRiskSent: 0,
    streakMilestonesSent: 0,
    atlasDigestPlaces: 0,
    atlasDigestSent: 0,
  };

  try {
    const now = new Date();

    if (mode === 'streaks' || mode === 'all') {
      const report = await computeUserStreaks(prisma, now);

      for (const u of report.users) {
        const userObj = {
          id: u.userId,
          email: u.email,
          name: u.name,
          marketingOptOut: u.marketingOptOut,
        };

        // 1. Streak milestone celebration
        if (u.practicedToday && MILESTONES.has(u.currentStreak)) {
          const res = await sendDedupLifecycleEmail({
            user: userObj,
            flow: 'streak_milestone',
            cycleKey: `streak_${u.currentStreak}`,
            subject: `${u.currentStreak}-Day Prelims Streak Unlocked on UPSCGPT`,
            eyebrow: 'Streak Milestone',
            urgent: false,
            title: `${u.currentStreak} days of consistent UPSC practice!`,
            bodyHtml: `
              <p style="margin: 0 0 14px; font-size: 15px; line-height: 1.65; color: #475569;">
                You just hit a <strong style="color: #0F172A;">${u.currentStreak}-day consecutive streak</strong> on UPSCGPT. Consistency is the single biggest edge in Prelims.
              </p>
            `,
            ctaLabel: 'Keep Going →',
            ctaUrl: `${APP_BASE_URL}/prelims/pyq/practice`,
            text: `Congrats on hitting a ${u.currentStreak}-day Prelims streak on UPSCGPT!`,
          });
          if (res === 'sent') summary.streakMilestonesSent++;
        }

        // 2. Streak-at-risk evening nudge (streak >= 2 and 0 activity today)
        if (!u.practicedToday && u.currentStreak >= 2) {
          const res = await sendDedupLifecycleEmail({
            user: userObj,
            flow: 'streak_at_risk',
            cycleKey: report.todayIst,
            subject: `Keep your ${u.currentStreak}-day Prelims streak alive today`,
            eyebrow: 'Daily Streak',
            urgent: true,
            title: `Don't break your ${u.currentStreak}-day streak`,
            bodyHtml: `
              <p style="margin: 0 0 16px; font-size: 15px; line-height: 1.65; color: #475569;">
                You&rsquo;ve practiced <strong style="color: #0F172A;">${u.currentStreak} days in a row</strong>. Complete today&rsquo;s 10-question drill before midnight IST to protect your streak.
              </p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #FFFBF5; border: 1px solid #FED7AA; border-radius: 12px;">
                <tr>
                  <td style="padding: 16px 18px;">
                    <div style="font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: #EA580C; margin-bottom: 4px;">Today&rsquo;s 12-Minute Sprint</div>
                    <div style="font-size: 15px; font-weight: 700; color: #0F172A;">10 Authentic UPSC PYQs Waiting</div>
                  </td>
                </tr>
              </table>
            `,
            ctaLabel: 'Start Today’s 10-Q Drill →',
            ctaUrl: `${APP_BASE_URL}/prelims/pyq/practice`,
            text: `You have a ${u.currentStreak}-day streak on UPSCGPT. Complete today's 10-Q drill before midnight IST: ${APP_BASE_URL}/prelims/pyq/practice`,
          });
          if (res === 'sent') summary.streakAtRiskSent++;
        }
      }
    }

    if (mode === 'digest' || mode === 'all') {
      const digestRes = await sendWeeklyAtlasDigest({ now });
      summary.atlasDigestPlaces = digestRes.atlasDigestPlaces;
      summary.atlasDigestSent = digestRes.atlasDigestSent;
    }

    return NextResponse.json({ success: true, mode, summary });
  } catch (err) {
    console.error('[Cron streak-and-digest Error]:', err);
    return NextResponse.json({ error: err.message || 'Streak & digest cron failed' }, { status: 500 });
  }
}
