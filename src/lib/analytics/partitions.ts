/**
 * Partition management helpers for `event_raw` monthly RANGE partitions.
 * Handles pre-creating current + upcoming months and safely draining
 * any matching rows out of `event_raw_default` if a partition was missed.
 */

function toIstDateStr(date = new Date()): string {
  const ist = new Date(date.getTime() + 330 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

export function getMonthPartitionMeta(year: number, month: number) {
  const start = new Date(Date.UTC(year, month - 1, 1));
  const ny = start.getUTCFullYear();
  const nm = start.getUTCMonth() + 1;
  const mm = String(nm).padStart(2, '0');

  const next = new Date(Date.UTC(ny, nm, 1));
  const ay = next.getUTCFullYear();
  const am = String(next.getUTCMonth() + 1).padStart(2, '0');

  return {
    partName: `event_raw_${ny}_${mm}`,
    fromIso: `${ny}-${mm}-01T00:00:00+05:30`,
    toIso: `${ay}-${am}-01T00:00:00+05:30`,
  };
}

export async function listEventRawPartitions(db: any): Promise<string[]> {
  if (!db?.$queryRaw) return [];
  const rows: Array<{ name: string }> = await db.$queryRaw`
    SELECT c.relname AS name
    FROM pg_inherits i
    JOIN pg_class c ON c.oid = i.inhrelid
    JOIN pg_class p ON p.oid = i.inhparent
    WHERE p.relname = 'event_raw'
    ORDER BY c.relname ASC
  `;
  return (rows || []).map((r) => r.name);
}

export async function ensureMonthEventPartition(
  db: any,
  year: number,
  month: number
): Promise<{ partName: string; created: boolean }> {
  const { partName, fromIso, toIso } = getMonthPartitionMeta(year, month);
  const existing = await listEventRawPartitions(db);
  if (existing.includes(partName)) {
    return { partName, created: false };
  }

  try {
    await db.$executeRawUnsafe(
      `CREATE TABLE IF NOT EXISTS "${partName}" PARTITION OF "event_raw" FOR VALUES FROM ('${fromIso}') TO ('${toIso}')`
    );
    return { partName, created: true };
  } catch (err: any) {
    const msg = String(err?.message || '');
    // If event_raw_default already holds rows for this month, move them out before attaching
    if (msg.includes('event_raw_default') || msg.includes('updated partition constraint')) {
      await db.$transaction(async (tx: any) => {
        await tx.$executeRawUnsafe(
          `CREATE TEMP TABLE _tmp_event_raw_move ON COMMIT DROP AS
           SELECT * FROM event_raw_default
           WHERE created_at >= '${fromIso}'::timestamptz AND created_at < '${toIso}'::timestamptz`
        );
        await tx.$executeRawUnsafe(
          `DELETE FROM event_raw_default
           WHERE created_at >= '${fromIso}'::timestamptz AND created_at < '${toIso}'::timestamptz`
        );
        await tx.$executeRawUnsafe(
          `CREATE TABLE IF NOT EXISTS "${partName}" PARTITION OF "event_raw" FOR VALUES FROM ('${fromIso}') TO ('${toIso}')`
        );
        await tx.$executeRawUnsafe(
          `INSERT INTO event_raw SELECT * FROM _tmp_event_raw_move ON CONFLICT (created_at, event_id) DO NOTHING`
        );
      });
      return { partName, created: true };
    }
    throw err;
  }
}

export async function ensureUpcomingEventPartitions(
  db: any,
  todayIst: string = toIstDateStr(new Date()),
  monthsAhead = 3
): Promise<{ verified: string[]; created: string[] }> {
  const [y, m] = todayIst.split('-').map(Number);
  const verified: string[] = [];
  const created: string[] = [];

  for (let offset = 0; offset <= monthsAhead; offset++) {
    const dt = new Date(Date.UTC(y, m - 1 + offset, 1));
    const res = await ensureMonthEventPartition(db, dt.getUTCFullYear(), dt.getUTCMonth() + 1);
    verified.push(res.partName);
    if (res.created) created.push(res.partName);
  }

  return { verified, created };
}
