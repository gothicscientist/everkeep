import { describe, expect, it } from 'vitest';
import { GB, monthOf, summarize, type CloudLimits } from '../src/cloud/state.js';
import { loadCloudConfig } from '../src/config.js';

const limits: CloudLimits = { bytesPerCamera: 20 * GB, warnPercent: 80, daysAfterPlan: 30 };
const now = Date.parse('2027-01-31T23:59:00Z');
const at = (usedBytes: number, place: Parameters<typeof summarize>[0]['place'] = { saving: true }) =>
  summarize({ place, usedBytes, cameras: 2, limits, now });

describe('the state of Everkeep cloud', () => {
  it('shares the space of all paid cameras', () => {
    expect(at(0)).toEqual({
      state: 'saving',
      usedBytes: 0,
      limitBytes: 40 * GB,
      percent: 0,
      resetsAt: Date.parse('2027-02-01T00:00:00Z'),
    });
    expect(at(32 * GB - 1).state).toBe('saving');
    expect(at(32 * GB).state).toBe('almost_full');
    expect(at(40 * GB - 1)).toMatchObject({ state: 'almost_full', percent: 99 });
    expect(at(40 * GB)).toMatchObject({ state: 'full', percent: 100 });
  });

  it('says until when clips can be downloaded after the plan ended', () => {
    const planEndedAt = Date.parse('2027-01-10T12:00:00Z');
    expect(at(40 * GB, { saving: true, planEndedAt })).toMatchObject({
      state: 'plan_ended',
      deletesAt: Date.parse('2027-02-09T12:00:00Z'),
    });
  });

  it('is off until the customer chooses it, and can be stopped', () => {
    expect(summarize({ usedBytes: 0, cameras: 1, limits, now }).state).toBe('off');
    expect(at(0, { saving: false }).state).toBe('stopped');
  });

  it('counts months in UTC', () => {
    expect(monthOf(now)).toBe('2027-01');
    expect(monthOf(now + 60_000)).toBe('2027-02');
  });
});

describe('the switch', () => {
  const place = {
    CLOUD_S3_BUCKET: 'everkeep-clips',
    CLOUD_KMS_KEY_ID: 'key-1',
    AWS_REGION: 'us-east-2',
  };

  it('is off unless it says exactly true', () => {
    expect(loadCloudConfig({})).toBeUndefined();
    expect(loadCloudConfig(place)?.enabled).toBe(false);
    expect(loadCloudConfig({ ...place, EVERKEEP_CLOUD_ENABLED: '1' })?.enabled).toBe(false);
    expect(loadCloudConfig({ ...place, EVERKEEP_CLOUD_ENABLED: 'true' })).toMatchObject({
      enabled: true,
      bucket: 'everkeep-clips',
      limits,
    });
  });

  it('refuses a half set up place', () => {
    const on = { ...place, EVERKEEP_CLOUD_ENABLED: 'true' };
    expect(() => loadCloudConfig({ EVERKEEP_CLOUD_ENABLED: 'true' })).toThrow('CLOUD_S3_BUCKET');
    expect(() => loadCloudConfig({ ...on, CLOUD_KMS_KEY_ID: '' })).toThrow('CLOUD_KMS_KEY_ID');
    expect(() => loadCloudConfig({ ...on, CLOUD_S3_BUCKET: 'A_b' })).toThrow('bucket name');
    expect(() => loadCloudConfig({ ...on, BACKUP_S3_BUCKET: 'everkeep-clips' })).toThrow('two');
    expect(() => loadCloudConfig({ ...on, CLOUD_MONTHLY_GB_PER_CAMERA: '0' })).toThrow('1 to 1000');
  });
});
