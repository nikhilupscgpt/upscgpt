import prisma from '@/lib/prisma';
import { sendEmail, getLifecycleEmailHtml } from '@/lib/comms';
import { canSendLifecycleMessage, signUnsubscribeToken } from '@/lib/analytics/marketing';

const APP_BASE_URL = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'https://www.upscgpt.in';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function getIsoWeekKey(now = new Date()) {
  const weekNum = Math.ceil((now.getTime() - new Date(now.getUTCFullYear(), 0, 1).getTime()) / (7 * 86400_000));
  return `${now.getUTCFullYear()}-W${String(weekNum).padStart(2, '0')}`;
}

export async function getWeeklyAtlasDigestStatus(now = new Date()) {
  const since7d = new Date(now.getTime() - 7 * 86400_000);
  const weekKey = getIsoWeekKey(now);

  const [recentPlaces, sentThisWeek, eligibleUsers] = await Promise.all([
    prisma.placeInNews.findMany({
      where: { createdAt: { gte: since7d } },
      orderBy: { createdAt: 'desc' },
      take: 8,
      select: { slug: true, place: true, subject: true, placeType: true },
    }),
    prisma.lifecycleDispatch.count({
      where: { flow: 'weekly_atlas_digest', cycleKey: weekKey, status: 'sent' },
    }),
    prisma.user.count({
      where: { email: { not: null }, marketingOptOut: false },
    }),
  ]);

  return {
    weekKey,
    recentPlaces,
    recentPlacesCount: recentPlaces.length,
    sentThisWeek,
    eligibleUsers,
  };
}

/**
 * Sends the Weekly Atlas / Mapping Digest email to opted-in users.
 * Deduplicates by weekKey unless force=true (used by manual admin triggers).
 */
export async function sendWeeklyAtlasDigest({ force = false, now = new Date() } = {}) {
  const since7d = new Date(now.getTime() - 7 * 86400_000);
  const recentPlaces = await prisma.placeInNews.findMany({
    where: { createdAt: { gte: since7d } },
    orderBy: { createdAt: 'desc' },
    take: 8,
    select: { slug: true, place: true, subject: true, placeType: true },
  });

  if (recentPlaces.length === 0) {
    return {
      atlasDigestPlaces: 0,
      atlasDigestSent: 0,
      alreadySentCount: 0,
      failedCount: 0,
      weekKey: getIsoWeekKey(now),
    };
  }

  const weekKey = getIsoWeekKey(now);
  const cycleKey = force ? `${weekKey}-manual-${now.toISOString().slice(0, 16)}` : weekKey;

  const listHtml = recentPlaces
    .map(
      (p) =>
        `&bull; <a href="${APP_BASE_URL}/atlas/places/${encodeURIComponent(p.slug)}" style="color: #0F172A; font-weight: 600; text-decoration: underline;">${escapeHtml(p.place)}</a> <span style="color: #64748B;">(${escapeHtml(p.placeType || p.subject)})</span>`
    )
    .join('<br>');

  const users = await prisma.user.findMany({
    where: { email: { not: null }, marketingOptOut: false },
    select: { id: true, name: true, email: true, marketingOptOut: true },
    take: 200,
  });

  let atlasDigestSent = 0;
  let alreadySentCount = 0;
  let failedCount = 0;

  for (const user of users) {
    if (!canSendLifecycleMessage(user)) continue;

    if (!force) {
      const existing = await prisma.lifecycleDispatch
        .findUnique({ where: { userId_flow_cycleKey: { userId: user.id, flow: 'weekly_atlas_digest', cycleKey } } })
        .catch(() => null);
      if (existing) {
        alreadySentCount++;
        continue;
      }
    }

    const unsubUrl = `${APP_BASE_URL}/api/unsubscribe?token=${encodeURIComponent(signUnsubscribeToken(user.id))}`;
    const subject = `This Week on the Atlas: ${recentPlaces.length} New Places in News`;
    const bodyHtml = `
      <p style="margin: 0 0 16px; font-size: 15px; line-height: 1.65; color: #475569;">
        Here are the high-yield mapping entries added to the UPSCGPT Atlas over the last 7 days:
      </p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 12px;">
        <tr>
          <td style="padding: 16px 20px; font-size: 14px; line-height: 1.85; color: #334155;">
            ${listHtml}
          </td>
        </tr>
      </table>
    `;

    const html = getLifecycleEmailHtml({
      recipientName: user.name || 'Aspirant',
      eyebrow: 'Weekly Atlas Digest',
      urgent: false,
      title: `${recentPlaces.length} New Places in News This Week`,
      bodyHtml,
      ctaLabel: 'Explore Interactive Atlas →',
      ctaUrl: `${APP_BASE_URL}/atlas`,
      unsubscribeUrl: unsubUrl,
    });

    try {
      await sendEmail({
        to: user.email,
        subject,
        html,
        text: `${recentPlaces.length} new Places in News added this week on UPSCGPT Atlas: ${APP_BASE_URL}/atlas\n\nUnsubscribe: ${unsubUrl}`,
        purpose: 'marketing',
        template: 'lifecycle_weekly_atlas_digest',
        userId: user.id,
      });
      await prisma.lifecycleDispatch
        .create({ data: { userId: user.id, flow: 'weekly_atlas_digest', cycleKey, channel: 'email', status: 'sent' } })
        .catch(() => null);
      atlasDigestSent++;
    } catch {
      await prisma.lifecycleDispatch
        .create({ data: { userId: user.id, flow: 'weekly_atlas_digest', cycleKey, channel: 'email', status: 'failed' } })
        .catch(() => null);
      failedCount++;
    }
  }

  return {
    atlasDigestPlaces: recentPlaces.length,
    atlasDigestSent,
    alreadySentCount,
    failedCount,
    weekKey,
  };
}
