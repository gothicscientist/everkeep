import { beforeEach, describe, expect, it, vi } from 'vitest';

const owners = vi.hoisted(() => new Map<string, { uid: number; gid: number }>());
vi.mock('node:fs/promises', () => ({
  stat: async (path: string) => {
    const owner = owners.get(path);
    if (!owner) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    return owner;
  },
}));

import { actAsOwner, type Identity } from '../src/companion/owner.js';

/** A process that notes what it is asked to become. */
function processOf(uid: number, refuse = false) {
  const calls: unknown[][] = [];
  const change = (name: string) => (id: unknown) => {
    if (refuse) throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
    calls.push([name, id]);
  };
  const self = {
    getuid: () => uid,
    setgroups: change('setgroups'),
    setgid: change('setgid'),
    setuid: change('setuid'),
  } as Identity;
  return { self, calls };
}

const folders = ['/clips', '/config'];
const became = (uid: number, gid: number) => [
  ['setgroups', [gid]],
  ['setgid', gid],
  ['setuid', uid],
];

describe('the user a NAS container runs as', () => {
  beforeEach(() => owners.clear());

  it('is the owner of the clips folder, with the user changed last', async () => {
    owners.set('/clips', { uid: 1026, gid: 100 });
    owners.set('/config', { uid: 1027, gid: 101 });
    const { self, calls } = processOf(0);
    await actAsOwner(folders, self);
    expect(calls).toEqual(became(1026, 100));
  });

  it('is the owner of the config folder when the clips folder is root\'s or not there', async () => {
    owners.set('/config', { uid: 1026, gid: 100 });
    for (const clips of [undefined, { uid: 0, gid: 0 }]) {
      if (clips) owners.set('/clips', clips);
      const { self, calls } = processOf(0);
      await actAsOwner(folders, self);
      expect(calls).toEqual(became(1026, 100));
    }
  });

  it('stays root when everything is root\'s', async () => {
    for (const folder of folders) owners.set(folder, { uid: 0, gid: 0 });
    const { self, calls } = processOf(0);
    await actAsOwner(folders, self);
    expect(calls).toEqual([]);
  });

  it('stays the user that the customer chose', async () => {
    owners.set('/clips', { uid: 1026, gid: 100 });
    const { self, calls } = processOf(1000);
    await actAsOwner(folders, self);
    expect(calls).toEqual([]);
  });

  it('does not go on as root when it may not change user', async () => {
    owners.set('/clips', { uid: 1026, gid: 100 });
    await expect(actAsOwner(folders, processOf(0, true).self)).rejects.toThrow('cap_add');
  });

  it('does nothing on Windows', async () => {
    owners.set('/clips', { uid: 1026, gid: 100 });
    await expect(actAsOwner(folders, {} as Identity)).resolves.toBeUndefined();
  });
});
