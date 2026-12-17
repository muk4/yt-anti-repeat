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
  hasUsedRelatedRescue: boolean;
  isAllowed: (videoId: string) => boolean;
};

type RelatedRescueState = Pick<SkipPlanInput, "attemptsUsed" | "maxSkipAttempts" | "hasUsedRelatedRescue">;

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

export function planSkipStep({
  rows,
  relatedCandidates,
  currentVideoId,
  attemptsUsed,
  maxSkipAttempts,
  hasUsedRelatedRescue,
  isAllowed,
}: SkipPlanInput): SkipPlan {
  const allowedRow = firstAllowedQueueRow(rows, currentVideoId, isAllowed);

  if (allowedRow !== undefined) {
    return { kind: "panel", row: allowedRow };
  }

  if (attemptsUsed < maxSkipAttempts) {
    return { kind: "next" };
  }

  if (!canRunRelatedRescue({ attemptsUsed, maxSkipAttempts, hasUsedRelatedRescue })) {
    return { kind: "exhausted" };
  }

  const allowedCandidate = firstAllowedRelatedCandidate(relatedCandidates, isAllowed);

  if (allowedCandidate !== undefined) {
    return { kind: "related", candidate: allowedCandidate };
  }

  return { kind: "exhausted" };
}
