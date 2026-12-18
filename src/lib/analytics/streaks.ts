import { toIstDateStr } from './rollups';

function prevIstDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - 1));
  return dt.toISOString().slice(0, 10);
}

export interface UserStreakSummary {
  userId: string;
  email: string;
  name: string | null;
  tier: string;
  marketingOptOut: boolean;
  currentStreak: number;
  longestStreak: number;
  practicedToday: boolean;
  lastActiveIst: string;
}

export interface StreakReport {
  todayIst: string;
  totalUsers: number;
  activeStreakUsersCount: number;
  activeStreakPct: number;
  practicedTodayCount: number;
  buckets: {
    d1: number;
    d2_6: number;
    d7_13: number;
    d14_29: number;
    d30_plus: number;
  };
  users: UserStreakSummary[];
}

/**
 * Computes consecutive IST practice streaks across Attempt + ActionLog over the last 60 days.
 */
export async function computeUserStreaks(db: any, now = new Date()): Promise<StreakReport> {
  const todayIst = toIstDateStr(now);
  const yesterdayIst = prevIstDate(todayIst);
  const since = new Date(now.getTime() - 60 * 86400_000);

  const [totalUsers, rows] = await Promise.all([
    db.user.count({ where: { email: { not: null } } }).catch(() => 0),
    db.$queryRaw<
      Array<{
        userId: string;
        email: string;
        name: string | null;
        tier: string;
        marketingOptOut: boolean;
        istDate: string;
      }>
    >`
      WITH activity_days AS (
        SELECT "userId", TO_CHAR(("startedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS ist_date
        FROM "Attempt"
        WHERE "userId" IS NOT NULL AND "startedAt" >= ${since}
        UNION
        SELECT "userId", TO_CHAR(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS ist_date
        FROM "ActionLog"
        WHERE "userId" IS NOT NULL AND "createdAt" >= ${since}
      )
      SELECT u.id AS "userId", u.email, u.name, u.tier::text AS tier, u."marketingOptOut", a.ist_date AS "istDate"
      FROM activity_days a
      JOIN "User" u ON u.id = a."userId"
      WHERE u.email IS NOT NULL
      ORDER BY a.ist_date DESC
    `.catch(() => []),
  ]);

  const byUser = new Map<
    string,
    {
      email: string;
      name: string | null;
      tier: string;
      marketingOptOut: boolean;
      dates: Set<string>;
    }
  >();

  for (const r of rows || []) {
    if (!byUser.has(r.userId)) {
      byUser.set(r.userId, {
        email: r.email,
        name: r.name,
        tier: r.tier || 'FREE',
        marketingOptOut: Boolean(r.marketingOptOut),
        dates: new Set<string>(),
      });
    }
    if (r.istDate) byUser.get(r.userId)!.dates.add(r.istDate);
  }

  const buckets = { d1: 0, d2_6: 0, d7_13: 0, d14_29: 0, d30_plus: 0 };
  const users: UserStreakSummary[] = [];
  let practicedTodayCount = 0;

  for (const [userId, info] of byUser.entries()) {
    const sorted = Array.from(info.dates).sort((a, b) => (a > b ? -1 : 1));
    if (sorted.length === 0) continue;

    const practicedToday = info.dates.has(todayIst);
    if (practicedToday) practicedTodayCount++;

    // Current streak is alive if user practiced today or yesterday (IST)
    let currentStreak = 0;
    let cursor = practicedToday ? todayIst : info.dates.has(yesterdayIst) ? yesterdayIst : '';
    while (cursor && info.dates.has(cursor)) {
      currentStreak++;
      cursor = prevIstDate(cursor);
    }

    // Longest streak in the 60-day window
    let longestStreak = 0;
    let run = 0;
    let prev: string | null = null;
    for (const d of sorted) {
      if (!prev || prevIstDate(prev) === d) {
        run++;
      } else {
        run = 1;
      }
      if (run > longestStreak) longestStreak = run;
      prev = d;
    }

    if (currentStreak === 1) buckets.d1++;
    else if (currentStreak >= 2 && currentStreak <= 6) buckets.d2_6++;
    else if (currentStreak >= 7 && currentStreak <= 13) buckets.d7_13++;
    else if (currentStreak >= 14 && currentStreak <= 29) buckets.d14_29++;
    else if (currentStreak >= 30) buckets.d30_plus++;

    if (currentStreak > 0) {
      users.push({
        userId,
        email: info.email,
        name: info.name,
        tier: info.tier,
        marketingOptOut: info.marketingOptOut,
        currentStreak,
        longestStreak,
        practicedToday,
        lastActiveIst: sorted[0],
      });
    }
  }

  users.sort((a, b) => b.currentStreak - a.currentStreak || (b.lastActiveIst > a.lastActiveIst ? 1 : -1));
  const activeStreakUsersCount = users.filter((u) => u.currentStreak >= 2).length;
  const activeStreakPct =
    totalUsers > 0 ? Math.round((activeStreakUsersCount / totalUsers) * 1000) / 10 : 0;

  return {
    todayIst,
    totalUsers,
    activeStreakUsersCount,
    activeStreakPct,
    practicedTodayCount,
    buckets,
    users,
  };
}
