import * as Schema from "effect/Schema";

import { IsoDateTime, NonNegativeInt, PositiveInt, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ModelSelection } from "./modelSelection.ts";

const GuidePath = Schema.NonEmptyString;
const GuideText = Schema.NonEmptyString;

export const PullRequestReviewGuideAttention = Schema.Struct({
  kind: Schema.Literals(["tradeoff", "contract", "product", "risk", "accessibility"]),
  note: TrimmedNonEmptyString,
});
export type PullRequestReviewGuideAttention = typeof PullRequestReviewGuideAttention.Type;

export const PullRequestReviewGuideComplexity = Schema.Literals(["high", "medium", "low"]);
export type PullRequestReviewGuideComplexity = typeof PullRequestReviewGuideComplexity.Type;

export const PullRequestReviewGuideExcerpt = Schema.Struct({
  path: GuidePath,
  side: Schema.Literals(["new", "old"]),
  start: PositiveInt,
  end: PositiveInt,
  caption: Schema.String,
  summary: Schema.optionalKey(Schema.String),
  complexity: Schema.optionalKey(PullRequestReviewGuideComplexity),
});
export type PullRequestReviewGuideExcerpt = typeof PullRequestReviewGuideExcerpt.Type;

export const PullRequestReviewGuideNote = Schema.Struct({
  path: GuidePath,
  line: PositiveInt,
  title: TrimmedNonEmptyString,
  body: Schema.String,
});
export type PullRequestReviewGuideNote = typeof PullRequestReviewGuideNote.Type;

export const PullRequestReviewGuideStop = Schema.Struct({
  title: TrimmedNonEmptyString,
  summary: Schema.String,
  attention: Schema.NullOr(PullRequestReviewGuideAttention),
  excerpts: Schema.Array(PullRequestReviewGuideExcerpt),
  files: Schema.Array(
    Schema.Struct({
      path: GuidePath,
      note: Schema.optionalKey(Schema.String),
    }),
  ),
  notes: Schema.Array(PullRequestReviewGuideNote),
  questions: Schema.Array(TrimmedNonEmptyString),
  why: Schema.optionalKey(Schema.String),
  buildsOn: Schema.optionalKey(Schema.Array(PositiveInt)),
});
export type PullRequestReviewGuideStop = typeof PullRequestReviewGuideStop.Type;

export const PullRequestReviewGuideChangeStatus = Schema.Literals([
  "added",
  "changed",
  "removed",
  "unchanged",
]);
export type PullRequestReviewGuideChangeStatus = typeof PullRequestReviewGuideChangeStatus.Type;

export const PullRequestReviewGuideArchitecture = Schema.Struct({
  systems: Schema.Array(
    Schema.Struct({ id: GuideText, name: GuideText, kind: Schema.optionalKey(Schema.String) }),
  ),
  components: Schema.Array(
    Schema.Struct({
      id: GuideText,
      systemId: GuideText,
      name: GuideText,
      kind: Schema.String,
      summary: Schema.String,
      status: PullRequestReviewGuideChangeStatus,
      paths: Schema.Array(GuidePath),
    }),
  ),
  links: Schema.Array(
    Schema.Struct({
      from: GuideText,
      to: GuideText,
      label: Schema.String,
      status: PullRequestReviewGuideChangeStatus,
    }),
  ),
});
export type PullRequestReviewGuideArchitecture = typeof PullRequestReviewGuideArchitecture.Type;

export const PullRequestReviewGuideCitation = Schema.Struct({
  path: GuidePath,
  start: PositiveInt,
  end: PositiveInt,
  code: Schema.String,
});
export type PullRequestReviewGuideCitation = typeof PullRequestReviewGuideCitation.Type;

export const PullRequestReviewGuideBlastRadius = Schema.Struct({
  nodes: Schema.Array(
    Schema.Struct({
      id: GuideText,
      name: GuideText,
      kind: Schema.String,
      role: Schema.Literals(["added", "changed", "removed", "dependency", "dependent", "test"]),
      summary: Schema.String,
      path: Schema.NullOr(GuidePath),
    }),
  ),
  links: Schema.Array(
    Schema.Struct({
      from: GuideText,
      to: GuideText,
      label: Schema.String,
      citation: Schema.NullOr(PullRequestReviewGuideCitation),
    }),
  ),
});
export type PullRequestReviewGuideBlastRadius = typeof PullRequestReviewGuideBlastRadius.Type;

export const PullRequestReviewGuideSignalKind = Schema.Literals([
  "logic",
  "auth",
  "schema",
  "maintainer",
  "destructive",
  "deployment",
  "public-api",
  "shared",
  "untested",
  "dependency",
  "large",
]);
export type PullRequestReviewGuideSignalKind = typeof PullRequestReviewGuideSignalKind.Type;

export const PullRequestReviewGuideFileReview = Schema.Struct({
  path: GuidePath,
  purpose: Schema.String,
  change: Schema.String,
  signals: Schema.Array(
    Schema.Struct({ kind: PullRequestReviewGuideSignalKind, note: Schema.String }),
  ),
  lines: Schema.Array(Schema.Struct({ line: PositiveInt, label: TrimmedNonEmptyString })),
  question: Schema.optionalKey(TrimmedNonEmptyString),
});
export type PullRequestReviewGuideFileReview = typeof PullRequestReviewGuideFileReview.Type;

export const PullRequestReviewGuideVisualChanges = Schema.Struct({
  reason: Schema.String,
  places: Schema.Array(
    Schema.Struct({
      id: GuideText,
      name: GuideText,
      kind: Schema.String,
      status: PullRequestReviewGuideChangeStatus,
      summary: Schema.String,
      howToOpen: Schema.String,
      paths: Schema.Array(GuidePath),
    }),
  ),
});
export type PullRequestReviewGuideVisualChanges = typeof PullRequestReviewGuideVisualChanges.Type;

export const PullRequestReviewGuidePart = Schema.Literals([
  "layers",
  "file-reviews",
  "visual-changes",
  "blast-radius",
  "architecture",
]);
export type PullRequestReviewGuidePart = typeof PullRequestReviewGuidePart.Type;

export const PullRequestReviewGuideSection = Schema.Literals([
  "overview",
  ...PullRequestReviewGuidePart.literals,
]);
export type PullRequestReviewGuideSection = typeof PullRequestReviewGuideSection.Type;

export const PullRequestReviewGuideIncomplete = Schema.Struct({
  sections: Schema.Array(PullRequestReviewGuideSection),
  unplacedFiles: NonNegativeInt,
});
export type PullRequestReviewGuideIncomplete = typeof PullRequestReviewGuideIncomplete.Type;

export const PullRequestReviewGuide = Schema.Struct({
  headSha: TrimmedNonEmptyString,
  generatedAt: IsoDateTime,
  modelSelection: ModelSelection,
  stops: Schema.Array(PullRequestReviewGuideStop),
  overview: Schema.optionalKey(Schema.String),
  architecture: Schema.optionalKey(Schema.NullOr(PullRequestReviewGuideArchitecture)),
  blastRadius: Schema.optionalKey(Schema.NullOr(PullRequestReviewGuideBlastRadius)),
  fileReviews: Schema.optionalKey(Schema.Array(PullRequestReviewGuideFileReview)),
  visualChanges: Schema.optionalKey(PullRequestReviewGuideVisualChanges),
  incomplete: Schema.optionalKey(PullRequestReviewGuideIncomplete),
});
export type PullRequestReviewGuide = typeof PullRequestReviewGuide.Type;

export const PullRequestReviewGuideRun = Schema.Union([
  Schema.TaggedStruct("Running", {
    headSha: TrimmedNonEmptyString,
    startedAt: IsoDateTime,
    finishedParts: Schema.optionalKey(Schema.Array(PullRequestReviewGuidePart)),
    draft: Schema.optionalKey(PullRequestReviewGuide),
  }),
  Schema.TaggedStruct("Failed", {
    headSha: TrimmedNonEmptyString,
    failedAt: IsoDateTime,
    detail: TrimmedNonEmptyString,
    draft: Schema.optionalKey(PullRequestReviewGuide),
  }),
]);
export type PullRequestReviewGuideRun = typeof PullRequestReviewGuideRun.Type;

export const PullRequestPictureBox = Schema.Struct({
  x: NonNegativeInt,
  y: NonNegativeInt,
  width: PositiveInt,
  height: PositiveInt,
});
export type PullRequestPictureBox = typeof PullRequestPictureBox.Type;

export const PullRequestVisualCheckSide = Schema.Union([
  Schema.TaggedStruct("Picture", {
    note: Schema.String,
    attachmentId: TrimmedNonEmptyString,
    width: PositiveInt,
    height: PositiveInt,
    box: Schema.NullOr(PullRequestPictureBox),
  }),
  Schema.TaggedStruct("Text", {
    note: Schema.String,
    lines: Schema.Array(Schema.String),
    changedFrom: NonNegativeInt,
    changedTo: NonNegativeInt,
  }),
]);
export type PullRequestVisualCheckSide = typeof PullRequestVisualCheckSide.Type;

export const PullRequestVisualCheck = Schema.Struct({
  headSha: TrimmedNonEmptyString,
  checkedAt: IsoDateTime,
  compared: Schema.Array(TrimmedNonEmptyString),
  notOpened: Schema.Array(TrimmedNonEmptyString),
  changes: Schema.Array(
    Schema.Struct({
      title: TrimmedNonEmptyString,
      placeIds: Schema.Array(GuideText),
      paths: Schema.Array(GuidePath),
      alsoOn: Schema.Array(TrimmedNonEmptyString),
      before: Schema.NullOr(PullRequestVisualCheckSide),
      after: Schema.NullOr(PullRequestVisualCheckSide),
    }),
  ),
});
export type PullRequestVisualCheck = typeof PullRequestVisualCheck.Type;

export const PullRequestReviewGuideResult = Schema.Struct({
  guide: Schema.NullOr(PullRequestReviewGuide),
  visualCheck: Schema.optionalKey(Schema.NullOr(PullRequestVisualCheck)),
  run: Schema.NullOr(PullRequestReviewGuideRun),
  currentHeadSha: Schema.NullOr(TrimmedNonEmptyString),
});
export type PullRequestReviewGuideResult = typeof PullRequestReviewGuideResult.Type;
