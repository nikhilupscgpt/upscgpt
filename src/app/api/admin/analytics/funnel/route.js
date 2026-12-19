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
    const days = Math.min(Math.max(Number(searchParams.get('days') || 30), 1), 90);
    const source = searchParams.get('source') || 'ALL';
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const [funnelRows, dropoffRows, authBreakdown, paywallTriggers, recentFailures, highIntentActors] =
      await Promise.all([
        source === 'ALL'
          ? prisma.$queryRaw`
              SELECT
                COALESCE(SUM(landing_actors), 0)::int AS landing,
                COALESCE(SUM(auth_gate_actors), 0)::int AS auth_gate,
                COALESCE(SUM(signup_actors), 0)::int AS signup,
                COALESCE(SUM(activated_actors), 0)::int AS activated,
                COALESCE(SUM(paywall_actors), 0)::int AS paywall,
                COALESCE(SUM(pricing_actors), 0)::int AS pricing,
                COALESCE(SUM(plan_select_actors), 0)::int AS plan_select,
                COALESCE(SUM(checkout_start_actors), 0)::int AS checkout_start,
                COALESCE(SUM(paid_actors), 0)::int AS paid
              FROM funnel_daily
              WHERE date >= ${since}::date
            `.catch(() => [])
          : prisma.$queryRaw`
              SELECT
                COALESCE(SUM(landing_actors), 0)::int AS landing,
                COALESCE(SUM(auth_gate_actors), 0)::int AS auth_gate,
                COALESCE(SUM(signup_actors), 0)::int AS signup,
                COALESCE(SUM(activated_actors), 0)::int AS activated,
                COALESCE(SUM(paywall_actors), 0)::int AS paywall,
                COALESCE(SUM(pricing_actors), 0)::int AS pricing,
                COALESCE(SUM(plan_select_actors), 0)::int AS plan_select,
                COALESCE(SUM(checkout_start_actors), 0)::int AS checkout_start,
                COALESCE(SUM(paid_actors), 0)::int AS paid
              FROM funnel_daily
              WHERE date >= ${since}::date AND source = ${source}
            `.catch(() => []),
        prisma.$queryRaw`
          SELECT
            plan_id,
            in_app_browser,
            COALESCE(SUM(started), 0)::int AS started,
            COALESCE(SUM(modal_opened), 0)::int AS modal_opened,
            COALESCE(SUM(dismissed_fast_15s), 0)::int AS dismissed_fast_15s,
            COALESCE(SUM(dismissed_slow), 0)::int AS dismissed_slow,
            COALESCE(SUM(payment_failed), 0)::int AS payment_failed,
            COALESCE(SUM(paid), 0)::int AS paid,
            COALESCE(SUM(retry_recovered), 0)::int AS retry_recovered
          FROM checkout_dropoff_daily
          WHERE date >= ${since}::date
          GROUP BY plan_id, in_app_browser
          ORDER BY started DESC
        `.catch(() => []),
        prisma.$queryRaw`
          SELECT
            COALESCE(props->>'method', 'unknown') AS method,
            COUNT(*) FILTER (WHERE name = 'auth_method_select')::int AS selected,
            COUNT(*) FILTER (WHERE name = 'auth_failed')::int AS failed,
            COUNT(*) FILTER (WHERE name IN ('login_complete', 'signup_complete'))::int AS completed
          FROM event_raw
          WHERE created_at >= ${since}
            AND name IN ('auth_method_select', 'auth_failed', 'login_complete', 'signup_complete')
          GROUP BY COALESCE(props->>'method', 'unknown')
          ORDER BY selected DESC
        `.catch(() => []),
        prisma.order
          .groupBy({
            by: ['lastTouchTrigger'],
            where: { createdAt: { gte: since }, status: 'paid' },
            _count: { id: true },
            _sum: { amountPaise: true },
          })
          .catch(() => []),
        prisma.order
          .findMany({
            where: { createdAt: { gte: since }, status: 'failed' },
            select: {
              id: true,
              plan: true,
              failureCode: true,
              failureReason: true,
              uaInAppBrowser: true,
              createdAt: true,
            },
            orderBy: { createdAt: 'desc' },
            take: 15,
          })
          .catch(() => []),
        prisma.$queryRaw`
          WITH stitched AS (
            SELECT
              COALESCE(e.user_id, ap."userId", e.anon_id) AS actor_key,
              COALESCE(e.user_id, ap."userId") AS resolved_user_id,
              e.anon_id,
              e.name,
              e.props,
              e.created_at,
              COALESCE(NULLIF(ap."utmSource", ''), 'direct') AS ap_source,
              ap."landingPath" AS ap_landing
            FROM event_raw e
            LEFT JOIN "AnonProfile" ap ON ap."anonId" = e.anon_id
            WHERE e.created_at >= ${since}
              AND e.name IN ('paywall_hit', 'pricing_view', 'plan_select', 'checkout_start', 'upgrade_cta_click', 'payment_succeeded')
          )
          SELECT
            s.actor_key AS "actorKey",
            MAX(s.resolved_user_id) AS "userId",
            MAX(s.anon_id) AS "anonId",
            MAX(u.name) AS "userName",
            MAX(u.email) AS "userEmail",
            MAX(u.tier) AS "userTier",
            MAX(COALESCE(NULLIF(u."firstTouchSource", ''), s.ap_source)) AS source,
            MAX(COALESCE(NULLIF(u."firstTouchLanding", ''), s.ap_landing)) AS "landingPath",
            COUNT(*) FILTER (WHERE s.name = 'paywall_hit')::int AS "paywallHits",
            COUNT(*) FILTER (WHERE s.name = 'pricing_view')::int AS "pricingViews",
            COUNT(*) FILTER (WHERE s.name = 'plan_select')::int AS "planSelects",
            COUNT(*) FILTER (WHERE s.name = 'checkout_start')::int AS "checkoutStarts",
            COUNT(*) FILTER (WHERE s.name = 'upgrade_cta_click')::int AS "ctaClicks",
            COUNT(*) FILTER (WHERE s.name = 'payment_succeeded')::int AS "paidEvents",
            ARRAY_REMOVE(ARRAY_AGG(DISTINCT NULLIF(COALESCE(s.props->>'feature', s.props->>'plan', s.props->>'placement'), '')), NULL) AS features,
            ARRAY_REMOVE(ARRAY_AGG(DISTINCT NULLIF(s.props->>'module', '')), NULL) AS modules,
            MAX(s.created_at) AS "lastIntentAt"
          FROM stitched s
          LEFT JOIN "User" u ON u.id = s.resolved_user_id
          WHERE s.actor_key IS NOT NULL
          GROUP BY s.actor_key
          ORDER BY (COUNT(*) FILTER (WHERE s.name = 'paywall_hit') > 0) DESC, MAX(s.created_at) DESC
          LIMIT 50
        `.catch(() => []),
      ]);

    return NextResponse.json({
      success: true,
      days,
      funnel: funnelRows?.[0] || {},
      checkoutDropoffs: dropoffRows || [],
      authBreakdown: authBreakdown || [],
      paywallTriggers: (paywallTriggers || []).map((t) => ({
        trigger: t.lastTouchTrigger || 'direct_pricing',
        orders: t._count?.id || 0,
        revenuePaise: Number(t._sum?.amountPaise || 0),
      })),
      recentFailures: recentFailures || [],
      highIntentActors: (highIntentActors || []).map((a) => ({
        ...a,
        features: Array.isArray(a.features) ? a.features : [],
        modules: Array.isArray(a.modules) ? a.modules : [],
      })),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err?.message || 'Failed to load funnel metrics' },
      { status: 500 }
    );
  }
}
