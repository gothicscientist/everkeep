import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EmailMessage, EmailTransport } from '../src/email/ses.js';
import { link, ORIGIN, setup } from './helpers/setup.js';

function createMemoryMail(): { sent: EmailMessage[]; transport: EmailTransport } {
  const sent: EmailMessage[] = [];
  return {
    sent,
    transport: {
      async send(message) {
        sent.push(message);
        return { messageId: `alert-${sent.length}` };
      },
    },
  };
}

describe('calm email alert engine, preferences, and one-click unsubscribe', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends immediate saving-stopped alerts once when Drive disconnects or fills up', async () => {
    let clock = Date.parse('2026-12-25T15:00:00Z');
    const mail = createMemoryMail();
    // Ring's link time comes from Date, and clips from before the link are not kept.
    vi.useFakeTimers({ toFake: ['Date'], now: clock });
    const ctx = setup({ emailTransport: mail.transport, now: () => clock });
    await link(ctx, { accountId: 'acct-save', email: 'save@example.com' });

    await ctx.stores.billing.put({
      accountId: 'acct-save',
      coverage: [{ deviceIds: ['cam-1'], locationIds: [], expiresAt: clock + 30 * 86_400_000 }],
      updatedAt: clock,
    });
    await ctx.stores.drive.put({
      accountId: 'acct-save',
      sealedTokens: 'sealed',
      status: 'needs_reconnect',
      connectedAt: clock - 1000,
    });

    // First run sends the disconnect alert.
    expect((await ctx.alerts.runDue()).sent).toBe(1);
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]!.subject).toContain('Reconnect Google Drive');
    expect(mail.sent[0]!.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');

    // Second run does not spam.
    expect((await ctx.alerts.runDue()).sent).toBe(0);

    // Drive reconnects and storage fills up -> storage_full alert fires.
    clock += 60_000;
    await ctx.stores.drive.put({
      accountId: 'acct-save',
      sealedTokens: 'sealed-2',
      status: 'active',
      connectedAt: clock,
    });
    await ctx.stores.clips.add({
      id: 'clip-full',
      accountId: 'acct-save',
      deviceId: 'cam-1',
      kind: 'motion',
      eventTime: clock,
      createdAt: clock,
      status: 'waiting',
      reason: 'storage_full',
      attempts: 1,
    });
    expect((await ctx.alerts.runDue()).sent).toBe(1);
    expect(mail.sent[1]!.subject).toContain('Google Drive is full');
    expect((await ctx.alerts.runDue()).sent).toBe(0);

    // The customer frees up space and the clip is saved: no new email the next day.
    const waiting = (await ctx.stores.clips.get('clip-full'))!;
    await ctx.stores.clips.update({ ...waiting, status: 'saved', reason: undefined });
    clock += 20 * 60 * 60_000;
    expect((await ctx.alerts.runDue()).sent).toBe(0);
  });

  it('says once per link that Ring is signed out, and how to link again', async () => {
    const mail = createMemoryMail();
    const ctx = setup({ emailTransport: mail.transport });
    const account = { accountId: 'acct-end', email: 'end@example.com' };
    await link(ctx, account);
    const endLink = async () => {
      ctx.fake.revokeAccessTokens();
      ctx.fake.revokeRefreshTokens();
      await expect(
        ctx.connections.withAuth(account.accountId, (auth) => ctx.client.getProfile(auth)),
      ).rejects.toThrow('link Ring again');
    };
    // The plan runs out a moment after Ring was last asked, and it cannot be asked any more.
    const { refreshedAt } = (await ctx.stores.connections.get(account.accountId))!;
    await ctx.stores.billing.put({
      accountId: account.accountId,
      coverage: [{ deviceIds: ['cam-1'], locationIds: [], expiresAt: refreshedAt + 1 }],
      updatedAt: refreshedAt,
    });

    await endLink();
    expect((await ctx.alerts.runDue()).sent).toBe(1);
    expect((await ctx.alerts.runDue()).sent).toBe(0);
    const [email] = mail.sent;
    expect(email!.to).toBe(account.email);
    expect(email!.subject).toBe('Everkeep: Ring is signed out, saving has stopped');
    for (const body of [email!.html, email!.text]) {
      expect(body).toContain('Ring is signed out');
      expect(body).toContain('Saving paused.');
      expect(body).toContain('Reopen Everkeep in the Ring app to reconnect.');
      expect(body).toContain(
        'Removing your last Ring link deletes your Everkeep account.',
      );
      expect(body).toContain('Saved clips stay in Google Drive.');
      expect(body).not.toContain('To start saving again');
      expect(body).not.toContain('Finish linking');
      expect(body).not.toContain('/ring/link');
    }
    expect(email!.text).toContain('Reopen Everkeep in the Ring app to reconnect.');
    expect(email!.html).not.toContain('display:inline-block;background:#1B6B4F');

    // Linked again, and that link ends too: a new email.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await link(ctx, account, 'code-2');
    expect((await ctx.stores.connections.get(account.accountId))?.status).toBe('active');
    const again = (await ctx.stores.connections.get(account.accountId))!;
    await ctx.stores.billing.put({
      accountId: account.accountId,
      coverage: [{ deviceIds: ['cam-1'], locationIds: [], expiresAt: again.refreshedAt + 1 }],
      updatedAt: again.refreshedAt,
    });
    await endLink();
    expect((await ctx.alerts.runDue()).sent).toBe(1);
  });

  it.each([
    ['the customer turned these emails off', { expiresIn: 1000, deviceIds: ['cam-1'], on: false }],
    ['the plan had ended before', { expiresIn: 0, deviceIds: ['cam-1'], on: true }],
    ['the plan covers no camera any more', { expiresIn: 1000, deviceIds: [], on: true }],
  ])('sends nothing about an ended Ring link when %s', async (_why, { expiresIn, deviceIds, on }) => {
    const mail = createMemoryMail();
    const ctx = setup({ emailTransport: mail.transport });
    await link(ctx, { accountId: 'acct-quiet', email: 'quiet@example.com' });
    const connection = (await ctx.stores.connections.get('acct-quiet'))!;
    await ctx.stores.alerts.setPrefs(connection.userId, { savingStopped: on }, Date.now());
    await ctx.stores.billing.put({
      accountId: 'acct-quiet',
      coverage: [{ deviceIds, locationIds: [], expiresAt: connection.refreshedAt + expiresIn }],
      updatedAt: connection.refreshedAt,
    });
    await ctx.stores.connections.replace(
      { ...connection, status: 'needs_relink', version: connection.version + 1 },
      connection.version,
    );
    expect((await ctx.alerts.runDue()).sent).toBe(0);
    expect(mail.sent).toHaveLength(0);
  });

  describe('first clip saved', () => {
    const DAY = 86_400_000;

    /** A paying customer with Google Drive connected and one camera, Front Door. */
    async function customer(accountId = 'acct-first') {
      const mail = createMemoryMail();
      const time = { now: Date.now() + 60_000 };
      const ctx = setup({ emailTransport: mail.transport, now: () => time.now });
      const { stores } = ctx;
      async function addAccount(id: string, code?: string) {
        await link(ctx, { accountId: id, email: 'first@example.com' }, code);
        await stores.billing.put({
          accountId: id,
          coverage: [{ deviceIds: ['cam-1'], locationIds: [], expiresAt: time.now + 60 * DAY }],
          updatedAt: time.now,
        });
        await stores.drive.put({
          accountId: id,
          sealedTokens: 'sealed',
          status: 'active',
          connectedAt: time.now,
        });
        await stores.cameras.put({
          accountId: id,
          deviceId: 'cam-1',
          name: 'Front Door',
          isCamera: true,
          encrypted: false,
          checkedAt: time.now,
        });
      }
      await addAccount(accountId);
      const user = (await stores.users.findByEmail('first@example.com'))!;
      await stores.users.setTimeZone(user.id, 'America/New_York');
      // Off, so that a test run at the end of a month does not get the summary too.
      await stores.alerts.setPrefs(user.id, { monthlyDigest: false }, time.now);

      /** Saved in Google Drive, or only on a computer. */
      const save = (id: string, { inDrive = true, account = accountId } = {}) =>
        stores.clips.add({
          id,
          accountId: account,
          deviceId: 'cam-1',
          kind: 'motion',
          eventTime: time.now,
          createdAt: time.now,
          status: 'saved',
          attempts: 0,
          ...(inDrive && {
            saved: {
              start: time.now,
              end: time.now + 30_000,
              prerollOffset: null,
              fileIds: [`file-${id}`],
              files: [
                { id: `file-${id}`, name: `${id}.mp4`, bytes: 1, sha256: 'a', savedAt: time.now },
              ],
            },
          }),
        });
      const camera = (state: 'online' | 'offline', account = accountId) =>
        stores.cameras.observe({ accountId: account, deviceId: 'cam-1', at: time.now, state, source: 'event' });
      const run = async () => {
        const before = mail.sent.length;
        await ctx.alerts.runDue();
        return mail.sent.slice(before).map((email) => email.subject);
      };
      return { ...ctx, mail, time, user, addAccount, save, camera, run };
    }

    const FIRST = 'Your first clip is saved';

    it('is sent once ever, for a copy in Google Drive, and stops with all emails', async () => {
      const c = await customer();
      expect(await c.run()).toEqual([]);
      await c.save('on-pc', { inDrive: false });
      expect(await c.run()).toEqual([]);

      c.time.now += 60_000;
      const savedAt = c.time.now;
      await c.save('in-drive');
      expect(await c.run()).toEqual([FIRST]);
      const [email] = c.mail.sent;
      const local = (options: Intl.DateTimeFormatOptions) =>
        new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', ...options }).format(savedAt);
      expect(email!.to).toBe('first@example.com');
      expect(email!.text).toContain(
        `Front Door, ${local({ dateStyle: 'medium' })}, ${local({ timeStyle: 'short' })}`,
      );

      // Not for later clips, and not for a second Ring account of the same customer.
      c.time.now += 2 * DAY;
      await c.save('later');
      await c.addAccount('acct-second', 'code-2');
      await c.save('second', { account: 'acct-second' });
      expect(await c.run()).toEqual([]);

      const stop = /<(.+)>/.exec(email!.headers!['List-Unsubscribe']!)![1]!;
      await request(c.app)
        .post(stop.replace(ORIGIN, ''))
        .type('form')
        .send({ 'List-Unsubscribe': 'One-Click' })
        .expect(200);
      expect(await c.stores.alerts.getPrefs(c.user.id)).toEqual({
        savingStopped: false,
        cameraOffline: false,
        offlineEvery: 'day',
        monthlyDigest: false,
      });
    });

    it('is not sent when every email is off, and is sent when one is on', async () => {
      const c = await customer();
      const off = { savingStopped: false, cameraOffline: false, monthlyDigest: false };
      await c.stores.alerts.setPrefs(c.user.id, off, c.time.now);
      await c.save('clip');
      expect(await c.run()).toEqual([]);
      await c.stores.alerts.setPrefs(c.user.id, { monthlyDigest: true }, c.time.now);
      expect(await c.run()).toEqual([FIRST]);
    });

    it('is not sent when saving has stopped, or when the first clip is old news', async () => {
      const ended = await customer();
      await ended.save('clip');
      await ended.stores.billing.put({
        accountId: 'acct-first',
        coverage: [{ deviceIds: ['cam-1'], locationIds: [], expiresAt: ended.time.now - 1 }],
        updatedAt: ended.time.now,
      });
      expect(await ended.run()).toEqual([]);

      const signedOut = await customer();
      await signedOut.save('clip');
      const drive = (await signedOut.stores.drive.get('acct-first'))!;
      await signedOut.stores.drive.put({ ...drive, status: 'needs_reconnect' });
      expect(await signedOut.run()).toEqual(['Everkeep: Reconnect Google Drive to keep saving clips']);

      const old = await customer();
      await old.save('clip');
      old.time.now += 3 * DAY + 1;
      await old.save('new');
      expect(await old.run()).toEqual([]);
    });

    it('waits a day after an offline alert', async () => {
      const c = await customer();
      await c.camera('online');
      c.time.now += 60_000;
      await c.camera('offline');
      c.time.now += 20 * 60_000;
      await c.save('clip');
      expect(await c.run()).toEqual(['Front Door is offline']);
      c.time.now += DAY - 1;
      expect(await c.run()).toEqual([]);
      c.time.now += 1;
      expect(await c.run()).toEqual([FIRST]);
    });

    it('holds an offline alert and the monthly summary back for a day', async () => {
      const c = await customer();
      await c.stores.alerts.setPrefs(c.user.id, { monthlyDigest: true }, c.time.now);
      await c.camera('online');
      // The last evening of a month, so the summary is due the next morning.
      const today = new Date(c.time.now);
      c.time.now = Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1, 2);
      await c.save('clip');
      expect(await c.run()).toEqual([FIRST]);
      await c.camera('offline');
      c.time.now += DAY - 1;
      expect(await c.run()).toEqual([]);
      c.time.now += 1;
      const sent = await c.run();
      expect(sent).toHaveLength(2);
      expect(sent[0]).toBe('Front Door is offline');
      expect(sent[1]).toMatch(/^1 clip saved in /);
    });

    describe('one routine email a day, across all Ring accounts of a customer', () => {
      const BACK = 'Front Door is back online';
      const OFFLINE = 'Front Door is offline';

      /** Two Ring accounts, each with a camera that has just been reported offline. */
      async function twoOffline() {
        const c = await customer();
        await c.addAccount('acct-second', 'code-second');
        for (const account of ['acct-first', 'acct-second']) {
          await c.camera('online', account);
          await c.stores.cameras.observe({
            accountId: account,
            deviceId: 'cam-1',
            at: c.time.now + 60_000,
            state: 'offline',
            source: 'event',
          });
        }
        c.time.now += 20 * 60_000;
        // Offline alerts are not routine: neither waits for the other.
        expect(await c.run()).toEqual([OFFLINE, OFFLINE]);
        c.time.now += 60_000;
        return c;
      }

      it('holds the second back-online email for a day, and then sends it', async () => {
        const c = await twoOffline();
        await c.camera('online', 'acct-first');
        await c.camera('online', 'acct-second');
        expect(await c.run()).toEqual([BACK]);
        c.time.now += DAY - 1;
        expect(await c.run()).toEqual([]);
        c.time.now += 1;
        expect(await c.run()).toEqual([BACK]);
        c.time.now += DAY;
        expect(await c.run()).toEqual([]);
      });

      it('does not say that a camera is back when it went offline again meanwhile', async () => {
        const c = await twoOffline();
        await c.camera('online', 'acct-first');
        await c.camera('online', 'acct-second');
        expect(await c.run()).toEqual([BACK]);
        c.time.now += DAY - 60 * 60_000;
        await c.camera('offline', 'acct-second');
        c.time.now += 60 * 60_000;
        // The offline alert does not wait, and the old good news is no longer true.
        expect(await c.run()).toEqual([OFFLINE]);
        c.time.now += 30 * 60_000;
        await c.camera('online', 'acct-second');
        // One camera, although it was offline twice.
        expect(await c.run()).toEqual([BACK]);
        expect(c.mail.sent.at(-1)!.text).toContain('1 hr 30 min');
        c.time.now += DAY;
        expect(await c.run()).toEqual([]);
      });

      it('sends one monthly summary a day, before news of a camera that is back', async () => {
        const c = await customer();
        await c.addAccount('acct-second', 'code-second');
        await c.stores.alerts.setPrefs(c.user.id, { monthlyDigest: true }, c.time.now);
        await c.camera('online');
        // The last evening of a month, so the summaries are due the next morning.
        const today = new Date(c.time.now);
        c.time.now = Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1, 2);
        await c.save('clip');
        await c.save('clip-2', { account: 'acct-second' });
        expect(await c.run()).toEqual([FIRST]);
        await c.camera('offline');
        c.time.now += DAY;
        expect(await c.run()).toEqual([OFFLINE, expect.stringMatching(/^1 clip saved in /)]);
        await c.camera('online');
        c.time.now += DAY - 1;
        expect(await c.run()).toEqual([]);
        c.time.now += 1;
        expect(await c.run()).toEqual([expect.stringMatching(/^1 clip saved in /)]);
        c.time.now += DAY;
        expect(await c.run()).toEqual([BACK]);
        c.time.now += DAY;
        expect(await c.run()).toEqual([]);
      });
    });
  });

  it('waits 15 minutes before alerting offline cameras, coalesces drops, and sends one recovery email', async () => {
    let clock = Date.parse('2026-12-25T18:00:00Z');
    const mail = createMemoryMail();
    const ctx = setup({ emailTransport: mail.transport, now: () => clock });
    await link(ctx, { accountId: 'acct-off', email: 'off@example.com' });
    const conn = (await ctx.stores.connections.get('acct-off'))!;
    // Ensure link timestamps precede the offline events.
    const start = Math.max(clock, conn.confirmedAt + 10_000);
    clock = start;

    await ctx.stores.billing.put({
      accountId: 'acct-off',
      coverage: [
        {
          deviceIds: ['cam-1', 'cam-2', 'cam-3'],
          locationIds: [],
          expiresAt: clock + 30 * 86_400_000,
        },
      ],
      updatedAt: clock,
    });
    for (const [deviceId, name] of [
      ['cam-1', 'Front Door'],
      ['cam-2', 'Driveway'],
      ['cam-3', 'Garage'],
    ] as const) {
      await ctx.stores.cameras.put({
        accountId: 'acct-off',
        deviceId,
        name,
        isCamera: true,
        encrypted: false,
        checkedAt: clock,
      });
      await ctx.stores.cameras.observe({
        accountId: 'acct-off',
        deviceId,
        at: clock,
        state: 'online',
        source: 'event',
      });
    }

    // Two cameras go offline within 5 minutes of each other.
    clock += 60_000;
    const drop1 = clock;
    await ctx.stores.cameras.observe({
      accountId: 'acct-off',
      deviceId: 'cam-2',
      at: drop1,
      state: 'offline',
      source: 'event',
    });
    await ctx.stores.cameras.observe({
      accountId: 'acct-off',
      deviceId: 'cam-3',
      at: drop1 + 3 * 60_000,
      state: 'offline',
      source: 'event',
    });

    // At +10 minutes: still under 15-minute double-check -> 0 emails.
    clock = drop1 + 10 * 60_000;
    expect((await ctx.alerts.runDue()).sent).toBe(0);

    // At +20 minutes: both cameras confirmed offline >= 15 min -> ONE grouped email with Wi-Fi first.
    clock = drop1 + 20 * 60_000;
    expect((await ctx.alerts.runDue()).sent).toBe(1);
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]!.subject).toBe('2 cameras are offline');
    expect(mail.sent[0]!.text).toContain('They dropped together. Check Wi-Fi and power.');
    expect(mail.sent[0]!.text).toContain('Front Door is still saving.');

    // Repeated run does not spam.
    clock += 5 * 60_000;
    expect((await ctx.alerts.runDue()).sent).toBe(0);

    // Both cameras come back online after 40 minutes -> ONE recovery email.
    clock = drop1 + 40 * 60_000;
    await ctx.stores.cameras.observe({
      accountId: 'acct-off',
      deviceId: 'cam-2',
      at: clock,
      state: 'online',
      source: 'event',
    });
    await ctx.stores.cameras.observe({
      accountId: 'acct-off',
      deviceId: 'cam-3',
      at: clock,
      state: 'online',
      source: 'event',
    });
    expect((await ctx.alerts.runDue()).sent).toBe(1);
    expect(mail.sent[1]!.subject).toBe('2 cameras are back online');
    expect(mail.sent[1]!.text).toContain('Driveway offline');
    expect(mail.sent[1]!.text).toContain('40 min');

    // Second run does not repeat recovery email.
    expect((await ctx.alerts.runDue()).sent).toBe(0);

    // Brief 5-minute blip that recovers before 15 minutes sends neither offline nor recovery email.
    clock += 25 * 60 * 60_000;
    await ctx.stores.cameras.observe({
      accountId: 'acct-off',
      deviceId: 'cam-1',
      at: clock,
      state: 'offline',
      source: 'event',
    });
    await ctx.stores.cameras.observe({
      accountId: 'acct-off',
      deviceId: 'cam-1',
      at: clock + 5 * 60_000,
      state: 'online',
      source: 'event',
    });
    clock += 20 * 60_000;
    expect((await ctx.alerts.runDue()).sent).toBe(0);
  });

  it('sends offline alerts at most once a week when asked to, with every camera in it', async () => {
    const HOUR = 60 * 60_000;
    let clock = Date.parse('2026-12-20T20:00:00Z'); // 3 PM in New York
    vi.useFakeTimers({ toFake: ['Date'], now: clock });
    const mail = createMemoryMail();
    const ctx = setup({ emailTransport: mail.transport, now: () => clock });
    const accountId = 'acct-week';
    await link(ctx, { accountId, email: 'week@example.com' });
    const user = (await ctx.stores.users.findByEmail('week@example.com'))!;
    await ctx.stores.users.setTimeZone(user.id, 'America/New_York');
    await ctx.stores.alerts.setPrefs(user.id, { offlineEvery: 'week' }, clock);
    await ctx.stores.billing.put({
      accountId,
      coverage: [
        { deviceIds: ['a', 'b', 'c'], locationIds: [], expiresAt: clock + 60 * 24 * HOUR },
      ],
      updatedAt: clock,
    });
    const names = { a: 'Front Door', b: 'Garage', c: 'Backyard' };
    for (const [deviceId, name] of Object.entries(names)) {
      await ctx.stores.cameras.put({ accountId, deviceId, name, isCamera: true, checkedAt: clock });
    }
    const turn = (deviceId: string, state: 'online' | 'offline') =>
      ctx.stores.cameras.observe({ accountId, deviceId, at: clock, state, source: 'event' });
    const run = async () => {
      const before = mail.sent.length;
      await ctx.alerts.runDue();
      return mail.sent.slice(before).map((message) => message.subject);
    };

    await turn('a', 'offline');
    clock += HOUR;
    expect(await run()).toEqual(['Front Door is offline']);
    expect(mail.sent[0]!.text).toContain('Since 3:00 PM.');
    const firstBody = mail.sent[0]!.html.slice(mail.sent[0]!.html.indexOf('<table'));
    expect(firstBody.split('Since 3:00\u00a0PM.').length - 1).toBe(1);

    // Two more go offline on different days. A day later is too soon to say so.
    await turn('b', 'offline');
    clock += 48 * HOUR;
    await turn('c', 'offline');
    clock += HOUR;
    expect(await run()).toEqual([]);

    // Saving stopped does not wait.
    await ctx.stores.drive.put({
      accountId,
      sealedTokens: 'sealed',
      status: 'needs_reconnect',
      connectedAt: clock,
    });
    expect(await run()).toEqual(['Everkeep: Reconnect Google Drive to keep saving clips']);

    clock = Date.parse('2026-12-27T20:59:00Z');
    expect(await run()).toEqual([]);
    clock += 60_000;
    expect(await run()).toEqual(['3 cameras are offline']);
    const { text, html } = mail.sent.at(-1)!;
    expect(text).toContain(
      "Garage since Dec 20, 2026, 4:00 PM; Backyard since Dec 22, 2026, 4:00 PM. Front Door is still offline. New clips can't be saved until they reconnect.",
    );
    const weeklyBody = html.slice(html.indexOf('<table'));
    expect(weeklyBody.split('Dec\u00a020,\u00a02026, 4:00\u00a0PM').length - 1).toBe(1);
    expect(weeklyBody.split('Dec\u00a022,\u00a02026, 4:00\u00a0PM').length - 1).toBe(1);
    expect(weeklyBody.split('Front Door').length - 1).toBe(1);
    expect(weeklyBody.split('Still offline').length - 1).toBe(1);
    expect(text).toContain('Check power and Wi-Fi.');
    expect(text).not.toContain('dropped together');
    expect(text).not.toContain('still saving');
    expect(html).toContain('Front Door is still offline.');
    // Naming it again is not a new alert, so nothing repeats.
    clock += HOUR;
    expect(await run()).toEqual([]);

    // Once a day again: nothing holds the next one back for a week.
    await turn('a', 'online');
    expect(await run()).toEqual([expect.stringContaining('back online')]);
    await ctx.stores.alerts.setPrefs(user.id, { offlineEvery: 'day' }, clock);
    clock += HOUR;
    await turn('a', 'offline');
    clock += 23 * HOUR;
    expect(await run()).toEqual(['Front Door is offline']);
    const daily = mail.sent.at(-1)!.text;
    expect(daily).toContain('Since Dec 27, 2026, 6:00 PM.');
    expect(daily).not.toContain('still offline');
    expect(daily).not.toContain('still saving');
  });

  it('builds accurate first-month and mature monthly digests without duplicates', async () => {
    // Run on May 2, 2027 (evaluates April 2027).
    let clock = Date.parse('2027-05-02T14:00:00Z');
    const mail = createMemoryMail();
    const ctx = setup({ emailTransport: mail.transport, now: () => clock });

    // Link account with linkedAt in April 2027.
    const april10 = Date.parse('2027-04-10T15:00:00Z');
    await ctx.stores.pendingLinks.put({
      accountId: 'acct-dig',
      sealedTokens: 'sealed',
      hardwareId: 'hw-1',
      createdAt: april10 - 1000,
      grantedAt: april10 - 1000,
    });
    const pending = (await ctx.stores.pendingLinks.list())[0]!;
    const user = (await ctx.stores.link(pending, 'digest@example.com', april10, april10))!;
    await ctx.stores.users.setTimeZone(user.id, 'America/New_York');

    await ctx.stores.billing.put({
      accountId: 'acct-dig',
      coverage: [{ deviceIds: ['cam-a'], locationIds: [], expiresAt: clock + 30 * 86_400_000 }],
      updatedAt: april10,
    });
    await ctx.stores.cameras.put({
      accountId: 'acct-dig',
      deviceId: 'cam-a',
      name: 'Front Door',
      isCamera: true,
      encrypted: false,
      checkedAt: april10,
    });

    await ctx.stores.clips.add({
      id: 'c-1',
      accountId: 'acct-dig',
      deviceId: 'cam-a',
      deviceName: 'Front Door',
      kind: 'motion',
      eventTime: april10 + 3600_000,
      createdAt: april10 + 3600_000,
      status: 'saved',
      attempts: 1,
      saved: {
        start: april10 + 3600_000,
        end: april10 + 3630_000,
        prerollOffset: null,
        fileIds: ['drv-1'],
      },
    });
    await ctx.stores.clips.add({
      id: 'c-2',
      accountId: 'acct-dig',
      deviceId: 'cam-a',
      deviceName: 'Front Door',
      kind: 'ding',
      eventTime: april10 + 7200_000,
      createdAt: april10 + 7200_000,
      status: 'not_saved',
      reason: 'storage_full',
      attempts: 3,
    });

    // First month: omits "past 180 days", states exact date first clip turns 180 days old.
    expect((await ctx.alerts.runDue()).sent).toBe(1);
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]!.subject).toBe('1 clip saved in April');
    expect(mail.sent[0]!.text).not.toContain('past 180 days');
    expect(mail.sent[0]!.text).toContain('First clips reach 180 days on');
    expect(mail.sent[0]!.text).toContain("1 clip wasn't saved.");
    expect(mail.sent[0]!.text).toContain('Google Drive was full');

    expect(mail.sent[0]!.html).not.toContain('Plan ended');
    // Idempotent: second run sends 0.
    expect((await ctx.alerts.runDue()).sent).toBe(0);

    // Advance 7 months into Nov 2027 -> April clip is now >180 days old!
    clock = Date.parse('2027-11-02T14:00:00Z');
    const oct15 = Date.parse('2027-10-15T15:00:00Z');
    await ctx.stores.clips.add({
      id: 'c-oct',
      accountId: 'acct-dig',
      deviceId: 'cam-a',
      deviceName: 'Front Door',
      kind: 'motion',
      eventTime: oct15,
      createdAt: oct15,
      status: 'saved',
      attempts: 1,
      saved: { start: oct15, end: oct15 + 30_000, prerollOffset: null, fileIds: ['drv-2'] },
    });
    expect((await ctx.alerts.runDue()).sent).toBe(1);
    expect(mail.sent[1]!.subject).toBe('1 clip saved in October');
    expect(mail.sent[1]!.text).toContain('past 180 days');
    expect(mail.sent[1]!.text).not.toContain('in your plan');
    // A stale expiry is not confirmation that the customer stopped paying.
    for (const body of [mail.sent[1]!.html, mail.sent[1]!.text]) {
      expect(body).not.toContain('Plan ended');
      expect(body).not.toContain('Restart plan');
      expect(body).toContain('Open Everkeep');
    }
    // Five offline times in November: three are named, the rest are counted.
    const nov10 = Date.parse('2027-11-10T15:00:00Z');
    for (let day = 0; day < 5; day++) {
      const at = nov10 + day * 86_400_000;
      const event = { accountId: 'acct-dig', deviceId: 'cam-a', source: 'event' } as const;
      await ctx.stores.cameras.observe({ ...event, at, state: 'offline' });
      await ctx.stores.cameras.observe({ ...event, at: at + 3600_000, state: 'online' });
    }
    clock = Date.parse('2027-12-02T14:00:00Z');
    // The last subscription ended on November 30 in New York, December 1 UTC.
    await ctx.stores.billing.put({
      accountId: 'acct-dig',
      coverage: [
        { deviceIds: ['cam-a'], locationIds: [], expiresAt: Date.parse('2027-11-20T12:00:00Z') },
        { deviceIds: ['cam-b'], locationIds: [], expiresAt: Date.parse('2027-12-01T01:00:00Z') },
      ],
      updatedAt: clock,
    });
    await ctx.alerts.runDue();
    const november = mail.sent.at(-1)!;
    expect(november.subject).toBe('No clips saved in November');
    for (const body of [november.html, november.text]) {
      expect(body.replaceAll('&#39;', "'")).toContain("Plan ended Nov 30, 2027. New clips aren't saved.");
      expect(body).toContain('Restart plan');
      expect(body).toMatch(/https:[^"\s]+\/ring\/linked/);
      expect(body).not.toContain('Open Everkeep');
      expect(body).not.toContain('in your plan');
    }
    expect(november.text.match(/Front Door was offline for/g)).toHaveLength(3);
    expect(november.text).toContain('There were 2 more offline times.');

    // The plan is back, so the summaries go on.
    await ctx.stores.billing.put({
      accountId: 'acct-dig',
      coverage: [{ deviceIds: ['cam-a'], locationIds: [], expiresAt: Date.parse('2029-06-01T12:00:00Z') }],
      updatedAt: clock,
    });

    // Several times on one day are one line, and only days that are not shown are counted.
    const dec9 = Date.parse('2027-12-09T15:00:00Z');
    const offline = async (deviceId: string, at: number, minutes: number) => {
      const event = { accountId: 'acct-dig', deviceId, source: 'event' } as const;
      await ctx.stores.cameras.observe({ ...event, at, state: 'offline' });
      await ctx.stores.cameras.observe({ ...event, at: at + minutes * 60_000, state: 'online' });
    };
    for (let i = 0; i < 4; i++) await offline('cam-a', dec9 + i * 3600_000, 30);
    await offline('cam-a', dec9 + 86_400_000, 45);
    clock = Date.parse('2028-01-02T15:00:00Z');
    await ctx.alerts.runDue();
    const december = mail.sent.at(-1)!;
    expect(december.subject).toBe('No new clips in December');
    for (const body of [december.html, december.text]) {
      expect(body.split('Front Door was offline')).toHaveLength(3);
      expect(body).toContain('Front Door was offline 4 times on Dec 9, 2027, 2 hr in total.');
      expect(body).toContain('Front Door was offline for 45 min on Dec 10, 2027.');
      expect(body).not.toContain('more offline time');
    }

    // An outage over midnight at the end of a month: each summary counts only its own hours.
    await offline('cam-a', Date.parse('2028-11-30T05:00:00-05:00'), 16 * 60);
    await offline('cam-a', Date.parse('2028-11-30T22:00:00-05:00'), 10 * 60);
    clock = Date.parse('2028-12-02T15:00:00Z');
    await ctx.alerts.runDue();
    const before = mail.sent.at(-1)!;
    expect(before.subject).toBe('No new clips in November');
    clock = Date.parse('2029-01-02T15:00:00Z');
    await ctx.alerts.runDue();
    const after = mail.sent.at(-1)!;
    expect(after.subject).toBe('No new clips in December');
    for (const kind of ['html', 'text'] as const) {
      expect(before[kind].split('Front Door was offline')).toHaveLength(2);
      expect(before[kind]).toContain('Front Door was offline 2 times on Nov 30, 2028, 18 hr in total.');
      expect(after[kind].split('Front Door was offline')).toHaveLength(2);
      expect(after[kind]).toContain('Front Door was offline for 8 hr on Dec 1, 2028, continuing from the day before.');
    }
  });

  it('supports granular email preferences and scanner-safe / RFC 8058 one-click unsubscribe', async () => {
    const mail = createMemoryMail();
    const ctx = setup({ emailTransport: mail.transport });
    const linkRes = await link(ctx, { accountId: 'acct-pref', email: 'pref@example.com' });
    const cookie = linkRes.headers['set-cookie']!;
    const user = (await ctx.stores.users.findByEmail('pref@example.com'))!;

    // Signed-in user can view and update granular preferences.
    const prefPage = await request(ctx.app).get('/settings/emails').set('Cookie', cookie).expect(200);
    expect(prefPage.text).toContain('pref@example.com');

    await request(ctx.app)
      .post('/api/alerts/preferences')
      .set('Origin', ORIGIN)
      .set('Cookie', cookie)
      .type('form')
      .send({ savingStopped: 'yes', cameraOffline: 'yes', offlineEvery: 'week' })
      .expect(303);
    expect(await ctx.stores.alerts.getPrefs(user.id)).toEqual({
      savingStopped: true,
      cameraOffline: true,
      offlineEvery: 'week',
      monthlyDigest: false,
    });
    const weekly = await request(ctx.app).get('/settings/emails').set('Cookie', cookie).expect(200);
    expect(weekly.text).toContain('<option value="week" selected>Weekly</option>');
    expect(weekly.text).not.toContain('<option value="day" selected>');
    expect(weekly.text.match(/type="checkbox"/g)).toHaveLength(3);
    // How often sits under the offline choice, not beside it as a fourth setting.
    expect(weekly.text).toMatch(/Offline &amp; back online<\/label><\/li>\s*<li class="under">[^\n]*Offline emails/);
    expect(weekly.text).toContain('name="savingStopped" value="yes" checked');
    expect(weekly.text).toContain('name="cameraOffline" value="yes" checked');
    expect(weekly.text).toContain('name="monthlyDigest" value="yes">');

    // A missing or unknown choice changes nothing.
    for (const offlineEvery of [undefined, 'never']) {
      const kept = await request(ctx.app)
        .post('/api/alerts/preferences')
        .set({ Origin: ORIGIN, Cookie: cookie, Accept: 'application/json' })
        .type('form')
        .send({ savingStopped: 'yes', cameraOffline: 'yes', ...(offlineEvery && { offlineEvery }) })
        .expect(200);
      expect(kept.body.offlineEvery).toBe('week');
    }

    // Issue unsubscribe token for camera_offline.
    const token = ctx.unsubscribe.issue(user.id, 'camera_offline');

    // Scanner GET does NOT mutate preferences.
    await request(ctx.app).get(`/alerts/unsubscribe?token=${encodeURIComponent(token)}`).expect(200);
    expect((await ctx.stores.alerts.getPrefs(user.id)).cameraOffline).toBe(true);

    // RFC 8058 one-click POST (no Origin header) turns off only cameraOffline.
    const oneClick = await request(ctx.app)
      .post(`/alerts/unsubscribe?token=${encodeURIComponent(token)}`)
      .type('form')
      .send({ 'List-Unsubscribe': 'One-Click' })
      .expect(200);
    expect(oneClick.text).toBe('Unsubscribed');
    expect(await ctx.stores.alerts.getPrefs(user.id)).toEqual({
      savingStopped: true,
      cameraOffline: false,
      offlineEvery: 'week',
      monthlyDigest: false,
    });

    // The link in an email already sent still works after the customer links Ring again.
    const digest = ctx.unsubscribe.issue(user.id, 'saving_stopped');
    await link(ctx, { accountId: 'acct-pref', email: 'pref@example.com' }, 'code-2');
    await request(ctx.app)
      .post(`/alerts/unsubscribe?token=${encodeURIComponent(digest)}`)
      .type('form')
      .send({ 'List-Unsubscribe': 'One-Click' })
      .expect(200);
    expect((await ctx.stores.alerts.getPrefs(user.id)).savingStopped).toBe(false);

    // Account erasure invalidates existing unsubscribe tokens and wipes alert prefs.
    await ctx.connections.removeCustomer(user.id);
    await request(ctx.app)
      .post(`/alerts/unsubscribe?token=${encodeURIComponent(token)}`)
      .type('form')
      .send({ 'List-Unsubscribe': 'One-Click' })
      .expect(400);
  });
});
