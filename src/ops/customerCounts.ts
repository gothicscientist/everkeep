/**
 * Totals that show where customers drop off, from what is stored anyway. Nothing about
 * one customer leaves this file: no email, name, id, camera or date.
 */
import { DatabaseSync } from 'node:sqlite';

const DAY_MS = 24 * 60 * 60_000;
/** Time to save something after day 7 or 30, so a quiet camera does not look like a lost customer. */
const GRACE_DAYS = 7;

export interface Retention {
  /** Linked long enough ago to tell. */
  customers: number;
  saving: number;
}

export interface CustomerCounts {
  /** Customers with a linked Ring account now. */
  customers: number;
  ringWorking: number;
  driveWorking: number;
  computerConnected: number;
  planActive: number;
  planEnded: number;
  neverHadPlan: number;
  /** Has a plan now, but no working Google Drive and no PC or NAS. */
  planWithoutDestination: number;
  /** Has a plan now, and no clip was ever saved. */
  planWithoutClip: number;
  firstClipSaved: number;
  /** Days from linking Ring to the first saved clip. */
  firstClipAfter: { underOneDay: number; oneToSevenDays: number; later: number };
  stillSavingAfter7: Retention;
  stillSavingAfter30: Retention;
  /** Everkeep keeps no more about a deletion than that it happened, and who asked for it. */
  deletedByCustomer: number;
  removedInRing: number;
}

/** One customer, over all their Ring accounts. `linked_at` stays the same when they link again. */
const CUSTOMERS = `
  WITH saved AS (
    SELECT account_id, min(at) AS first, max(at) AS last FROM (
      SELECT account_id, coalesce(json_extract(data, '$.saved.files[0].savedAt'),
        json_extract(data, '$.cloud.files[0].savedAt'), event_time) AS at
      FROM clips WHERE status IN ('saved', 'removed')
      UNION ALL
      SELECT account_id, json_extract(data, '$.at') FROM local_copies
      WHERE status IN ('saved', 'removed'))
    GROUP BY account_id),
  plans AS (
    SELECT b.account_id, count(*) AS total, sum(
      json_extract(p.value, '$.expiresAt') > ?1 AND (
        json_array_length(p.value, '$.deviceIds') > 0
        OR json_array_length(p.value, '$.locationIds') > 0)) AS active
    FROM billing b, json_each(b.data, '$.coverage') p
    GROUP BY b.account_id)
  SELECT u.created_at AS linked_at,
    max(json_extract(c.data, '$.status') = 'active') AS ring,
    max(coalesce(json_extract(d.data, '$.status') = 'active', 0)) AS drive,
    max(EXISTS (SELECT 1 FROM companions k WHERE k.account_id = c.account_id)) AS computer,
    max(coalesce(p.active, 0) > 0) AS plan,
    max(coalesce(p.total, 0) > 0) AS had_plan,
    max(coalesce(p.active, 0) > 0
      AND coalesce(json_extract(d.data, '$.status'), '') != 'active'
      AND NOT EXISTS (SELECT 1 FROM companions k WHERE k.account_id = c.account_id)
      AND NOT EXISTS (SELECT 1 FROM cloud e WHERE e.account_id = c.account_id
        AND json_extract(e.data, '$.saving'))) AS nowhere,
    min(s.first) AS first_saved, max(s.last) AS last_saved
  FROM users u
  JOIN connections c ON c.user_id = u.id
  LEFT JOIN drive d ON d.account_id = c.account_id
  LEFT JOIN plans p ON p.account_id = c.account_id
  LEFT JOIN saved s ON s.account_id = c.account_id
  GROUP BY u.id`;

/** Reads only, so it is safe while the server runs. */
export function countCustomers(databasePath: string, now: number): CustomerCounts {
  const db = new DatabaseSync(databasePath, { readOnly: true });
  try {
    db.exec('BEGIN'); // both questions see the same moment
    const customers = db
      .prepare(CUSTOMERS)
      .all(now)
      .map((row) => ({
        linkedAt: Number(row.linked_at),
        ring: row.ring === 1,
        drive: row.drive === 1,
        computer: row.computer === 1,
        plan: row.plan === 1,
        hadPlan: row.had_plan === 1,
        nowhere: row.nowhere === 1,
        firstSaved: row.first_saved === null ? undefined : Number(row.first_saved),
        lastSaved: row.last_saved === null ? undefined : Number(row.last_saved),
      }));
    const deletions = new Map(
      db
        .prepare('SELECT source, count(*) AS total FROM deletions GROUP BY source')
        .all()
        .map((row) => [String(row.source), Number(row.total)]),
    );

    type Customer = (typeof customers)[number];
    const count = (matches: (customer: Customer) => boolean) => customers.filter(matches).length;
    const daysToFirst = customers.flatMap(({ firstSaved, linkedAt }) =>
      firstSaved === undefined ? [] : [(firstSaved - linkedAt) / DAY_MS],
    );
    const stillSavingAfter = (days: number): Retention => {
      const old = customers.filter(({ linkedAt }) => now - linkedAt >= (days + GRACE_DAYS) * DAY_MS);
      return {
        customers: old.length,
        saving: old.filter(
          ({ linkedAt, lastSaved }) =>
            lastSaved !== undefined && lastSaved - linkedAt >= days * DAY_MS,
        ).length,
      };
    };

    return {
      customers: customers.length,
      ringWorking: count(({ ring }) => ring),
      driveWorking: count(({ drive }) => drive),
      computerConnected: count(({ computer }) => computer),
      planActive: count(({ plan }) => plan),
      planEnded: count(({ plan, hadPlan }) => hadPlan && !plan),
      neverHadPlan: count(({ hadPlan }) => !hadPlan),
      planWithoutDestination: count(({ nowhere }) => nowhere),
      planWithoutClip: count(({ plan, firstSaved }) => plan && firstSaved === undefined),
      firstClipSaved: daysToFirst.length,
      firstClipAfter: {
        underOneDay: daysToFirst.filter((days) => days < 1).length,
        oneToSevenDays: daysToFirst.filter((days) => days >= 1 && days <= 7).length,
        later: daysToFirst.filter((days) => days > 7).length,
      },
      stillSavingAfter7: stillSavingAfter(7),
      stillSavingAfter30: stillSavingAfter(30),
      deletedByCustomer: deletions.get('customer') ?? 0,
      removedInRing: deletions.get('ring') ?? 0,
    };
  } finally {
    db.close();
  }
}

export function describeCounts(counts: CustomerCounts): string {
  const outOf = ({ saving, customers }: Retention) => `${saving} of ${customers}`;
  const lines: ([string, number | string] | [string])[] = [
    ['Customers now', counts.customers],
    ['  Ring linked and working', counts.ringWorking],
    ['  Google Drive connected and working', counts.driveWorking],
    ['  PC or NAS connected', counts.computerConnected],
    [''],
    ['Plan active', counts.planActive],
    ['  but nowhere to save', counts.planWithoutDestination],
    ['  but no clip saved yet', counts.planWithoutClip],
    ['Plan ended', counts.planEnded],
    ['Never had a plan', counts.neverHadPlan],
    [''],
    ['First clip saved', counts.firstClipSaved],
    ['  less than 1 day after linking Ring', counts.firstClipAfter.underOneDay],
    ['  1 to 7 days after', counts.firstClipAfter.oneToSevenDays],
    ['  more than 7 days after', counts.firstClipAfter.later],
    [''],
    ['Still saving after 7 days', outOf(counts.stillSavingAfter7)],
    ['Still saving after 30 days', outOf(counts.stillSavingAfter30)],
    [''],
    ['Deleted by the customer, ever', counts.deletedByCustomer],
    ['Everkeep removed in Ring, ever', counts.removedInRing],
  ];
  const width = Math.max(...lines.map(([label]) => label.length)) + 2;
  return [
    ...lines.map(([label, value]) =>
      value === undefined ? label : `${label.padEnd(width)}${value}`,
    ),
    '',
    `"Still saving" counts customers who linked Ring at least ${7 + GRACE_DAYS} or ${30 + GRACE_DAYS} days ago.`,
    'Deleted customers are in the last two lines only. Whether they had a plan is not known.',
  ].join('\n');
}
