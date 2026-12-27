/**
 * What a customer reads before the second and third bill: the monthly email, the top card on Clips
 * and the pages after a plan ended. The numbers are of this month, a reason is named when clips are
 * missing, and nobody who saves to a computer is told that the clips are in Google Drive.
 */
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmailMessage } from '../src/email/ses.js';
import type { ClipRecord, NotSavedReason } from '../src/store/types.js';
import { link, ORIGIN, setup } from './helpers/setup.js';

const mia = { accountId: 'account-mia', email: 'mia@example.com' };
const DAY = 24 * 60 * 60_000;
/** The day the summary of November goes out. */
const NOW = Date.parse('2026-12-01T17:00:00Z');
const NOVEMBER = Date.parse('2026-11-12T17:00:00Z');
const CAMERAS = [
  { id: 'd1', name: 'Front Door' },
  { id: 'd2', name: 'Garage' },
  { id: 'd3', name: 'Shed' },
];
type Place = 'drive' | 'pc';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

/** Linked in September, with only the front door in the plan. */
async function home({ places = ['drive'] as Place[] } = {}) {
  const emails: EmailMessage[] = [];
  const context = setup({
    companion: true,
    emailTransport: { send: async (email) => ({ messageId: String(emails.push(email)) }) },
  });
  const { fake, stores } = context;
  fake.setDevices(mia.accountId, CAMERAS);
  fake.setSubscriptions(mia.accountId, [{ devices: ['d1'], expiresAt: NOW + 20 * DAY }]);
  const cookie = (await link(context, mia)).headers['set-cookie']![0]!.split(';')[0]!;
  const connection = (await stores.connections.get(mia.accountId))!;
  const linkedAt = NOW - 80 * DAY;
  await stores.connections.replace({ ...connection, linkedAt, confirmedAt: linkedAt }, connection.version);
  if (places.includes('drive')) {
    const started = await request(context.app).post('/api/drive/connect').set('Cookie', cookie)
      .set('Origin', ORIGIN).type('form').send({ accountId: mia.accountId, timeZone: 'America/New_York' }).expect(303);
    context.google.addCode('google');
    await request(context.app).get('/api/drive/callback').set('Cookie', cookie).query({
      state: new URL(started.headers.location!).searchParams.get('state')!, code: 'google',
    }).expect(303);
  }
  if (places.includes('pc')) {
    await stores.companions.add({
      id: 'pc-1', accountId: mia.accountId, name: 'Home PC', tokenHash: 'hash', pairedAt: linkedAt, lastSeenAt: NOW,
    });
  }
  await context.maintain();

  let serial = 0;
  const add = async (at: number, clip: Partial<ClipRecord>) => {
    const id = `clip-${(serial += 1)}`;
    await stores.clips.add({
      id, accountId: mia.accountId, deviceId: 'd1', kind: 'motion', eventTime: at, createdAt: at,
      status: 'waiting', attempts: 1, ...clip,
    });
    return id;
  };
  return {
    ...context,
    emails,
    async saved(at: number, place: Place = 'drive') {
      const id = await add(at, {
        status: 'saved',
        ...(place === 'drive' && {
          saved: { start: at, end: at + 30_000, prerollOffset: null, fileIds: [`file-${serial}`] },
        }),
      });
      if (place === 'pc') {
        await stores.companions.putCopy({
          companionId: 'pc-1', clipId: id, accountId: mia.accountId, version: '1', status: 'saved', at,
        });
      }
    },
    missed: (at: number, reason: NotSavedReason, deviceId = 'd1') =>
      add(at, { status: 'not_saved', reason, deviceId }),
    async endPlan() {
      vi.setSystemTime(NOW + 21 * DAY);
      fake.setSubscriptions(mia.accountId, []);
      await context.maintain();
    },
    async email() {
      await context.alerts.runDue();
      return emails.filter(({ subject }) => / in (November|December)$/.test(subject)).at(-1)!;
    },
    async read(path: string) {
      return (await request(context.app).get(path).set('Cookie', cookie).expect(200)).text;
    },
  };
}

describe('the monthly email', () => {
  it.each<[string, NotSavedReason, string[], string]>([
    ['one camera outside the plan', 'not_subscribed', ['d2'], "2 clips weren't saved. Garage wasn't in your plan."],
    ['two cameras outside the plan', 'not_subscribed', ['d2', 'd3'], "4 clips weren't saved. 2 cameras weren't in your plan."],
    ['a home that does not record', 'no_recording', ['d1'], "2 clips weren't saved. Ring had no video ready."],
  ])('gives the reason for %s', async (_, reason, devices, words) => {
    const customer = await home();
    await customer.saved(NOVEMBER);
    for (const device of devices) {
      await customer.missed(NOVEMBER + 60_000, reason, device);
      await customer.missed(NOVEMBER + 120_000, reason, device);
    }
    const { subject, text } = await customer.email();
    expect(subject).toBe('1 clip saved in November');
    expect(text.replace(/\s+/g, ' ')).toContain(words);
  });

  it('calls a month without activity quiet, not a failure', async () => {
    const customer = await home();
    await customer.saved(NOVEMBER - 30 * DAY);
    const quiet = await customer.email();
    expect(quiet.subject).toBe('No new clips in November');
    expect(quiet.text).toContain('Ring reported no activity.');
  });

  it.each<[Place[], string]>([
    [['drive'], 'Safe in your Google Drive.'],
    [['pc'], 'Safe on your PC or NAS.'],
    [['drive', 'pc'], 'Safe in your Google Drive, PC or NAS.'],
  ])('knows that the clips are in %j', async (places, words) => {
    const customer = await home({ places });
    for (const place of places) await customer.saved(NOVEMBER, place);
    expect((await customer.email()).text).toContain(words);
  });

  it('does not blame a camera after the plan ended', async () => {
    const customer = await home();
    await customer.saved(NOVEMBER);
    await customer.endPlan();
    await customer.missed(NOW + 22 * DAY, 'not_subscribed');
    vi.setSystemTime(Date.parse('2027-01-02T17:00:00Z'));
    const { subject, text } = await customer.email();
    expect(subject).toBe('No clips saved in December');
    expect(text).toContain("New clips aren't saved.");
    expect(text).not.toContain("wasn't in your plan");
  });

  describe('month after month', () => {
    const MONTHS = ['2027-01', '2027-02', '2027-03', '2027-04'];
    /** The subject of the summary that goes out early in each month, or nothing. */
    const summaries = async (customer: Awaited<ReturnType<typeof home>>, months = MONTHS) => {
      const subjects: (string | undefined)[] = [];
      for (const month of months) {
        vi.setSystemTime(Date.parse(`${month}-02T17:00:00Z`));
        const before = customer.emails.length;
        await customer.maintain();
        await customer.alerts.runDue();
        await customer.alerts.runDue();
        const sent = customer.emails.slice(before).filter(({ subject }) => / in [A-Z][a-z]+$/.test(subject));
        expect(sent.length, month).toBeLessThanOrEqual(1);
        subjects.push(sent[0]?.subject);
      }
      return subjects;
    };

    it('ends with the last month of the plan', async () => {
      const customer = await home();
      await customer.saved(NOVEMBER);
      await customer.endPlan();
      // Ring still reports what happens. Nothing of it is saved, and nobody is told so each month.
      await customer.missed(Date.parse('2027-01-10T17:00:00Z'), 'not_subscribed');
      expect(await summaries(customer)).toEqual(['No clips saved in December', undefined, undefined, undefined]);
    });

    it('still comes for a month with a saved clip after the plan ended', async () => {
      const customer = await home();
      await customer.endPlan();
      await customer.saved(Date.parse('2027-01-10T17:00:00Z'));
      expect(await summaries(customer)).toEqual([
        'No clips saved in December', '1 clip saved in January', undefined, undefined,
      ]);
    });

    it('starts again with the plan, and leaves out the months without one', async () => {
      const customer = await home();
      await customer.saved(NOVEMBER);
      await customer.endPlan();
      expect(await summaries(customer, MONTHS.slice(0, 2))).toEqual(['No clips saved in December', undefined]);
      vi.setSystemTime(Date.parse('2027-02-10T17:00:00Z'));
      customer.fake.setSubscriptions(mia.accountId, [
        { devices: ['d1'], expiresAt: Date.parse('2027-06-10T17:00:00Z') },
      ]);
      const before = customer.emails.length;
      await customer.maintain();
      await customer.alerts.runDue();
      expect(customer.emails.slice(before).map(({ subject }) => subject)).not.toContainEqual(
        expect.stringContaining('in January'),
      );
      await customer.saved(Date.parse('2027-02-12T17:00:00Z'));
      expect(await summaries(customer, MONTHS.slice(2))).toEqual([
        '1 clip saved in February', 'No new clips in March',
      ]);
    });

    it('comes every month while the plan never ended', async () => {
      const customer = await home();
      customer.fake.setSubscriptions(mia.accountId, [
        { devices: ['d1'], expiresAt: Date.parse('2027-06-10T17:00:00Z') },
      ]);
      await customer.saved(NOVEMBER);
      await customer.missed(Date.parse('2027-01-10T17:00:00Z'), 'no_recording');
      expect(await summaries(customer)).toEqual([
        'No new clips in December', 'No clips saved in January', 'No new clips in February', 'No new clips in March',
      ]);
    });
  });
});

describe('the top card on Clips', () => {
  it('says what the last 30 days brought, once that is not the total', async () => {
    const customer = await home();
    for (const days of [1, 2, 29]) await customer.saved(NOW - days * DAY);
    expect(await customer.read('/clips')).not.toContain('in the last 30 days');
    await customer.saved(NOW - 31 * DAY);
    const text = await customer.read('/clips');
    expect(text).toContain('<div class="num">4</div>');
    expect(text).toContain('<p class="sub">3 in the last 30 days</p>');
  });

  it('never counts to zero, and stops with the plan', async () => {
    const quiet = await home();
    for (const days of [40, 50]) await quiet.saved(NOW - days * DAY);
    expect(await quiet.read('/clips')).not.toContain('in the last 30 days');
    const ended = await home();
    for (const days of [1, 50]) await ended.saved(NOW - days * DAY);
    await ended.endPlan();
    expect(await ended.read('/clips')).not.toContain('in the last 30 days');
  });

  it('tells a home that does not record what is missing', async () => {
    const customer = await home();
    const NEEDS = 'Cameras need a Ring Protect plan to record.';
    expect(await customer.read('/clips')).toContain('Ready for');
    expect(await customer.read('/clips')).not.toContain(NEEDS);
    await customer.missed(NOW - 60_000, 'no_recording');
    const text = await customer.read('/clips');
    expect(text.split(NEEDS)).toHaveLength(2);
    expect(text).not.toContain('Walk past');
    expect(text).not.toContain('<span>Saving</span>');
    await customer.saved(NOW - 30_000);
    await customer.missed(NOW - 10_000, 'no_recording');
    expect(await customer.read('/clips')).not.toContain(NEEDS);
  });
});

describe('after the plan ended', () => {
  it.each<[Place[], string]>([
    [['drive'], 'in Drive.'],
    [['pc'], 'on your PC or NAS.'],
    [['drive', 'pc'], 'in your Drive, PC or NAS.'],
  ])('says that the clips in %j stay there', async (places, words) => {
    const customer = await home({ places });
    for (const place of places) await customer.saved(NOVEMBER, place);
    const [active, count] = [await customer.read('/settings'), places.length];
    expect(active).toContain(`Saved clips stay ${words}`);
    await customer.endPlan();
    const stay = count === 1 ? `Your saved clip stays ${words}` : `Your ${count} saved clips stay ${words}`;
    for (const path of ['/ring/linked', '/settings']) expect(await customer.read(path), path).toContain(stay);
  });

  it('does not make Google Drive a step for someone who saves to a computer', async () => {
    const customer = await home({ places: ['pc'] });
    await customer.saved(NOVEMBER, 'pc');
    await customer.endPlan();
    const text = await customer.read('/ring/linked');
    expect(text).toContain('Restart your plan');
    expect(text).toContain('<h2>Google Drive</h2>');
    expect(text).not.toContain('Then connect Google Drive');
  });
});
