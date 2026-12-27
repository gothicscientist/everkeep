/** "What to save" per camera, and clips the owner chose to skip. The rule itself is T022. */
import { Window } from 'happy-dom';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClipRecord } from '../src/store/types.js';
import { withSaveChoices } from './helpers/fakeSaveChoices.js';
import { link, setup } from './helpers/setup.js';

const ava = { accountId: 'ava1.ring.account.ava', email: 'ava@example.com' };
const NOW = Date.parse('2026-12-10T20:00:00Z');
const DAY = 24 * 60 * 60_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

async function home({ wired = true } = {}) {
  const context = setup();
  context.fake.setDevices(ava.accountId, [
    { id: 'door', name: 'Front <Door>' },
    { id: 'yard', name: 'Yard' },
    { id: 'shed', name: 'Shed', encrypted: true },
  ]);
  context.fake.setSubscriptions(ava.accountId, [{ devices: ['door', 'shed'], expiresAt: NOW + 20 * DAY }]);
  const linked = await link(context, ava);
  const cookie = linked.headers['set-cookie']![0]!.split(';')[0]!;
  await context.maintain();
  const stand = wired ? withSaveChoices(context.app, context.stores) : undefined;
  const app = stand?.app ?? context.app;
  const page = async (path: string) => {
    const { text } = await request(app).get(path).set('Cookie', cookie).expect(200);
    const { document } = new Window();
    document.write(text);
    return document;
  };
  const clip = async (id: string, more: Partial<ClipRecord> = {}) => {
    vi.setSystemTime(Date.now() + 60_000);
    await context.stores.clips.add({
      id, accountId: ava.accountId, deviceId: 'door', deviceName: 'Front <Door>', kind: 'motion', subType: 'vehicle',
      eventTime: Date.now(), createdAt: Date.now(), status: 'waiting', attempts: 0, ...more,
    });
    return (await context.stores.clips.get(id))!;
  };
  const post = (path: string, body: Record<string, string | string[]>) =>
    request(app).post(path).set('Cookie', cookie).type('form').send(body).expect(303);
  return { ...context, stand: stand!, page, clip, post };
}
type Page = Awaited<ReturnType<Awaited<ReturnType<typeof home>>['page']>>;

const said = (el: { textContent: string } | null | undefined) => el?.textContent.replace(/\s+/g, ' ').trim() ?? '';
const checked = (document: Page) =>
  [...document.querySelectorAll('#save-door input[checked]')].map((input) => input.getAttribute('value'));

describe('the choice in Settings', () => {
  it('is not there until the rule supplies it', async () => {
    const { page } = await home({ wired: false });
    const document = await page('/settings');
    expect(said(document.body)).toContain('Front <Door>');
    expect(document.querySelector('.cam-choice')).toBeNull();
    expect(said(document.body)).not.toContain('What to save');
  });

  it('starts closed on Everything, only for cameras that we save', async () => {
    const { page } = await home();
    const document = await page('/settings');
    expect([...document.querySelectorAll('.cam-choice')].map(({ id }) => id)).toEqual(['save-door']);
    expect(document.querySelector('.cam-choice details')!.hasAttribute('open')).toBe(false);
    expect(checked(document)).toEqual(['everything', 'human', 'vehicle', 'package_delivery', 'other_motion']);
    expect(said(document.querySelector('#save-door summary .grow'))).not.toMatch(/People|Vehicles/);
  });

  it('shows a choice on the closed row, and every type together as Everything', async () => {
    const { page, post, stand } = await home();
    const choose = (kinds: string[]) =>
      post('/api/settings/what-to-save', { accountId: ava.accountId, deviceId: 'door', mode: 'choose', kinds });
    const { headers } = await choose(['human', 'package_delivery']);
    expect(headers.location).toBe('/settings#save-door');
    let document = await page('/settings');
    expect(checked(document)).toEqual(['choose', 'human', 'package_delivery']);
    expect(said(document.querySelector('#save-door summary .sub'))).toBe('People, Packages');
    expect(said(document.querySelector('.save-note'))).toBe(
      'Doorbell presses and unlabeled clips always save. Labels need Smart Alerts in the Ring app.',
    );

    await choose(['human', 'vehicle', 'package_delivery', 'other_motion']);
    document = await page('/settings');
    expect(checked(document)[0]).toBe('everything');
    expect(document.querySelector('#save-door summary .sub')).toBeNull();
    expect(stand.calls).toHaveLength(2);
  });

  it('says that every clip still saves while Ring sends no labels', async () => {
    const { page, stand } = await home();
    stand.set('door', { kinds: ['human'], labelsMissing: true });
    const document = await page('/settings');
    expect(said(document.querySelector('#save-door summary .sub'))).toBe('People · No labels yet');
    expect(said(document.querySelector('.save-note'))).toContain('No labels yet, so every clip still saves.');
  });
});

describe('a skipped clip', () => {
  it('stays in Clips, calmly, with a way to save it', async () => {
    const { page, clip, stand, post, stores } = await home();
    await stand.skip(await clip('car'));
    const row = (await page('/clips')).querySelector('[data-clip="car"]')!;
    expect(said(row)).toContain('Skipped by you');
    expect(said(row)).not.toContain('Not saved');
    expect(row.querySelector('.bad, .tick.gap')).toBeNull();
    expect(said(row.querySelector('.save-anyway button'))).toMatch(/^Save it anyway · Front <Door>, /);
    expect(row.querySelector('a button')).toBeNull();

    await post('/api/clips/save-anyway', { clipId: 'car' });
    expect((await stores.clips.get('car'))!.status).toBe('waiting');
    expect(said((await page('/clips')).querySelector('[data-clip="car"]'))).not.toMatch(/Skipped|Save it anyway/);
  });

  it('offers nothing once Ring no longer has it', async () => {
    const { page, clip, stand } = await home();
    await stand.skip(await clip('gone', { unlisted: true }));
    const row = (await page('/clips')).querySelector('[data-clip="gone"]')!;
    expect(said(row)).toContain('Skipped by you');
    expect(row.querySelector('.save-anyway')).toBeNull();
  });

  it('leaves every other clip that was not saved as it is', async () => {
    const { page, clip } = await home();
    await clip('lost', { status: 'not_saved', reason: 'no_recording' });
    const row = (await page('/clips')).querySelector('[data-clip="lost"]')!;
    expect(said(row)).toContain('Not saved');
    expect(row.querySelector('.save-anyway')).toBeNull();
  });
});
