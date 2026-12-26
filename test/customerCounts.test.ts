import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { countCustomers, describeCounts } from '../src/ops/customerCounts.js';
import { openSqliteStores, type SqliteStores } from '../src/store/sqlite.js';
import type { BillingRecord } from '../src/store/types.js';

const DAY = 24 * 60 * 60_000;
const NOW = Date.UTC(2027, 2, 1);
const daysAgo = (days: number) => NOW - days * DAY;

let folder: string;
let path: string;
let stores: SqliteStores;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'everkeep-counts-'));
  path = join(folder, 'everkeep.db');
  stores = openSqliteStores(path);
});
afterEach(() => {
  stores.close();
  rmSync(folder, { recursive: true, force: true });
});

const emailOf = (name: string) => `${name}@example.com`;

async function linkRing(accountId: string, at: number, email = emailOf(accountId)) {
  const pending = {
    accountId,
    hardwareId: `hardware-${accountId}`,
    sealedTokens: `sealed-${accountId}-${at}`,
    createdAt: at,
    grantedAt: at,
  };
  await stores.pendingLinks.put(pending);
  expect(await stores.link(pending, email, at, at)).toBeDefined();
}

const connectDrive = (accountId: string, status: 'active' | 'needs_reconnect' = 'active') =>
  stores.drive.put({ accountId, sealedTokens: 'sealed-drive', status, connectedAt: NOW });

const plan = (accountId: string, ...coverage: BillingRecord['coverage']) =>
  stores.billing.put({ accountId, coverage, updatedAt: NOW });
const running = { deviceIds: ['camera-1'], locationIds: [], expiresAt: NOW + 10 * DAY };
const over = { ...running, expiresAt: daysAgo(2) };

let clips = 0;
async function addClip(accountId: string, savedAt?: number, files = true) {
  const id = `clip-${++clips}`;
  const eventTime = savedAt ?? NOW;
  await stores.clips.add({
    id,
    accountId,
    deviceId: 'camera-1',
    deviceName: 'Front Door',
    kind: 'motion',
    eventTime,
    createdAt: eventTime,
    attempts: 0,
    ...(savedAt === undefined
      ? { status: 'not_saved', reason: 'no_destination' }
      : {
          status: 'saved',
          saved: {
            start: eventTime,
            end: eventTime + 1,
            prerollOffset: null,
            fileIds: ['file'],
            ...(files && {
              files: [{ id: 'file', name: 'clip.mp4', bytes: 1, sha256: 'hash', savedAt }],
            }),
          },
        }),
  });
  return id;
}

describe('customer counts', () => {
  it('has nothing to count in an empty database', () => {
    const counts = countCustomers(path, NOW);
    expect(counts.customers).toBe(0);
    expect(counts.stillSavingAfter30).toEqual({ customers: 0, saving: 0 });
  });

  it('counts each step up to the first clip', async () => {
    await linkRing('done', daysAgo(3));
    await connectDrive('done');
    await plan('done', over, running);
    await addClip('done', daysAgo(2.5));

    await linkRing('nowhere', daysAgo(3));
    await connectDrive('nowhere', 'needs_reconnect');
    await plan('nowhere', running);
    await addClip('nowhere');

    await linkRing('ended', daysAgo(3));
    await plan('ended', over);

    // Ring took the only camera off a plan that is still listed.
    await linkRing('emptied', daysAgo(3));
    await plan('emptied', { ...running, deviceIds: [] });

    await linkRing('never', daysAgo(3));
    await plan('never');

    expect(countCustomers(path, NOW)).toMatchObject({
      customers: 5,
      ringWorking: 5,
      driveWorking: 1,
      computerConnected: 0,
      planActive: 2,
      planWithoutDestination: 1,
      planWithoutClip: 1,
      planEnded: 2,
      neverHadPlan: 1,
      firstClipSaved: 1,
    });
  });

  it('counts a customer with two Ring accounts once', async () => {
    await linkRing('home', daysAgo(20), 'one@example.com');
    await linkRing('cabin', daysAgo(1), 'one@example.com');
    await plan('home', over);
    await plan('cabin', running);
    await connectDrive('cabin');
    await addClip('cabin', daysAgo(0.5));

    expect(countCustomers(path, NOW)).toMatchObject({
      customers: 1,
      planActive: 1,
      planEnded: 0,
      planWithoutDestination: 0,
      firstClipAfter: { underOneDay: 0, oneToSevenDays: 0, later: 1 },
      stillSavingAfter7: { customers: 1, saving: 1 },
    });
  });

  it('counts days from the first link, also after linking again', async () => {
    await linkRing('again', daysAgo(50));
    await addClip('again', daysAgo(49.5));
    await linkRing('again', daysAgo(1));
    await addClip('again', daysAgo(0.5));

    expect(countCustomers(path, NOW)).toMatchObject({
      firstClipAfter: { underOneDay: 1, oneToSevenDays: 0, later: 0 },
      stillSavingAfter30: { customers: 1, saving: 1 },
    });
  });

  it('says who still saves only about customers who had the time to', async () => {
    await linkRing('stayed', daysAgo(40));
    await addClip('stayed', daysAgo(39));
    await addClip('stayed', daysAgo(9));

    await linkRing('left', daysAgo(40));
    await addClip('left', daysAgo(38));
    await addClip('left', daysAgo(30), false); // an older record, without file details

    await linkRing('recent', daysAgo(10));
    await addClip('recent', daysAgo(1));

    expect(countCustomers(path, NOW)).toMatchObject({
      stillSavingAfter7: { customers: 2, saving: 2 },
      stillSavingAfter30: { customers: 2, saving: 1 },
      firstClipAfter: { underOneDay: 0, oneToSevenDays: 2, later: 1 },
    });
  });

  it('counts a clip saved to a PC or NAS', async () => {
    await linkRing('pc', daysAgo(2));
    await plan('pc', running);
    await stores.companions.add({
      id: 'computer',
      accountId: 'pc',
      name: 'Office',
      tokenHash: 'token-hash',
      pairedAt: daysAgo(2),
    });
    const clipId = await addClip('pc');
    await stores.companions.putCopy({
      companionId: 'computer',
      clipId,
      accountId: 'pc',
      version: '1',
      status: 'saved',
      at: daysAgo(1.5),
    });

    expect(countCustomers(path, NOW)).toMatchObject({
      computerConnected: 1,
      driveWorking: 0,
      planWithoutDestination: 0,
      planWithoutClip: 0,
      firstClipAfter: { underOneDay: 1 },
    });
  });

  it('keeps deleted customers only as totals', async () => {
    await linkRing('gone', daysAgo(5));
    await linkRing('removed', daysAgo(5));
    const { id } = (await stores.users.findByEmail(emailOf('gone')))!;
    await stores.eraseCustomer(id, NOW);
    await stores.erase('removed', NOW);

    expect(countCustomers(path, NOW)).toMatchObject({
      customers: 0,
      deletedByCustomer: 1,
      removedInRing: 1,
    });
  });

  it('prints numbers and fixed words, nothing about one customer', async () => {
    const nothing = describeCounts(countCustomers(path, NOW));
    await linkRing('alice', daysAgo(40));
    await connectDrive('alice');
    await plan('alice', running);
    await addClip('alice', daysAgo(1));

    const words = (text: string) => text.replace(/\d+/g, '#');
    const report = describeCounts(countCustomers(path, NOW));
    expect(report).not.toBe(nothing);
    expect(words(report)).toBe(words(nothing));
  });

  it('works while the server is stopped, and changes nothing', async () => {
    await linkRing('alice', daysAgo(1));
    stores.close();
    expect(countCustomers(path, NOW).customers).toBe(1);
    stores = openSqliteStores(path);
    expect(countCustomers(path, NOW).customers).toBe(1);
  });
});
