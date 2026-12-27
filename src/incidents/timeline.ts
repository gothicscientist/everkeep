/**
 * Assembles one incident's chronological multi-camera timeline, save-time
 * integrity records, owner-added clips, Ring-reported offline gaps, and
 * untracked camera list for both the web page and the PDF/ZIP export.
 */
import type { Coverage } from '../backup/coverage.js';
import { clipPath } from '../backup/naming.js';
import { clipStatus, clipType } from '../routes/archive.js';
import type {
  CameraRecord,
  ClipRecord,
  IncidentRecord,
  LocalCopy,
  ManualClipRecord,
  OfflineGap,
  Stores,
} from '../store/types.js';
import { uniqueZipName } from './zip.js';

export interface BundleClipFile {
  /** Filename inside the downloaded ZIP bundle. */
  bundleName: string;
  /** Google Drive file id, when stored in Google Drive. */
  driveFileId?: string;
  /** The file in Everkeep cloud. Used before the one in Google Drive: only we can change it. */
  cloudFileId?: string;
  bytes?: number;
  sha256?: string;
  /** Of the saved video, for the ZIP. Unknown for older records. */
  crc32?: number;
  savedAt?: number;
  /** Set during ZIP build when a Drive file is missing, changed, or PC-only. */
  exportNote?: string;
}

export interface TimelineRingClip {
  source: 'everkeep';
  clip: ClipRecord;
  cameraName: string;
  eventLabel: string;
  statusLabel: string;
  eventTime: number;
  durationSec?: number;
  onPc: boolean;
  files: BundleClipFile[];
}

export interface TimelineManualClip {
  source: 'owner';
  manual: ManualClipRecord;
  cameraName: string;
  eventTime: number;
  durationSec?: number;
  file: BundleClipFile;
}

export interface TimelineGap {
  gap: OfflineGap;
  cameraName: string;
  /** False while Ring cannot tell whether a gap that has no end yet is over. */
  current: boolean;
}

/** True when nobody can say yet whether a gap is over. */
export const endNotKnown = ({ gap, current }: TimelineGap) =>
  gap.endedAt === undefined && !current;

export interface IncidentTimeline {
  incident: IncidentRecord;
  timeZone: string;
  preparedAt: number;
  /** Earliest event time across all clips, if any clips exist. */
  windowStart?: number;
  /** Latest end/event time across all clips, if any clips exist. */
  windowEnd?: number;
  ringClips: TimelineRingClip[];
  manualClips: TimelineManualClip[];
  /** Ring-reported offline gaps overlapping the incident window. */
  gaps: TimelineGap[];
  /** Cameras involved in the incident that Ring does not track for offline gaps. */
  untrackedCameras: string[];
  /** Unique camera lanes in display order. */
  cameras: string[];
  /** All clips and gaps sorted oldest-first for reading the incident story. */
  entries: (
    | { kind: 'ring'; at: number; item: TimelineRingClip }
    | { kind: 'manual'; at: number; item: TimelineManualClip }
    | { kind: 'gap'; at: number; item: TimelineGap }
  )[];
  /** Set for the PDF inside a ZIP: how many saved videos the ZIP holds, and how many it lacks. */
  zipVideos?: { included: number; leftOut: number };
}

/**
 * What the download can hold right now: `ready` has videos in Google Drive or Everkeep cloud,
 * `drive_off` has them only in Drive and Everkeep cannot reach them there, and `elsewhere` has
 * saved clips but none in either.
 */
export type ExportState = 'empty' | 'none_saved' | 'drive_off' | 'elsewhere' | 'ready';

export function exportState(timeline: IncidentTimeline, driveReady: boolean): ExportState {
  const { ringClips, manualClips } = timeline;
  if (ringClips.length + manualClips.length === 0) return 'empty';
  const files = [...ringClips.flatMap((c) => c.files), ...manualClips.map((c) => c.file)];
  if (files.some((file) => file.cloudFileId)) return 'ready';
  if (files.some((file) => file.driveFileId)) return driveReady ? 'ready' : 'drive_off';
  return ringClips.some((c) => c.clip.status === 'saved') ? 'elsewhere' : 'none_saved';
}

/** Saved clips without a copy in Google Drive or Everkeep cloud. The ZIP cannot hold them. */
export function notInDrive(timeline: IncidentTimeline): TimelineRingClip[] {
  return timeline.ringClips.filter(
    (c) => c.clip.status === 'saved' && !c.files.some((file) => file.driveFileId ?? file.cloudFileId),
  );
}

function durationOf(clip: ClipRecord): number | undefined {
  const range = clip.saved ?? clip.cloud ?? clip.recording;
  if (!range || range.end <= range.start) return undefined;
  return Math.max(1, Math.round((range.end - range.start) / 1000));
}

function buildRingFiles(
  clip: ClipRecord,
  copies: LocalCopy[],
  timeZone: string,
  usedNames: Set<string>,
): BundleClipFile[] {
  const saved = clip.cloud ?? clip.saved;
  const idOf = (id: string) => (clip.cloud ? { cloudFileId: id } : { driveFileId: id });
  if (saved?.files?.length) {
    return saved.files.map((file, index) => ({
      bundleName: uniqueZipName(
        file.name || clipPath(clip, timeZone, index + 1).name,
        usedNames,
      ),
      ...idOf(file.id),
      bytes: file.bytes,
      sha256: file.sha256,
      crc32: file.crc32,
      savedAt: file.savedAt,
    }));
  }
  if (saved?.fileIds?.length) {
    return saved.fileIds.map((id, index) => ({
      bundleName: uniqueZipName(clipPath(clip, timeZone, index + 1).name, usedNames),
      ...idOf(id),
    }));
  }
  const pcCopy = copies.find((copy) => copy.status === 'saved');
  if (pcCopy?.files?.length) {
    return pcCopy.files.map((file, index) => ({
      bundleName: uniqueZipName(clipPath(clip, timeZone, index + 1).name, usedNames),
      bytes: file.bytes,
      sha256: file.sha256,
      savedAt: pcCopy.at,
      exportNote: 'Saved on PC or NAS (not in Google Drive)',
    }));
  }
  return [];
}

export async function buildIncidentTimeline(
  stores: Stores,
  incident: IncidentRecord,
  timeZone: string,
  now: number,
  coverage: Pick<Coverage, 'isCurrent' | 'checkFirst'>,
): Promise<IncidentTimeline> {
  const connection = await stores.connections.get(incident.accountId);
  if (connection?.status === 'active') await coverage.checkFirst([incident.accountId]);
  const [rawClips, manualRecords, cameraList] = await Promise.all([
    stores.incidents.listClips(incident.id),
    stores.incidents.listManualClips(incident.id),
    stores.cameras.list([incident.accountId]),
  ]);
  const current = connection?.status === 'active' && coverage.isCurrent(incident.accountId);

  const copiesByClip = await stores.companions.listCopies(rawClips.map((clip) => clip.id));
  const cameraById = new Map<string, CameraRecord>(
    cameraList.map((camera) => [camera.deviceId, camera]),
  );
  const usedNames = new Set<string>(['case-summary.pdf']);

  const sortedClips = [...rawClips].sort(
    (a, b) => a.eventTime - b.eventTime || a.id.localeCompare(b.id),
  );
  const sortedManual = [...manualRecords].sort(
    (a, b) => a.eventTime - b.eventTime || a.id.localeCompare(b.id),
  );

  const ringClips: TimelineRingClip[] = sortedClips.map((clip) => {
    const camera = cameraById.get(clip.deviceId);
    const baseName = camera?.name ?? clip.deviceName ?? 'Camera';
    const module = camera?.components?.find(({ id }) => id === clip.componentId)?.name;
    const cameraName = module ? `${baseName} (${module})` : baseName;
    const copies = copiesByClip.get(clip.id) ?? [];
    const onPc = copies.some((copy) => copy.status === 'saved');
    const files = buildRingFiles(clip, copies, timeZone, usedNames);
    return {
      source: 'everkeep',
      clip,
      cameraName,
      eventLabel: clipType(clip),
      statusLabel: clipStatus(clip, onPc),
      eventTime: clip.eventTime,
      durationSec: durationOf(clip),
      onPc,
      files,
    };
  });

  const manualClips: TimelineManualClip[] = sortedManual.map((manual) => {
    const known = manual.deviceId ? cameraById.get(manual.deviceId) : undefined;
    const cameraName = known?.name ?? manual.cameraName;
    const bundleName = uniqueZipName(`Added by owner - ${manual.fileName}`, usedNames);
    return {
      source: 'owner',
      manual,
      cameraName,
      eventTime: manual.eventTime,
      durationSec: manual.durationSec,
      file: {
        bundleName,
        driveFileId: manual.driveFileId,
        cloudFileId: manual.cloudFileId,
        bytes: manual.bytes,
        sha256: manual.sha256,
        crc32: manual.crc32,
        savedAt: manual.createdAt,
      },
    };
  });

  const times: number[] = [];
  for (const item of ringClips) {
    times.push(item.eventTime);
    const end = item.clip.saved?.end ?? item.clip.cloud?.end ?? item.clip.recording?.end;
    if (end && end > item.eventTime) times.push(end);
  }
  for (const item of manualClips) {
    times.push(item.eventTime);
    if (item.durationSec) times.push(item.eventTime + item.durationSec * 1000);
  }

  const windowStart = times.length > 0 ? Math.min(...times) : undefined;
  const windowEnd = times.length > 0 ? Math.max(...times) : undefined;

  const rawGaps =
    windowStart !== undefined && windowEnd !== undefined
      ? await stores.archive.gaps(incident.accountId, windowStart, Math.max(windowEnd, windowStart + 1))
      : [];

  const gaps: TimelineGap[] = rawGaps
    .sort((a, b) => a.startedAt - b.startedAt || a.deviceId.localeCompare(b.deviceId))
    .map((gap) => ({
      gap,
      cameraName: cameraById.get(gap.deviceId)?.name ?? 'Camera',
      current,
    }));

  const untrackedSet = new Set<string>();
  for (const item of manualClips) {
    // Owner-supplied clips from unlisted / custom cameras cannot have Ring offline tracking.
    if (!item.manual.deviceId || !cameraById.has(item.manual.deviceId)) {
      untrackedSet.add(item.cameraName);
    }
  }
  for (const camera of cameraList) {
    if (!camera.removedAt && camera.encrypted === true) {
      // Encrypted cameras may still emit offline webhooks, unless never tracked; only list
      // cameras that have no status history at all if referenced in the incident.
      const inIncident =
        ringClips.some((c) => c.clip.deviceId === camera.deviceId) ||
        manualClips.some((m) => m.manual.deviceId === camera.deviceId);
      if (inIncident && camera.online === undefined) untrackedSet.add(camera.name);
    }
  }

  const cameraOrder: string[] = [];
  const addLane = (name: string) => {
    if (!cameraOrder.includes(name)) cameraOrder.push(name);
  };
  for (const item of ringClips) addLane(item.cameraName);
  for (const item of manualClips) addLane(item.cameraName);
  for (const item of gaps) addLane(item.cameraName);

  const entries: IncidentTimeline['entries'] = [
    ...ringClips.map((item) => ({ kind: 'ring' as const, at: item.eventTime, item })),
    ...manualClips.map((item) => ({ kind: 'manual' as const, at: item.eventTime, item })),
    ...gaps.map((item) => ({ kind: 'gap' as const, at: item.gap.startedAt, item })),
  ].sort((a, b) => a.at - b.at || a.kind.localeCompare(b.kind));

  return {
    incident,
    timeZone,
    preparedAt: now,
    windowStart,
    windowEnd,
    ringClips,
    manualClips,
    gaps,
    untrackedCameras: [...untrackedSet].sort(),
    cameras: cameraOrder,
    entries,
  };
}
