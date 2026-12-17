export type QueueRow = {
  index: number;
  videoId: string;
};

export type RelatedCandidate = {
  videoId: string;
};

export type QueueSkipPlan = { kind: "panel"; row: QueueRow } | { kind: "next" } | { kind: "exhausted" };

export type RelatedRescuePlan = { kind: "related"; candidate: RelatedCandidate } | { kind: "exhausted" };

export type QueueSkipInput = {
  rows: QueueRow[];
  currentVideoId: string;
  attemptsUsed: number;
  maxSkipAttempts: number;
  isAllowed: (videoId: string) => boolean;
};

export type RelatedRescueInput = {
  relatedCandidates: RelatedCandidate[];
  hasUsedRelatedRescue: boolean;
  isAllowed: (videoId: string) => boolean;
};

type RelatedRescueState = Pick<QueueSkipInput, "attemptsUsed" | "maxSkipAttempts"> & Pick<RelatedRescueInput, "hasUsedRelatedRescue">;

export function firstAllowedQueueRow(rows: QueueRow[], currentVideoId: string, isAllowed: (videoId: string) => boolean): QueueRow | undefined {
  const currentRow = rows.find((row) => row.videoId === currentVideoId);

  if (currentRow === undefined) {
    return undefined;
  }

  return rows.find((row) => row.index > currentRow.index && row.videoId !== currentVideoId && isAllowed(row.videoId));
}

export function firstAllowedRelatedCandidate(candidates: RelatedCandidate[], isAllowed: (videoId: string) => boolean): RelatedCandidate | undefined {
  return candidates.find((candidate) => isAllowed(candidate.videoId));
}

export function canRunRelatedRescue({ attemptsUsed, maxSkipAttempts, hasUsedRelatedRescue }: RelatedRescueState): boolean {
  return attemptsUsed >= maxSkipAttempts && !hasUsedRelatedRescue;
}

export function planQueueStep({ rows, currentVideoId, attemptsUsed, maxSkipAttempts, isAllowed }: QueueSkipInput): QueueSkipPlan {
  const allowedRow = firstAllowedQueueRow(rows, currentVideoId, isAllowed);

  if (allowedRow !== undefined) {
    return { kind: "panel", row: allowedRow };
  }

  if (attemptsUsed < maxSkipAttempts) {
    return { kind: "next" };
  }

  return { kind: "exhausted" };
}

export function planRelatedRescue({ relatedCandidates, hasUsedRelatedRescue, isAllowed }: RelatedRescueInput): RelatedRescuePlan {
  if (hasUsedRelatedRescue) {
    return { kind: "exhausted" };
  }

  const allowedCandidate = firstAllowedRelatedCandidate(relatedCandidates, isAllowed);

  if (allowedCandidate !== undefined) {
    return { kind: "related", candidate: allowedCandidate };
  }

  return { kind: "exhausted" };
}
