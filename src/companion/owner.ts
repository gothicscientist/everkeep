/**
 * On a NAS, folders belong to the person who made them, under a number that differs per
 * NAS. The container starts as root only to read that number, and then becomes that user:
 * it may write in the folder, holds no rights elsewhere, and the clips belong to the customer.
 */
import { stat } from 'node:fs/promises';

/** The parts of `process` this needs. Windows has none of them. */
export type Identity = Pick<
  NodeJS.Process,
  'getuid' | 'setuid' | 'setgid' | 'setgroups'
>;

/**
 * Becomes the owner of the first folder that does not belong to root. A shared folder
 * itself often belongs to root while everything inside is the customer's. Stays root when
 * all do, which is right on a NAS whose administrator is root.
 */
export async function actAsOwner(folders: string[], self: Identity = process): Promise<void> {
  const { getuid, setuid, setgid, setgroups } = self;
  if (!getuid || !setuid || !setgid || !setgroups) return;
  if (getuid.call(self) !== 0) return; // the customer chose a user
  for (const folder of folders) {
    const owner = await stat(folder).catch(() => undefined); // said later: it is not connected
    if (!owner?.uid) continue;
    try {
      // The user last: after that, nothing else may be changed.
      setgroups.call(self, [owner.gid]);
      setgid.call(self, owner.gid);
      setuid.call(self, owner.uid);
    } catch {
      throw new Error('The container needs "cap_add: [SETUID, SETGID]", as in Everkeep\'s docker-compose.yml.');
    }
    return;
  }
}
