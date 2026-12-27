/**
 * Places clips and offline gaps on one camera's timeline lane so that no status ever hides
 * another one. Clips with the same status that would touch become one block with a count.
 * Blocks with different statuses that would overlap go on separate rows.
 */
import type { ClipRecord } from '../store/types.js';

export type LaneStatus = 'gap' | 'not_saved' | 'waiting' | 'saved' | 'owner';

/** A clip in an incident is never removed, so there is no block of its own for that. */
export const laneStatus = ({ status }: Pick<ClipRecord, 'status'>): LaneStatus =>
  status === 'removed' ? 'not_saved' : status;

export interface LaneItem<T> {
  status: LaneStatus;
  /** Start and end as a share of the timeline, from 0 to 1. */
  from: number;
  to: number;
  /** The end is not known: `to` is only where the timeline stops. */
  open?: boolean;
  item: T;
}

export interface LaneBlock<T> {
  status: LaneStatus;
  /** Percent of the lane. */
  left: number;
  width: number;
  /** 0 is the top row. */
  row: number;
  /** The end of the block is not known. */
  open: boolean;
  items: T[];
}

export interface LaneSize {
  /** The smallest block, in percent. */
  min: number;
  /** The grid that blocks stand on, in percent. */
  step: number;
  /** The room that a block keeps free in its row, in percent. A finger needs more than `min` on a phone. */
  reserve?: number;
}

/** With `reserve`, more blocks join until the lane is this low, or until `min` is as large as `reserve`. */
const CALM_ROWS = 3;

export function layoutLane<T>(
  items: LaneItem<T>[],
  { min, step, reserve = min }: LaneSize,
): { blocks: LaneBlock<T>[]; rows: number } {
  for (let size = min; size < reserve; size += step) {
    const lane = layoutAt(items, size, step, reserve);
    if (lane.rows <= CALM_ROWS) return lane;
  }
  return layoutAt(items, reserve, step, reserve);
}

function layoutAt<T>(
  items: LaneItem<T>[],
  min: number,
  step: number,
  reserve: number,
): { blocks: LaneBlock<T>[]; rows: number } {
  // Whole grid steps, so that no rounding error can let two blocks overlap.
  const total = Math.round(100 / step);
  const smallest = Math.ceil(min / step);
  const room = Math.ceil(reserve / step);
  const clamp = (share: number) => Math.max(0, Math.min(1, share)) * total;
  const placed = [...items]
    .sort((a, b) => a.from - b.from)
    .map(({ status, from, to, open = false, item }) => {
      const start = Math.min(total - smallest, Math.floor(clamp(from)));
      const end = Math.min(total, Math.max(start + smallest, Math.ceil(clamp(to))));
      return { status, start, end, open, items: [item] };
    });

  const merged: typeof placed = [];
  const lastOf = new Map<LaneStatus, (typeof placed)[number]>();
  for (const block of placed) {
    const last = lastOf.get(block.status);
    if (last && block.start <= last.end) {
      last.end = Math.max(last.end, block.end);
      last.open ||= block.open;
      last.items.push(...block.items);
    } else {
      lastOf.set(block.status, block);
      merged.push(block);
    }
  }

  const rowEnds: number[] = [];
  const blocks = merged.map(({ status, start, end, open, items: held }) => {
    const from = Math.min(start, total - room);
    let row = rowEnds.findIndex((rowEnd) => rowEnd <= from);
    if (row < 0) row = rowEnds.length;
    rowEnds[row] = Math.max(end, from + room);
    return { status, left: start * step, width: (end - start) * step, row, open, items: held };
  });
  return { blocks, rows: Math.max(1, rowEnds.length) };
}
