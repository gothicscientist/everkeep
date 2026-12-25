import { describe, expect, it } from 'vitest';
import { allEncrypted, isPaid, nextStep, type Situation } from '../src/ui/nextStep.js';

const fine: Situation = {
  live: true,
  driveStatus: 'active',
  driveFull: false,
  planActive: true,
  ringSignedOut: false,
  nothingToSave: false,
  noCameras: false,
  allOffline: false,
  kept: 0,
  copying: 0,
};
const last = { label: 'Front Door, Dec 2, 2026, 4:47 PM', url: 'https://drive.google.com/x', recent: true, newest: true };
const stopped = { live: false };

describe('the one next step on Clips', () => {
  it('never says saving works while something stops it, and names the way out', () => {
    const cases: [string, Partial<Situation>, string, string | undefined][] = [
      ['Ring signed out, although the rest is fine', { ringSignedOut: true }, 'Ring is signed out', undefined],
      ['no plan', { ...stopped, planActive: false }, 'No active plan', 'How to start'],
      ['plan over', { ...stopped, planActive: false, planEnded: 'Dec 15, 2026' }, 'Your plan ended Dec 15, 2026', 'How to restart'],
      ['plan not known', { ...stopped, planActive: false, planUnknown: true }, 'Plan not confirmed', 'Check again'],
      ['plan over, or renewed while Ring was silent', { ...stopped, planActive: false, planUnknown: true, planEnded: 'Dec 15, 2026' }, 'Plan not confirmed', 'Check again'],
      ['no plan, and none could save anything', { ...stopped, planActive: false, nothingToSave: true, allEncrypted: true }, 'No camera to save', 'Review cameras'],
      ['no Drive yet', { ...stopped, driveStatus: 'none' }, 'Not saving yet', 'Connect Google Drive'],
      ['Drive signed out', { ...stopped, driveStatus: 'needs_reconnect' }, 'Google Drive signed out', 'Reconnect Drive'],
      ['Drive full', { ...stopped, driveFull: true }, 'Google Drive is full', 'See what fills it'],
      ['every paid camera encrypted', { nothingToSave: true }, 'No camera to save', 'Review cameras'],
      ['no camera from Ring', { nothingToSave: true, noCameras: true }, 'No camera to save', 'Review cameras'],
      ['no camera and no Drive', { ...stopped, driveStatus: 'none', nothingToSave: true, noCameras: true }, 'No camera to save', 'Review cameras'],
      ['every camera offline', { allOffline: true }, 'Cameras are offline', undefined],
      ['every camera offline before Ring stopped answering', { allOffline: true, offlineUnsure: true }, 'Cameras may be offline', undefined],
    ];
    for (const [name, change, status, action] of cases) {
      for (const kept of [0, 1, 40]) {
        const step = nextStep({ ...fine, kept, last: kept ? last : undefined, ...change });
        expect(step.live, name).toBe(false);
        expect(step.status, name).toBe(status);
        expect(step.action?.label, name).toBe(action);
        expect(step.first, name).toBeUndefined();
        // What is already safe stays on the screen.
        expect(step.headline === undefined, name).toBe(kept > 0);
      }
    }
  });

  it('sends each button to the page that has the answer', () => {
    // Your cameras has the price, the steps in the Ring app and what Ring shares.
    for (const planEnded of [undefined, 'Dec 15, 2026']) {
      expect(nextStep({ ...fine, ...stopped, planActive: false, planEnded }).action?.href).toBe('/ring/linked');
    }
    expect(nextStep({ ...fine, nothingToSave: true }).action?.href).toBe('/ring/linked');
    expect(nextStep({ ...fine, nothingToSave: true }).detail).toBe('None of them can be saved right now.');
    expect(nextStep({ ...fine, nothingToSave: true, noCameras: true }).detail).toBe(
      'Everkeep has no camera from Ring right now.',
    );
  });

  it('says nothing about paying while Ring is silent or no camera could be saved', () => {
    for (const change of [{ planUnknown: true }, { allEncrypted: true }]) {
      for (const planEnded of [undefined, 'Dec 15, 2026']) {
        const step = nextStep({ ...fine, ...stopped, planActive: false, nothingToSave: true, planEnded, ...change });
        expect(JSON.stringify(step)).not.toMatch(/\$|start your plan|restart|no active plan/i);
      }
    }
    // An old doubt does not matter once the plan is active.
    expect(nextStep({ ...fine, planUnknown: true }).live).toBe(true);
  });

  it('counts a camera as encrypted only when Ring said so', () => {
    const camera = (encrypted?: boolean, isCamera = true) => ({ isCamera, encrypted });
    expect(allEncrypted([camera(true), camera(true)])).toBe(true);
    expect(allEncrypted([camera(true), camera(undefined, false)])).toBe(true); // perhaps a sensor
    expect(allEncrypted([camera(true), camera(undefined)])).toBe(false);
    expect(allEncrypted([camera(true), camera(false)])).toBe(false);
    expect(allEncrypted([])).toBe(false);
  });

  it('asks for Google Drive first when clips already wait for it', () => {
    const none = { ...fine, ...stopped, driveStatus: 'none' as const, nothingToSave: true, copying: 2 };
    expect(nextStep(none).action?.label).toBe('Connect Google Drive');
  });

  it('counts the clips that wait, in words that fit the number', () => {
    const none = { ...fine, ...stopped, driveStatus: 'none' as const };
    expect(nextStep(none).detail).toBe('Then new clips save themselves.');
    expect(nextStep({ ...none, copying: 1 }).detail).toBe('1 clip is waiting. Connect today to save it.');
    expect(nextStep({ ...none, copying: 1200 }).detail).toBe(
      '1,200 clips are waiting. Connect today to save them.',
    );
  });

  it('goes from ready, to on its way, to saved, to an everyday count', () => {
    expect(nextStep(fine).headline).toBe('Ready for your first clip');
    expect(nextStep({ ...fine, copying: 1 }).headline).toBe('Your first clip is on its way');
    const first = nextStep({ ...fine, kept: 1, last });
    expect(first).toMatchObject({ first: true, headline: 'Your first clip is saved' });
    expect(first.action).toEqual({ label: 'Watch it', href: last.url });
    // A copy that is only on a computer has no page to open.
    expect(nextStep({ ...fine, kept: 1, last: { ...last, url: undefined } }).action).toBeUndefined();

    const everyday = nextStep({ ...fine, kept: 2, last });
    expect(everyday).toEqual({ live: true, status: 'Saving new clips', detail: `Last clip: ${last.label}.` });
  });

  it('says that Ring sent nothing new only when that is so', () => {
    const quiet = { ...fine, kept: 9, last: { ...last, recent: false } };
    expect(nextStep(quiet).detail).toContain('Nothing new from Ring since.');
    expect(nextStep({ ...quiet, last: { ...quiet.last, newest: false } }).detail).not.toContain('Nothing new');
    expect(nextStep({ ...quiet, kept: 1 }).first).toBeUndefined();
  });
});

describe('isPaid', () => {
  const NOW = 1_000;
  const billing = (expiresAt: number) => ({
    accountId: 'a',
    updatedAt: 0,
    coverage: [{ deviceIds: ['d1'], locationIds: ['home'], expiresAt }],
  });
  it('covers a camera by itself or by its location, until the plan ends', () => {
    expect(isPaid({ deviceId: 'd1' }, billing(2_000), NOW)).toBe(true);
    expect(isPaid({ deviceId: 'd2', locationId: 'home' }, billing(2_000), NOW)).toBe(true);
    expect(isPaid({ deviceId: 'd2' }, billing(2_000), NOW)).toBe(false);
    expect(isPaid({ deviceId: 'd1' }, billing(1_000), NOW)).toBe(false);
    expect(isPaid({ deviceId: 'd1' }, undefined, NOW)).toBe(false);
  });
});
