/**
 * Places clips and offline gaps on one camera's timeline lane so that no status ever hides
 * another one. Clips with the same status that would touch become one block with a count.
 * Blocks with different statuses that would overlap go on separate rows.
 */
export type LaneStatus = 'gap' | 'not_saved' | 'waiting' | 'saved' | 'owner';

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

/** `min` is the smallest block and `step` the grid that blocks stand on, both in percent. */
export function layoutLane<T>(
  items: LaneItem<T>[],
  { min, step }: { min: number; step: number },
): { blocks: LaneBlock<T>[]; rows: number } {
  // Whole grid steps, so that no rounding error can let two blocks overlap.
  const total = Math.round(100 / step);
  const smallest = Math.ceil(min / step);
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
    let row = rowEnds.findIndex((rowEnd) => rowEnd <= start);
    if (row < 0) row = rowEnds.length;
    rowEnds[row] = end;
    return { status, left: start * step, width: (end - start) * step, row, open, items: held };
  });
  return { blocks, rows: Math.max(1, rowEnds.length) };
}
