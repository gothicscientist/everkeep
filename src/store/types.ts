/**
 * Storage contracts. sqlite.ts implements them.
 */
import type { SaverState } from '../companion/protocol.js';

export interface User {
  id: string;
  email: string;
  createdAt: number;
  /** IANA name, for file and folder names, such as "America/Chicago". */
  timeZone?: string;
  /** The first-visit tour has opened by itself. It does that once. */
  tourSeen: boolean;
  /** Ask Ring for clips with sound. */
  saveSound: boolean;
  /** Older clips are removed. Undefined is Forever: nothing ever is. */
  keepMonths?: KeepMonths;
}

/** A token Ring has sent us that no customer has claimed yet. */
export interface PendingLink {
  accountId: string;
  sealedTokens: string;
  hardwareId: string;
  createdAt: number;
  /** When Ring issued the token, on Ring's clock. */
  grantedAt: number;
  /** Set while one request is claiming it. */
  lockedUntil?: number;
  /** Ring accepted the nonce; only the final PATCH is left. */
  verified?: boolean;
  /** The email Ring gave with the token, encrypted. Missing if Ring left it out. */
  sealedEmail?: string;
  /** Only when Ring shares no email: the one the customer typed. */
  emailProof?: EmailProof;
}

/** An email the customer typed while linking, and the code that proves it is theirs. */
export interface EmailProof {
  sealedEmail: string;
  codeHash: string;
  expiresAt: number;
  /** Codes tried so far. */
  attempts: number;
  /** Codes sent for this link, to any address. */
  sends: number;
  sentAt: number;
  /** They entered the right code. */
  proven?: boolean;
}

export interface RingConnection {
  accountId: string;
  userId: string;
  sealedTokens: string;
  hardwareId: string;
  status: 'active' | 'needs_relink';
  linkedAt: number;
  /**
   * When the customer confirmed this link, on Ring's clock. Ring's events carry
   * times from the same clock, so they compare exactly.
   */
  confirmedAt: number;
  refreshedAt: number;
  /** Since when Ring refuses a refresh without saying clearly whether the link or we are the cause. */
  refusedSince?: number;
  /** Bumped on every token write, so a stale refresh cannot overwrite a newer one. */
  version: number;
}

export interface UserStore {
  generation(id: string): string | undefined;
  findById(id: string): Promise<User | undefined>;
  findByEmail(email: string): Promise<User | undefined>;
  setTimeZone(id: string, timeZone: string): Promise<void>;
  setTourSeen(id: string): Promise<void>;
  setSaveSound(id: string, on: boolean): Promise<void>;
  /** How long clips are kept. Undefined is Forever, and stops every removal at once. */
  setKeepMonths(id: string, months: KeepMonths | undefined): Promise<void>;
}

/** A one-time email sign-in challenge (hashed 6-digit code + hashed magic link). */
export interface AuthChallenge {
  id: string;
  userId: string;
  email: string;
  codeHash: string;
  magicHash: string;
  createdAt: number;
  expiresAt: number;
  attempts: number;
  usedAt?: number;
}

export interface AuthChallengeStore {
  /**
   * Stores a new challenge for an existing linked customer, invalidating any
   * prior unused challenges for that customer. Returns false if the user is gone
   * or has no linked Ring account.
   */
  create(challenge: AuthChallenge, now: number): Promise<boolean>;
  /** How many challenges were created for this email since `since`, and the newest time. */
  recentStats(email: string, since: number): Promise<{ count: number; latestAt?: number }>;
  /** Newest unused, unexpired challenge for this email. */
  latestActiveByEmail(email: string, now: number): Promise<AuthChallenge | undefined>;
  /** Unused, unexpired challenge matching this magic token hash. */
  findActiveByMagicHash(magicHash: string, now: number): Promise<AuthChallenge | undefined>;
  /** Atomically marks the challenge used. False if already used, expired, or locked. */
  consume(id: string, now: number, maxAttempts: number): Promise<boolean>;
  /** Atomically increments failed guesses and locks the challenge once `maxAttempts` is reached. */
  recordFailure(id: string, now: number, maxAttempts: number): Promise<number>;
}

export interface AlertPreferences {
  savingStopped: boolean;
  cameraOffline: boolean;
  /** How often an email about offline cameras may come, at most. */
  offlineEvery: 'day' | 'week';
  monthlyDigest: boolean;
}

export type AlertKind =
  | 'saving_stopped'
  | 'offline_alert'
  | 'offline_gap'
  | 'back_online'
  | 'monthly_digest'
  /** Not an email: a month that gets no summary, because the plan had ended before it. */
  | 'month_without_plan'
  | 'first_clip_saved'
  /** Not an email: when an account with a plan first had this camera. */
  | 'camera_seen'
  | 'camera_not_saved';

export interface AlertDelivery {
  accountId: string;
  kind: AlertKind;
  dedupeKey: string;
  sentAt: number;
  data?: Record<string, unknown>;
}

export interface AlertStore {
  getPrefs(userId: string): Promise<AlertPreferences>;
  /** Updates preferences for an existing user. False if the user is gone. */
  setPrefs(userId: string, patch: Partial<AlertPreferences>, at: number): Promise<boolean>;
  hasDelivered(accountId: string, kind: AlertKind, dedupeKey: string): Promise<boolean>;
  latestDelivery(accountId: string, kind: AlertKind): Promise<AlertDelivery | undefined>;
  listDeliveries(accountId: string, kind: AlertKind): Promise<AlertDelivery[]>;
  /** Atomically records a delivery once per (accountId, kind, dedupeKey) while still linked. */
  recordDelivery(delivery: AlertDelivery): Promise<boolean>;
}

export interface PendingLinkStore {
  put(link: PendingLink): Promise<void>;
  list(): Promise<PendingLink[]>;
  /** Atomically locks the link. False if it is gone or already locked. */
  lock(accountId: string, now: number, ttlMs: number): Promise<boolean>;
  unlock(accountId: string): Promise<void>;
  markVerified(accountId: string): Promise<void>;
  /** False if the link is gone or Ring sent a newer token meanwhile. */
  setEmailProof(accountId: string, sealedTokens: string, proof: EmailProof): Promise<boolean>;
  delete(accountId: string): Promise<void>;
}

export interface ConnectionStore {
  get(accountId: string): Promise<RingConnection | undefined>;
  list(): Promise<RingConnection[]>;
  listByUser(userId: string): Promise<RingConnection[]>;
  /** Conditional write: false if the stored version is no longer `expectedVersion`. */
  replace(connection: RingConnection, expectedVersion: number): Promise<boolean>;
}

export interface PlanCoverage {
  deviceIds: string[];
  locationIds: string[];
  expiresAt: number;
  /** Ring said that it is over. Without this, one past its date may well be renewed. */
  ended?: boolean;
}

/** What we last learned from Ring about a customer's payment. */
export interface BillingRecord {
  accountId: string;
  /** What each active Ring subscription covers. */
  coverage: PlanCoverage[];
  updatedAt: number;
  /** Staging only: Ring said that this test account's plan ended, and none has started since. */
  testPlanEnded?: boolean;
}

export interface BillingStore {
  get(accountId: string): Promise<BillingRecord | undefined>;
  /** False once the Ring account is gone. */
  put(record: BillingRecord): Promise<boolean>;
}

/** A webhook whose work is not done yet. */
export interface InboxJob {
  requestId: string;
  job: string;
  receivedAt: number;
  /** Failed tries so far. */
  attempts: number;
}

/**
 * Webhooks Ring has delivered. One write both remembers the request id, so a
 * redelivery is ignored, and keeps the work still to do.
 */
export interface InboxStore {
  /** False if this id was already taken. Finished ids are forgotten after a few days. */
  add(requestId: string, job: string, now: number): Promise<boolean>;
  /** Unfinished jobs that are due, oldest first. */
  due(now: number, limit: number): Promise<InboxJob[]>;
  /** Ignored if the job was erased while it ran. */
  retry(requestId: string, at: number): Promise<void>;
  /** Erases the job and keeps only the id. */
  finish(requestId: string): Promise<void>;
}

/** A customer's Google Drive, as a place to save one Ring account's clips. */
export interface DriveConnection {
  accountId: string;
  sealedTokens: string;
  status: 'active' | 'needs_reconnect';
  connectedAt: number;
}

export interface DriveStore {
  get(accountId: string): Promise<DriveConnection | undefined>;
  /** False once the Ring account is gone. */
  put(connection: DriveConnection): Promise<boolean>;
  /** False if the stored tokens are no longer the ones in `previous`. */
  replace(connection: DriveConnection, previous: DriveConnection): Promise<boolean>;
  /** Forgets the connection and returns what was stored, so its access can be withdrawn. */
  remove(accountId: string): Promise<DriveConnection | undefined>;
}

/** One customer's folder in the bucket of Everkeep cloud, where we hold the video ourselves. */
export interface CloudPlace {
  accountId: string;
  /** "clips/<random>/". Says nothing about the customer, and is never used again. */
  folder: string;
  /** When it was last switched on. */
  connectedAt: number;
  /** False once the customer stopped saving here. The saved clips stay. */
  saving: boolean;
  /** When we first saw that the plan had ended. The days to download count from here. */
  planEndedAt?: number;
  /** When the owner got the email about that. Nothing is deleted before it. */
  endNoticeAt?: number;
  /** The month (YYYY-MM) in which the owner was last told that the space is almost used. */
  warnedMonth?: string;
}

export type CloudDeletionReason =
  | 'account_deleted'
  | 'ring_removed'
  | 'place_deleted'
  | 'clip_deleted'
  | 'incident_deleted'
  | 'plan_ended'
  | 'kept_long_enough'
  | 'restore';

/** Something in the bucket that must go. Names no customer. */
export interface CloudDeletion {
  id: number;
  /** A folder, or one file. */
  target: string;
  attempts: number;
  /** When it was first found empty. It is looked at once more, for an upload still on its way. */
  emptiedAt?: number;
}

/** What a customer can see of a deletion, also after their account is gone. */
export interface CloudReceipt {
  reason: CloudDeletionReason;
  requestedAt: number;
  /** Unset while something is left to delete. */
  doneAt?: number;
  /** Files deleted so far, old versions included. */
  objects: number;
}

export interface CloudStore {
  get(accountId: string): Promise<CloudPlace | undefined>;
  list(): Promise<CloudPlace[]>;
  /** Starts saving here, in a new folder or in the one there is. False once the account is gone. */
  connect(accountId: string, now: number): Promise<boolean>;
  /** Stops saving here. The clips stay. */
  stop(accountId: string): Promise<void>;
  /** Null takes a fact away. */
  note(
    accountId: string,
    facts: { planEndedAt?: number | null; endNoticeAt?: number | null; warnedMonth?: string },
  ): Promise<void>;
  /**
   * Forgets the folder with every clip in it and asks for its deletion, in one step. The
   * receipt is undefined when there was no folder.
   */
  remove(
    accountId: string,
    reason: CloudDeletionReason,
    removed: RemovedClip,
  ): Promise<string | undefined>;
  /** The same for one clip. */
  removeClip(clipId: string, removed: RemovedClip): Promise<string | undefined>;
  /**
   * The same for the oldest clips from before `before`, never one in an incident, and only
   * while the customer's choice is still `months`. Returns how many.
   */
  removeOld(
    accountId: string,
    which: { before: number; months: KeepMonths; deviceIds: string[]; limit: number; now: number },
  ): Promise<number>;
  /**
   * Written down before the file is sent, so one that no clip ever names is found and deleted.
   * It counts once, however often it is sent, and no longer once it is deleted. False when it
   * cannot be saved under this name: the folder is gone, or the file is being deleted.
   */
  beginUpload(upload: {
    accountId: string;
    file: string;
    month: string;
    bytes: number;
    now: number;
  }): Promise<boolean>;
  /** Whether the file is this account's, and nobody asked to delete it. */
  isStored(accountId: string, file: string): Promise<boolean>;
  usedBytes(accountId: string, month: string): Promise<number>;
  holdsFiles(accountId: string): Promise<boolean>;
  downloads(accountIds: string[], after: ArchiveCursor | undefined, limit: number):
    Promise<(ArchiveCursor & { clip?: ClipRecord; manual?: ManualClipRecord })[]>;

  /** A file that no record names, such as one whose clip was erased while it was on its way. */
  discard(file: string, now: number): Promise<void>;
  dueDeletions(now: number, limit: number): Promise<CloudDeletion[]>;
  /** Found and deleted this much. Looked at again at `dueAt`. */
  deletionEmptied(
    id: number,
    found: { objects: number; uploads: number },
    now: number,
    dueAt: number,
  ): Promise<void>;
  /** Nothing is left there. */
  deletionDone(id: number, now: number): Promise<void>;
  deletionFailed(id: number, dueAt: number): Promise<void>;
  receipt(receipt: string): Promise<CloudReceipt | undefined>;
  /** Of these folders, the ones that belong to nobody and are not being deleted. */
  unknownFolders(folders: string[]): Promise<string[]>;
}

export type NotSavedReason =
  | 'not_subscribed'
  | 'encrypted'
  | 'no_destination'
  | 'waiting_for_pc'
  | 'no_recording'
  | 'storage_full'
  | 'month_used'
  | 'relink_needed'
  | 'not_authorized'
  | 'unreadable'
  | 'failed';

/**
 * One Ring recording: what happened, and whether it was saved. This is both the
 * searchable archive and the gap log. It never holds video.
 */
export interface ClipRecord {
  id: string;
  accountId: string;
  deviceId: string;
  deviceName?: string;
  /** Camera module, on multi-camera devices. */
  componentId?: string;
  kind: 'motion' | 'ding';
  subType?: string;
  /** When Ring says it happened, epoch milliseconds. */
  eventTime: number;
  createdAt: number;
  /** "removed": it was saved, and every copy went because of how long the customer keeps clips. */
  status: 'waiting' | 'saved' | 'not_saved' | 'removed';
  removed?: RemovedClip;
  /** When the files in Google Drive were last found moved or changed, so they stayed. */
  driveKeptAt?: number;
  /** Why it is not saved, or not saved yet. */
  reason?: NotSavedReason;
  /** When the backup worker looks at it next. Unset once nothing is left to do. */
  nextAttemptAt?: number;
  attempts: number;
  /** When the history check last came back to a clip that was not saved. */
  lookedAgainAt?: number;
  /** Ring did not list it then, so it was not tried again. */
  unlisted?: boolean;
  /** Ring's event id, once found in Event History. */
  eventId?: string;
  /** First download try. Ring's "not ready yet" answers are retried from here. */
  firstDownloadAt?: number;
  /** How many of those answers there were. */
  notReady?: number;
  /** Needed to check the plan again when a PC or NAS fetches the clip later. */
  locationId?: string;
  /** The finished recording, as Ring last described it. A PC or NAS copies this. */
  recording?: {
    start: number;
    end: number;
    prerollOffset: number | null;
    /** Changes when Ring revises the recording, so it is copied again. */
    version: string;
    /** Read long after the end: Ring is done with it, so there is no need to ask again. */
    settled?: true;
  };
  /** The range that was saved to Google Drive. */
  saved?: {
    start: number;
    end: number;
    prerollOffset: number | null;
    fileIds: string[];
    /** Per-part metadata computed while saving to Google Drive. */
    files?: {
      id: string;
      name: string;
      bytes: number;
      sha256: string;
      /** What a ZIP needs to know before it gets the video. Older records have none. */
      crc32?: number;
      savedAt: number;
    }[];
  };
  /** The same for Everkeep cloud. The file ids are names in the bucket. */
  cloud?: SavedRange;
  /** The customer asked for it, so it is saved although the month's space is used. */
  byHand?: true;
  /** Ring returned less than the whole range. */
  partial?: boolean;
}

export type SavedRange = NonNullable<ClipRecord['saved']>;

/** Undefined, and not one of these, is Forever. */
export const KEEP_MONTHS = [12, 6, 3] as const;
export type KeepMonths = (typeof KEEP_MONTHS)[number];

export interface RemovedClip {
  at: number;
  /** What the customer had chosen. Unset when we only found the file in the trash. */
  months?: KeepMonths;
  /** Set when it was not about how long the customer keeps clips. */
  why?: 'deleted' | 'plan_ended';
}

export interface CameraCount {
  deviceId: string;
  locationId?: string;
  clips: number;
}

export interface OldClips {
  /** Only clips from before this time. */
  before: number;
  /** Leaves out files that were found changed or moved after this time. */
  keptBefore: number;
  limit: number;
}

export interface RemovalClaim {
  clipId: string;
  accountId: string;
  /** "drive", or the computer's id. */
  place: string;
  months: KeepMonths;
  before: number;
  now: number;
  until: number;
}

export interface ClipStore {
  get(id: string): Promise<ClipRecord | undefined>;
  /**
   * Starts a record. Ignored if it exists, once the Ring account is gone, or when the
   * event is older than the current link.
   */
  add(record: ClipRecord): Promise<void>;
  /** Changes a record. A deleted one stays deleted, however late the write. */
  update(record: ClipRecord): Promise<void>;
  delete(id: string): Promise<void>;
  /**
   * How many clips have a file that can go, for each camera. Leaves out clips in an incident,
   * and files on a computer that cannot remove them.
   */
  countOld(
    accountId: string,
    which: { before: number; drive: boolean; cloud?: boolean },
  ): Promise<CameraCount[]>;
  /** Clips with files in Google Drive that can go, oldest first. */
  listOldInDrive(
    accountId: string,
    which: OldClips & { deviceIds: string[] },
  ): Promise<ClipRecord[]>;
  /**
   * Asked right before each single removal. True only while the customer's choice is still
   * `months`, and the clip is saved, that old and in no incident. Until `until` it cannot be
   * added to one.
   */
  claimRemoval(claim: RemovalClaim): Promise<boolean>;
  /** The removal is over, whether or not it happened. */
  releaseRemoval(clipId: string, place: string): Promise<void>;
  /** Drive removals that stopped halfway: nobody wrote down whether the file went. */
  brokenRemovals(accountId: string, now: number): Promise<ClipRecord[]>;
  /** One file is in the trash. The last one, with no copy elsewhere, makes the clip "removed". */
  removedFromDrive(clipId: string, fileId: string, removed: RemovedClip): Promise<void>;
  /** The file is not as we left it, so it stays. It is looked at again much later. */
  keptInDrive(clipId: string, at: number): Promise<void>;
  /**
   * Leaves nothing more to do for a clip. A saved one stays saved, any other becomes
   * not saved for this reason. False if there was nothing left to do.
   */
  cancel(id: string, reason: NotSavedReason): Promise<boolean>;
  /** Retry only unmatched motion or presses declined while a payment was being confirmed. */
  retryAfterPayment(accountId: string, deviceIds: string[], since: number, now: number): Promise<void>;
  /**
   * The customer wants a clip that was left out because the month's space was used. False when
   * it is not such a clip, or from before `since`.
   */
  saveByHand(id: string, since: number, now: number): Promise<boolean>;
  /**
   * Records whose nextAttemptAt has arrived. Accounts take turns, so one with a long
   * backlog does not hold up the others. Each begins with its clips of the past hour, so
   * its own backlog does not hold up what its cameras see now. Then its oldest comes first.
   */
  listDue(now: number, limit?: number): Promise<ClipRecord[]>;
  /** Every record of the account that still has a nextAttemptAt. */
  listScheduled(accountId: string): Promise<ClipRecord[]>;
  /** Newest first. An archive holds years of clips: say which ones, or how many. */
  listByAccount(
    accountId: string,
    which?: { from?: number; before?: number; limit?: number },
  ): Promise<ClipRecord[]>;
  /** The oldest saved clip, wherever its copy is. */
  firstSaved(accountId: string): Promise<ClipRecord | undefined>;
  /** Whether a clip from since then is waiting right now because Google Drive is full. */
  waitingForSpace(accountId: string, since: number): Promise<boolean>;
  /** The oldest clip with a copy in Google Drive. A copy on a PC or NAS does not count. */
  firstInDrive(accountId: string): Promise<ClipRecord | undefined>;
  /** The clip with the latest event that has a copy in Google Drive. */
  lastInDrive(accountId: string): Promise<ClipRecord | undefined>;
  /**
   * When the oldest clip happened that was not saved because of a problem that can be over:
   * no destination, a full Drive for events before `fullBefore`, an error, which gets one
   * more try, or a listed recording that Ring was not ready to hand over. Leaves out what the
   * history check came back to after `lookedBefore`, which for two of the reasons can be later
   * than for `any`, but not for what Ring did not list.
   */
  firstGap(
    accountId: string,
    deviceId: string,
    which: {
      from: number;
      /** Before this time only paid clips waiting for a destination can be retried. */
      discoverFrom?: number;
      lookedBefore: { any: number; no_destination: number; storage_full: number };
      fullBefore: number;
      /**
       * A listed recording that Ring was not ready to hand over counts until the history check
       * came back to it this long after it happened. Unset when Google Drive cannot take it.
       */
      notReadyFor?: number;
    },
  ): Promise<number | undefined>;
  /** Records already matched to this Ring event. */
  listByEvent(accountId: string, eventId: string): Promise<ClipRecord[]>;
}

/** A camera or doorbell Ring shared with us. Kept after it is gone, so its clips keep a name. */
export interface CameraRecord {
  accountId: string;
  deviceId: string;
  /** The name the customer gave it in Ring. */
  name: string;
  locationId?: string;
  /** False when Ring never told us, so it could be a sensor. */
  isCamera: boolean;
  /** Undefined when Ring did not tell us. */
  encrypted?: boolean;
  /** Set only when Ring said motion detection is off, so it reports no motion. */
  motionOff?: boolean;
  /** The camera modules of a multi-camera device. */
  components?: { id: string; name: string }[];
  /** When we asked Ring. */
  checkedAt: number;
  /** Set once Ring no longer lists it. */
  removedAt?: number;
}

/** How far Ring's event history of one camera was checked for clips we never heard about. */
export interface HistoryPosition {
  accountId: string;
  deviceId: string;
  /** Never discover new clips before this time. */
  since?: number;
  /** A lapse can leave older paid clips waiting for Drive. Removal or encryption resets both. */
  retrySince?: number;
  /** Everything before this was checked. */
  checkedTo?: number;
  /** A check that is not finished: the next page to read, and what it will have covered. */
  unfinished?: { key: string; to: number; covered?: number };
}

export interface HistoryPositionStore {
  get(accountId: string, deviceId: string): Promise<HistoryPosition | undefined>;
  /** Ignored once the Ring account is gone. */
  put(position: HistoryPosition): Promise<void>;
}

/** What we learned about a camera's connection at one moment. */
export interface CameraStatus {
  accountId: string;
  deviceId: string;
  at: number;
  state: 'online' | 'offline' | 'removed';
  /** "event": Ring told us when it happened. "check": we asked, so it happened earlier. */
  source: 'event' | 'check';
}

/** A time when a camera could not record anything. */
export interface OfflineGap {
  accountId: string;
  deviceId: string;
  startedAt: number;
  /** False: it was already offline by then. */
  startExact: boolean;
  /** Unset while the camera is still offline. */
  endedAt?: number;
  /** False: it was over by then. */
  endExact: boolean;
}

export interface CameraStore {
  /** By name. Removed cameras are included. */
  list(accountIds: string[]): Promise<(CameraRecord & { online?: boolean })[]>;
  /**
   * Ignored if a newer check is stored, or if it is older than the current link.
   * A camera belongs to the link under which Ring last listed it: finding it
   * gone does not make it part of a newer one.
   */
  put(record: CameraRecord): Promise<void>;
  /**
   * Adds to the camera's history. Order does not matter: a late event still
   * lands at the time it happened, and earlier checks are read again in its light.
   * Ignored if it is older than the current link.
   */
  observe(status: CameraStatus): Promise<void>;
}

/** Epoch milliseconds: from the first moment up to, and not including, the second. */
export interface TimeRange {
  from: number;
  before: number;
}

export interface ArchiveQuery {
  accountIds: string[];
  deviceId?: string;
  /** In any of these. There can be two when clocks go back, and none at all. */
  ranges?: TimeRange[];
  /** "human", "vehicle" and "package_delivery" are Ring's own labels. */
  type?: 'motion' | 'ding' | 'human' | 'vehicle' | 'package_delivery';
  /** "kept" is saved anywhere. "offline" is only the times a camera was offline. */
  show?: 'kept' | 'pc' | 'drive' | 'cloud' | 'copying' | 'not_saved' | 'removed' | 'offline';
  /** Only what is saved, whatever `show` says. */
  keptOnly?: boolean;
  /** Continue after this item. */
  after?: ArchiveCursor;
  limit: number;
}

export interface ArchiveCursor {
  time: number;
  id: string;
}

export type ArchiveItem = ArchiveCursor &
  ({ clip: ClipRecord; onPc: boolean; gap?: undefined } | { gap: OfflineGap; clip?: undefined });

export interface ArchiveStore {
  /**
   * Clips and offline times together, newest first. Clips of cameras outside the
   * plan appear only under "not_saved".
   */
  search(query: ArchiveQuery): Promise<ArchiveItem[]>;
  /** Saved clips, those from before `cutoff`, and those still being copied. */
  counts(
    accountIds: string[],
    cutoff: number,
  ): Promise<{ kept: number; older: number; copying: number }>;
  /**
   * Clips saved and not saved in these times. Like `search`, it leaves out cameras
   * outside the plan.
   */
  tally(accountIds: string[], ranges: TimeRange[]): Promise<{ saved: number; missed: number }>;
  /** Events since then that were not saved because the camera is not in the plan. */
  missed(accountId: string, since: number): Promise<Map<string, number>>;
  /** Offline gaps overlapping `[from, before)` for one Ring account, oldest first. */
  gaps(accountId: string, from: number, before: number): Promise<OfflineGap[]>;
}

/** A customer-created folder grouping clips, notes, and offline gaps for one event. */
export interface IncidentRecord {
  id: string;
  accountId: string;
  title: string;
  /** Customer's own notes, stored and exported unedited. */
  note: string;
  createdAt: number;
  updatedAt: number;
}

/** An MP4 supplied by the account owner (e.g. encrypted camera or neighbor clip). */
export interface ManualClipRecord {
  id: string;
  incidentId: string;
  accountId: string;
  /** Optional known Ring camera id when the owner picked one from their list. */
  deviceId?: string;
  /** Camera or source label entered or picked by the owner. */
  cameraName: string;
  /** Owner-entered timestamp, epoch milliseconds. */
  eventTime: number;
  durationSec?: number;
  fileName: string;
  bytes: number;
  /** SHA-256 computed when Everkeep received and uploaded the file to Drive. */
  sha256: string;
  /** What a ZIP needs to know before it gets the video. Older records have none. */
  crc32?: number;
  /** Where the video is: one of these two. */
  driveFileId?: string;
  cloudFileId?: string;
  createdAt: number;
}

export interface IncidentStore {
  list(accountIds: string[]): Promise<IncidentRecord[]>;
  get(id: string): Promise<IncidentRecord | undefined>;
  /** False once the Ring account is gone. */
  create(record: IncidentRecord): Promise<boolean>;
  /** Updates title and note. False if the incident is gone. */
  update(id: string, fields: { title: string; note: string; updatedAt: number }): Promise<boolean>;
  /** Removes the incident folder and its manual-clip links. Leaves archive clips intact. */
  delete(id: string): Promise<void>;
  /** Attaches an archive clip belonging to the same Ring account. False if either is missing. */
  addClip(incidentId: string, clipId: string, accountId: string, addedAt: number): Promise<boolean>;
  removeClip(incidentId: string, clipId: string): Promise<void>;
  listClips(incidentId: string): Promise<ClipRecord[]>;
  /** False if the incident or Ring account is gone. */
  addManualClip(record: ManualClipRecord): Promise<boolean>;
  removeManualClip(incidentId: string, manualId: string): Promise<void>;
  listManualClips(incidentId: string): Promise<ManualClipRecord[]>;
}

/** The Everkeep program on a customer's PC or NAS, paired with one Ring account. */
export interface Companion {
  id: string;
  accountId: string;
  /** What the customer called the computer. */
  name: string;
  /** SHA-256 of the program's sign-in token. The token itself is never stored. */
  tokenHash: string;
  pairedAt: number;
  /** The last time it asked for anything. */
  lastSeenAt?: number;
  /** What it last said about saving. An older program says nothing, which counts as "ok". */
  state?: SaverState;
  /** The last time it could save, also while there was nothing to save. */
  workingAt?: number;
  /** This version of the program can remove old clips. An older one keeps everything. */
  canRemove?: boolean;
}

/** A program waiting for its customer to type the code it shows. */
export interface Pairing {
  secretHash: string;
  code: string;
  name: string;
  expiresAt: number;
  /** Set once the signed-in customer has approved it. */
  accountId?: string;
}

/** What one paired computer did with one recording. */
export interface LocalCopy {
  companionId: string;
  clipId: string;
  accountId: string;
  version: string;
  /**
   * "skipped": it can never be copied, so it is not offered again. "removed": the program
   * deleted its files because the customer chose how long clips are kept.
   */
  status: 'saved' | 'skipped' | 'removed';
  files?: { bytes: number; sha256: string }[];
  partial?: boolean;
  at: number;
  /** When its files were last found moved or changed, so they stayed. */
  keptAt?: number;
}

export interface CompanionStore {
  /** False when too many pairings are already waiting. Expired ones are dropped first. */
  addPairing(pairing: Pairing, now: number, limit: number): Promise<boolean>;
  findPairing(
    by: { code: string } | { secretHash: string },
    now: number,
  ): Promise<Pairing | undefined>;
  /** False if it is gone, someone already approved it, or the Ring account is gone. */
  approvePairing(secretHash: string, accountId: string, now: number): Promise<boolean>;
  deletePairing(secretHash: string): Promise<void>;
  /** False once the Ring account is gone. */
  add(companion: Companion): Promise<boolean>;
  /**
   * It asked for clips. `canRemove`: this version of the program can remove old ones. `state`:
   * whether it can save.
   */
  setLastSeen(id: string, at: number, canRemove?: boolean, state?: SaverState): Promise<void>;
  /** It is busy with a clip. `saved`: that clip is on its disk now. */
  setBusy(id: string, at: number, saved: boolean): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<Companion | undefined>;
  listByAccount(accountId: string): Promise<Companion[]>;
  delete(id: string): Promise<void>;
  /** Recordings since `since` that this computer has not handled yet, newest first. */
  pending(companion: Companion, since: number, limit: number): Promise<ClipRecord[]>;
  /**
   * One clip of each camera that a computer could still copy and that is saved nowhere yet, of
   * those from after `since` up to `until`.
   */
  unsaved(accountId: string, since: number, until: number): Promise<ClipRecord[]>;
  /** Ignored once the recording's record is gone. */
  putCopy(copy: LocalCopy): Promise<void>;
  /**
   * Clips whose files on this computer can go, oldest first, with the copies to take off the
   * list. Those of a computer that is no longer connected are asked for too: it is often this
   * one, connected again. The program only touches files that it knows it wrote.
   */
  listOld(
    companion: Companion,
    which: OldClips,
  ): Promise<{ clip: ClipRecord; copies: LocalCopy[] }[]>;
  /** The program deleted these copies. With no copy left anywhere, the clip is "removed". */
  removedCopies(clipId: string, companionIds: string[], removed: RemovedClip): Promise<void>;
  /** The program left these copies alone. They are asked for again much later. */
  keptCopies(clipId: string, companionIds: string[], at: number): Promise<void>;
  /** Has any computer saved this recording? */
  hasSavedCopy(clipId: string): Promise<boolean>;
  /** Saved/skipped local copies by clip id, for case export integrity fingerprints. */
  listCopies(clipIds: string[]): Promise<Map<string, LocalCopy[]>>;
}

export interface Stores {
  authChallenges: AuthChallengeStore;
  alerts: AlertStore;
  incidents: IncidentStore;
  companions: CompanionStore;
  clips: ClipStore;
  cameras: CameraStore;
  historyPositions: HistoryPositionStore;
  archive: ArchiveStore;
  drive: DriveStore;
  cloud: CloudStore;
  billing: BillingStore;
  inbox: InboxStore;
  users: UserStore;
  pendingLinks: PendingLinkStore;
  connections: ConnectionStore;
  /**
   * Turns a waiting Ring token into a linked account, creating the customer if
   * needed. Undefined if the token was deleted or replaced meanwhile.
   */
  link(
    pending: PendingLink,
    email: string,
    at: number,
    confirmedAt: number,
  ): Promise<User | undefined>;
  /**
   * Erases everything held for a Ring account in one step, including queued
   * work, and the customer when this was their last Ring account. Later writes
   * by work already under way are ignored. Safe to repeat.
   *
   * With `removedAt` (Ring's clock), a token issued or a link confirmed after
   * that moment stays, and only what is older goes: the result is the same as
   * if Ring's message had arrived on time.
   */
  erase(accountId: string, at: number, removedAt?: number): Promise<Erased>;
  /** Erases a customer with all their Ring accounts, by account id: all or nothing. */
  eraseCustomer(userId: string, at: number): Promise<Map<string, Erased>>;
  /** Lets work that waits for Ring or Google find out what was erased meanwhile. */
  watchErasures<T>(work: (watch: ErasureWatch) => Promise<T>): Promise<T>;
}

export interface ErasureWatch {
  /**
   * Was this Ring account, or the customer with this email, erased since the
   * work began? A token Ring issued after the removal does not count.
   */
  erased(accountIdOrEmail: string, grantedAt?: number): boolean;
}

/** What the caller still needs in order to withdraw access elsewhere. */
export interface Erased {
  drive?: DriveConnection;
  /** Shows the customer when their video in Everkeep cloud is gone. */
  receipt?: string;
}
