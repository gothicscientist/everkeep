/**
 * What is true for each Ring account on its own: its plan, its cameras and where its clips go.
 * One customer can have several, and what holds for one says nothing about another.
 */
import type { Coverage } from '../backup/coverage.js';
import { type PcStatus, placeStatus } from '../companion/status.js';
import type { DriveDestination } from '../drive/destination.js';
import type { CameraRecord, RingConnection, Stores } from '../store/types.js';
import { dateAndTime } from '../time.js';
import { type CloudPlace, type CloudStatus, inCloud } from '../ui/cloud.js';
import { allEncrypted, isPaid } from '../ui/nextStep.js';
import type { SavedPlaces } from '../ui/plan.js';

const DAY_MS = 24 * 60 * 60_000;

export interface Place {
  driveStatus: 'none' | 'active' | 'needs_reconnect';
  /** Clips are waiting because Google Drive has no room for them. */
  driveFull: boolean;
  pcPaired: number;
  /** How saving to those goes. Undefined without any. */
  pc?: PcStatus;
  /** Undefined while Everkeep cloud is switched off. */
  cloud?: CloudStatus;
  /** Google Drive or a computer saves new clips now. */
  elsewhere: boolean;
  /** The month's space there is used and nothing else saves: doorbell presses still do. */
  monthUsed: boolean;
  /** New clips have somewhere to go. */
  ready: boolean;
  /** And they get there: it is not only a computer that stopped saving. */
  saving: boolean;
  /** The next ones wait: the only place is a computer that is off, as at night. */
  resting: boolean;
}

export async function readPlace(
  deps: { stores: Stores; drive?: DriveDestination; pc: boolean; cloud?: CloudPlace },
  accountId: string,
  now: number,
): Promise<Place> {
  const driveStatus = (await deps.drive?.status(accountId)) ?? 'none';
  // They wait for up to a day, so an older one is not about now.
  const driveFull =
    driveStatus === 'active' && (await deps.stores.clips.waitingForSpace(accountId, now - 3 * DAY_MS));
  const computers = deps.pc ? await deps.stores.companions.listByAccount(accountId) : [];
  const pc = placeStatus(computers, now);
  const cloud = await deps.cloud?.status(accountId);
  // Neither of these is ever off for the night.
  const inDrive = driveStatus === 'active' && !driveFull;
  const elsewhere = inDrive || pc?.bad === false;
  const online = inDrive || inCloud(cloud);
  return {
    driveStatus,
    driveFull,
    pcPaired: computers.length,
    pc,
    cloud,
    elsewhere,
    monthUsed: inCloud(cloud) && cloud?.month === 'used' && !elsewhere,
    ready: online || computers.length > 0,
    saving: online || pc?.bad === false,
    resting: !online && pc?.problem === 'off' && !pc.bad,
  };
}

/** Where the clips saved so far are, whatever is connected now. */
export async function savedPlaces(
  { stores, cloud }: { stores: Stores; cloud?: CloudPlace },
  accountIds: string[],
): Promise<SavedPlaces> {
  const places: SavedPlaces = { drive: false, pc: false };
  for (const accountId of accountIds) {
    const held = await cloud?.status(accountId);
    const cloudHas = cloud !== undefined && held !== undefined && (held.chosen || held.hasClips);
    if (cloudHas) {
      const until = [places.cloud?.until, held.downloadUntil].filter((time) => time !== undefined);
      places.cloud = {
        days: cloud.limits.downloadDays,
        // Of two last days, the first one is the one to know.
        until: until.length > 0 ? Math.min(...until) : undefined,
      };
    }
    const inDrive = (await stores.clips.firstInDrive(accountId)) !== undefined;
    places.drive ||= inDrive;
    places.pc ||=
      (await stores.companions.listByAccount(accountId)).length > 0 ||
      // Its computer was disconnected, and the files are still there.
      (!inDrive && !cloudHas && (await stores.clips.firstSaved(accountId)) !== undefined);
  }
  return places;
}

export type PlanState =
  | 'signed_out'
  | 'active'
  /** Ring did not answer, so there may well be a paid plan. */
  | 'unknown'
  /** No plan, and none could save anything: every camera is encrypted. */
  | 'blocked'
  | 'ended'
  /** Never had one. */
  | 'new';

export interface AccountState {
  accountId: string;
  plan: PlanState;
  /** The last day that is paid for, also when it is over. */
  until?: number;
  /** Without the ones that were removed in Ring. */
  cameras: (CameraRecord & { online?: boolean })[];
  /** Paid for, and not encrypted. */
  savable: (CameraRecord & { online?: boolean })[];
  /** Video encryption is on for every camera. */
  encrypted: boolean;
  place: Place;
  /** Tells this Ring account from another one. Not escaped. */
  label: string;
}

/** What is stored now. Ask Ring first where the answer has to be fresh. */
export async function readAccounts(
  deps: {
    stores: Stores;
    drive?: DriveDestination;
    pc: boolean;
    cloud?: CloudPlace;
    coverage: Pick<Coverage, 'isPlanCurrent'>;
  },
  connections: RingConnection[],
  timeZone: string,
  now: number,
): Promise<AccountState[]> {
  const all = await deps.stores.cameras.list(connections.map(({ accountId }) => accountId));
  const present = (id: string) => all.filter((c) => c.accountId === id && !c.removedAt);
  const labels = accountLabels(
    connections.map(({ accountId, linkedAt }) => ({
      accountId,
      linkedAt,
      names: present(accountId).map(({ name }) => name),
    })),
    timeZone,
  );
  return Promise.all(
    connections.map(async ({ accountId, status }) => {
      const billing = await deps.stores.billing.get(accountId);
      const ends = (billing?.coverage ?? []).map(({ expiresAt }) => expiresAt);
      const until = ends.length > 0 ? Math.max(...ends) : undefined;
      const cameras = present(accountId);
      const encrypted = allEncrypted(cameras);
      return {
        accountId,
        plan: planState({
          signedOut: status === 'needs_relink',
          until,
          answered: deps.coverage.isPlanCurrent(accountId),
          encrypted,
          now,
        }),
        until,
        cameras,
        savable: cameras.filter((c) => c.encrypted !== true && isPaid(c, billing, now)),
        encrypted,
        place: await readPlace(deps, accountId, now),
        label: labels.get(accountId)!,
      };
    }),
  );
}

/** The one place that decides this, so no two pages can disagree. */
export function planState(facts: {
  signedOut: boolean;
  until?: number;
  /** Ring answered the latest question about this plan. */
  answered: boolean;
  encrypted: boolean;
  now: number;
}): PlanState {
  if (facts.signedOut) return 'signed_out';
  if (facts.until !== undefined && facts.until > facts.now) return 'active';
  if (!facts.answered) return 'unknown';
  if (facts.encrypted) return 'blocked';
  return facts.until === undefined ? 'new' : 'ended';
}

/**
 * The customer knows a Ring account by its cameras. Two homes can both have a "Front Door":
 * then the number and the day it was linked tell them apart.
 */
export function accountLabels(
  accounts: { accountId: string; linkedAt: number; names: string[] }[],
  timeZone: string,
): Map<string, string> {
  const sorted = [...accounts].sort(
    (a, b) => a.linkedAt - b.linkedAt || (a.accountId < b.accountId ? -1 : 1),
  );
  const key = (names: string[]) =>
    JSON.stringify(names.map((name) => name.trim().toLowerCase()).sort());
  return new Map(
    sorted.map(({ accountId, linkedAt, names }, index) => {
      const cameras =
        names.length > 0
          ? `with ${new Intl.ListFormat('en-US').format(names)}`
          : 'with no cameras listed';
      const same = sorted.filter((other) => key(other.names) === key(names));
      if (same.length === 1) return [accountId, `Ring account ${cameras}`];
      const { date, time } = dateAndTime(linkedAt, timeZone);
      const sameDay = same.some(
        (other) =>
          other.accountId !== accountId && dateAndTime(other.linkedAt, timeZone).date === date,
      );
      return [
        accountId,
        `Ring account ${cameras} (number ${index + 1}, linked ${date}${sameDay ? `, ${time}` : ''})`,
      ];
    }),
  );
}
