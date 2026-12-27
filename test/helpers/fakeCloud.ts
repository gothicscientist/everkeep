/** Everkeep cloud as the pages see it, without any storage behind it. */
import type { CloudPlace, CloudStatus } from '../../src/ui/cloud.js';

export function createFakeCloud() {
  const places = new Map<string, CloudStatus>();
  const calls: string[] = [];
  const of = (accountId: string): CloudStatus =>
    places.get(accountId) ?? {
      chosen: false,
      hasClips: false,
      monthBytes: 0,
      monthLimitBytes: 40e9,
      month: 'ok',
      monthEnds: Date.UTC(2027, 0, 1, 12),
    };
  const cloud: CloudPlace = {
    limits: { gbPerCamera: 20, downloadDays: 30 },
    downloadPath: '/cloud/download',
    status: async (accountId) => of(accountId),
    async save(clip) {
      calls.push(`save ${clip.id}`);
      return true;
    },
    async start(accountId) {
      calls.push(`start ${accountId}`);
      places.set(accountId, { ...of(accountId), chosen: true });
    },
    async stop(accountId) {
      calls.push(`stop ${accountId}`);
      places.set(accountId, { ...of(accountId), chosen: false });
    },
  };
  return {
    cloud,
    /** Every start, stop and save, in order. */
    calls,
    set: (accountId: string, status: Partial<CloudStatus>) =>
      void places.set(accountId, { ...of(accountId), ...status }),
  };
}
