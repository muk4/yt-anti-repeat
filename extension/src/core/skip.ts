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

export const firstAllowedQueueRow = (rows: QueueRow[], currentVideoId: string, isAllowed: (videoId: string) => boolean): QueueRow | undefined => {
  const currentRow = rows.find((row) => row.videoId === currentVideoId);

  if (currentRow === undefined) {
    return undefined;
  }

  return rows.find((row) => row.index > currentRow.index && row.videoId !== currentVideoId && isAllowed(row.videoId));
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
