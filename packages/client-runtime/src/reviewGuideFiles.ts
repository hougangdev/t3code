import type {
  PullRequestReviewGuideFileReview,
  PullRequestReviewGuideSignalKind,
} from "@t3tools/contracts/pullRequestReviewGuide";
import { classifyChangedFile } from "@t3tools/shared/changedFileKind";

export const SIGNAL_POINTS = {
  logic: 3,
  auth: 3,
  schema: 3,
  maintainer: 3,
  destructive: 3,
  deployment: 2,
  "public-api": 2,
  shared: 2,
  untested: 2,
  dependency: 1,
  large: 2,
} as const satisfies Record<PullRequestReviewGuideSignalKind, number>;

const CLOSE_SCORE = 6;
const READ_SCORE = 3;

export type FileImportance = "close" | "read" | "skim";
export type RankedFileGroupKind = FileImportance | "tests" | "generated" | "unranked";

export interface RankedFile {
  readonly path: string;
  readonly score: number | null;
  readonly review: PullRequestReviewGuideFileReview | null;
}

export interface RankedFileGroup {
  readonly kind: RankedFileGroupKind;
  readonly files: ReadonlyArray<RankedFile>;
}

const GROUP_ORDER = ["close", "read", "skim", "tests", "generated", "unranked"] as const;

export function fileReviewScore({ signals }: PullRequestReviewGuideFileReview): number {
  return signals.reduce((score, { kind }) => score + SIGNAL_POINTS[kind], 0);
}

export function scoreImportance(score: number): FileImportance {
  if (score >= CLOSE_SCORE) return "close";
  return score >= READ_SCORE ? "read" : "skim";
}

export function rankedFileGroups(
  paths: ReadonlyArray<string>,
  reviews: ReadonlyArray<PullRequestReviewGuideFileReview> | undefined,
): ReadonlyArray<RankedFileGroup> {
  const reviewOf = new Map(reviews?.map((review) => [review.path, review]));
  const reviewOrder = new Map(reviews?.map(({ path }, index) => [path, index]));
  const orderOf = (path: string) => reviewOrder.get(path) ?? reviewOrder.size;
  const groups = new Map<RankedFileGroupKind, RankedFile[]>(GROUP_ORDER.map((kind) => [kind, []]));
  for (const path of paths) {
    if (reviews === undefined) {
      groups.get("unranked")!.push({ path, score: null, review: null });
      continue;
    }
    const kind = classifyChangedFile(path);
    if (kind === "generated") {
      groups.get("generated")!.push({ path, score: null, review: null });
    } else if (kind === "tests" || kind === "mocks") {
      groups.get("tests")!.push({ path, score: null, review: null });
    } else {
      const review = reviewOf.get(path) ?? null;
      const score = review === null ? null : fileReviewScore(review);
      groups.get(scoreImportance(score ?? 0))!.push({ path, score, review });
    }
  }
  return GROUP_ORDER.flatMap((kind) => {
    const files = groups.get(kind)!;
    files.sort(
      (left, right) =>
        (right.score ?? 0) - (left.score ?? 0) ||
        orderOf(left.path) - orderOf(right.path) ||
        left.path.localeCompare(right.path),
    );
    return files.length === 0 ? [] : [{ kind, files }];
  });
}

export function highestFileScore(
  paths: ReadonlyArray<string>,
  reviews: ReadonlyArray<PullRequestReviewGuideFileReview> | undefined,
): number {
  return Math.max(
    0,
    ...(reviews ?? []).filter(({ path }) => paths.includes(path)).map(fileReviewScore),
  );
}
