export type QueueRow = {
  index: number;
  videoId: string;
};

export type SkipPlan = { kind: "panel"; row: QueueRow } | { kind: "next" } | { kind: "exhausted" };

export type SkipPlanInput = {
  rows: QueueRow[];
  currentVideoId: string;
  attemptsUsed: number;
  maxSkipAttempts: number;
  isAllowed: (videoId: string) => boolean;
};

const isAheadOfCurrent = (row: QueueRow, currentRow: QueueRow | undefined, currentVideoId: string): boolean => {
  if (row.videoId === currentVideoId) {
    return false;
  }

  return currentRow === undefined ? true : row.index > currentRow.index;
};

export const firstAllowedQueueRow = (rows: QueueRow[], currentVideoId: string, isAllowed: (videoId: string) => boolean): QueueRow | undefined => {
  const currentRow = rows.find((row) => row.videoId === currentVideoId);

  return rows.find((row) => isAheadOfCurrent(row, currentRow, currentVideoId) && isAllowed(row.videoId));
};

export const planSkipStep = ({ rows, currentVideoId, attemptsUsed, maxSkipAttempts, isAllowed }: SkipPlanInput): SkipPlan => {
  const allowedRow = firstAllowedQueueRow(rows, currentVideoId, isAllowed);

  if (allowedRow !== undefined) {
    return { kind: "panel", row: allowedRow };
  }

  if (attemptsUsed < maxSkipAttempts) {
    return { kind: "next" };
  }

  return { kind: "exhausted" };
};
