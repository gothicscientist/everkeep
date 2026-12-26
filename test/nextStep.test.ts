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
      ['Ring signed out, although the rest is fine', { ringSignedOut: true }, 'Ring signed out', undefined],
      ['no plan', { ...stopped, planActive: false }, 'No plan', 'How to start'],
      ['plan over', { ...stopped, planActive: false, planEnded: 'Dec 15, 2026' }, 'Ended Dec 15, 2026', 'How to restart'],
      ['plan not known', { ...stopped, planActive: false, planUnknown: true }, 'Unconfirmed', 'Check again'],
      ['plan over, or renewed while Ring was silent', { ...stopped, planActive: false, planUnknown: true, planEnded: 'Dec 15, 2026' }, 'Unconfirmed', 'Check again'],
      ['no plan, and none could save anything', { ...stopped, planActive: false, nothingToSave: true, allEncrypted: true }, 'No camera', 'Review cameras'],
      ['no Drive yet', { ...stopped, driveStatus: 'none' }, 'Setup', 'Connect Drive'],
      ['Drive signed out', { ...stopped, driveStatus: 'needs_reconnect' }, 'Drive signed out', 'Reconnect Drive'],
      ['Drive full', { ...stopped, driveFull: true }, 'Drive full', 'Manage storage'],
      ['every paid camera encrypted', { nothingToSave: true }, 'No camera', 'Review cameras'],
      ['no camera from Ring', { nothingToSave: true, noCameras: true }, 'No camera', 'Review cameras'],
      ['no camera and no Drive', { ...stopped, driveStatus: 'none', nothingToSave: true, noCameras: true }, 'No camera', 'Review cameras'],
      ['every camera offline', { allOffline: true }, 'Offline', undefined],
      ['every camera offline before Ring stopped answering', { allOffline: true, camerasUnsure: true }, 'Offline', undefined],
      ['Ring has not listed the cameras', { nothingToSave: true, noCameras: true, camerasUnsure: true }, 'Waiting for Ring', undefined],
      ['Ring has not listed the cameras, and no Drive', { ...stopped, driveStatus: 'none', nothingToSave: true, noCameras: true, camerasUnsure: true }, 'Waiting for Ring', undefined],
      ['Ring has not listed the cameras, and Drive signed out', { ...stopped, driveStatus: 'needs_reconnect', nothingToSave: true, noCameras: true, camerasUnsure: true }, 'Drive signed out', 'Reconnect Drive'],
      ['known cameras, none to save, and Ring silent', { nothingToSave: true, camerasUnsure: true }, 'No camera', 'Review cameras'],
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
    expect(nextStep({ ...fine, nothingToSave: true }).detail).toBe('No cameras ready to save.');
    expect(nextStep({ ...fine, nothingToSave: true, noCameras: true }).detail).toBe(
      'No cameras shared from Ring.',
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
    expect(nextStep(none).action?.label).toBe('Connect Drive');
  });

  it('counts the clips that wait, in words that fit the number', () => {
    const none = { ...fine, ...stopped, driveStatus: 'none' as const };
    expect(nextStep(none).detail).toBe('One step left to start saving.');
    expect(nextStep({ ...none, copying: 1 }).detail).toBe('1 clip waiting.');
    expect(nextStep({ ...none, copying: 1200 }).detail).toBe('1,200 clips waiting.');
  });

  it('goes from ready, to on its way, to saved, to an everyday count', () => {
    expect(nextStep(fine).headline).toBe('Ready for your first clip');
    expect(nextStep({ ...fine, copying: 1 }).headline).toBe('First clip on its way');
    const first = nextStep({ ...fine, kept: 1, last });
    expect(first).toMatchObject({ first: true, headline: 'First clip saved' });
    expect(first.action).toEqual({ label: 'Watch clip', href: last.url });
    expect(nextStep({ ...fine, kept: 1, last: { ...last, url: undefined } }).action).toBeUndefined();

    const everyday = nextStep({ ...fine, kept: 2, last });
    expect(everyday).toEqual({ live: true, status: 'Saving' });
  });

  it('says what a home without recordings needs, only until something is saved', () => {
    const none = nextStep({ ...fine, noRecording: true });
    expect(none).toEqual({
      live: false,
      status: 'Waiting for Ring',
      headline: 'No recording from Ring',
      detail: 'Cameras need a Ring Protect plan to record.',
    });
    expect(nextStep({ ...fine, noRecording: true, kept: 1 })).toEqual({ live: true, status: 'Saving' });
    // What stops saving on our side comes first.
    expect(nextStep({ ...fine, ...stopped, driveStatus: 'none', noRecording: true }).status).toBe('Setup');
  });

  it('keeps the everyday hero uncluttered without repeating last-clip prose', () => {
    const quiet = { ...fine, kept: 9, last: { ...last, recent: false } };
    expect(nextStep(quiet)).toEqual({ live: true, status: 'Saving' });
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
