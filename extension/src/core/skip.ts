export type QueueRow = {
  index: number;
  videoId: string;
};

export type RelatedCandidate = {
  videoId: string;
};

export type SkipPlan = { kind: "panel"; row: QueueRow } | { kind: "next" } | { kind: "related"; candidate: RelatedCandidate } | { kind: "exhausted" };

export type SkipPlanInput = {
  rows: QueueRow[];
  relatedCandidates: RelatedCandidate[];
  currentVideoId: string;
  attemptsUsed: number;
  maxSkipAttempts: number;
  isAllowed: (videoId: string) => boolean;
};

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

export function planSkipStep({ rows, relatedCandidates, currentVideoId, attemptsUsed, maxSkipAttempts, isAllowed }: SkipPlanInput): SkipPlan {
  const allowedRow = firstAllowedQueueRow(rows, currentVideoId, isAllowed);

  if (allowedRow !== undefined) {
    return { kind: "panel", row: allowedRow };
  }

  if (attemptsUsed < maxSkipAttempts) {
    return { kind: "next" };
  }

  const allowedCandidate = firstAllowedRelatedCandidate(relatedCandidates, isAllowed);

  if (allowedCandidate !== undefined) {
    return { kind: "related", candidate: allowedCandidate };
  }

  return { kind: "exhausted" };
}
