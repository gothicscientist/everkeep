import request from 'supertest';
import { describe, expect, it } from 'vitest';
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
  it('sends immediate saving-stopped alerts once when Drive disconnects or fills up', async () => {
    let clock = Date.parse('2026-12-25T15:00:00Z');
    const mail = createMemoryMail();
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
      expect(body).toContain('New clips are not saved until you link Ring again.');
      expect(body).toContain('Open Everkeep from the Ring app to link it again.');
      expect(body).toContain('Do not remove Everkeep in Ring. That deletes your Everkeep account.');
      expect(body).toContain('Clips already saved stay in your Google Drive.');
      expect(body).not.toContain('To start saving again');
      expect(body).not.toContain('Finish linking');
      expect(body).not.toContain('/ring/link');
    }
    expect(email!.text).toContain('1. Open Everkeep from the Ring app to link it again.');
    expect(email!.text).toContain(
      '2. Do not remove Everkeep in Ring. That deletes your Everkeep account.',
    );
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
    expect(mail.sent[0]!.text).toContain('Check your Wi-Fi. They dropped together.');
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
    expect(mail.sent[0]!.text).toContain('Your first clips turn 180 days old on');
    expect(mail.sent[0]!.text).toContain("1 clip wasn't saved.");
    expect(mail.sent[0]!.text).toContain('Google Drive was full');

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
      .send({ savingStopped: 'yes', cameraOffline: 'yes' })
      .expect(303);
    expect(await ctx.stores.alerts.getPrefs(user.id)).toEqual({
      savingStopped: true,
      cameraOffline: true,
      monthlyDigest: false,
    });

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
