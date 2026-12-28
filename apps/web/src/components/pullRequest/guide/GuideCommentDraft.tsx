import type { FileDiffMetadata, SelectedLineRange } from "@pierre/diffs";
import type { PullRequestReviewPosition } from "@t3tools/contracts/pullRequest";
import { useGT } from "gt-react";

import { resolveFileDiffPreviousPath } from "~/lib/diffRendering";
import {
  buildDiffReviewComment,
  diffReviewSelectionId,
  resolveDiffReviewAnchor,
  type ReviewCommentContext,
} from "~/reviewCommentContext";

import { DiffCommentAnnotation } from "../../diffs/DiffCommentAnnotation";
import type { PullRequestCompletionScope } from "../PullRequestMarkdownTextarea";
import { getReviewPositionAnchor } from "../PullRequestReviewAnnotation";
import type { PendingReviewComment } from "../pullRequestReviewStore";

export interface GuideCommenting {
  readonly canComment: boolean;
  readonly rangeComments: boolean;
  readonly completionScope: PullRequestCompletionScope | null;
  readonly pending: ReadonlyArray<PendingReviewComment>;
  readonly onComment: (comment: {
    readonly path: string;
    readonly oldPath: string | null;
    readonly position: PullRequestReviewPosition;
    readonly startPosition?: PullRequestReviewPosition | undefined;
    readonly body: string;
  }) => void;
  readonly onRemove: (commentId: string) => void;
  readonly onAskAgent: ((comment: ReviewCommentContext, request: string) => void) | null;
}

export interface CommentDraft {
  readonly range: SelectedLineRange;
  readonly position: PullRequestReviewPosition;
  readonly startPosition?: PullRequestReviewPosition;
}

function previousPathOf(file: FileDiffMetadata, path: string): string | null {
  const previous = resolveFileDiffPreviousPath(file);
  return previous === path ? null : previous;
}

export function commentDraftFor(
  file: FileDiffMetadata,
  range: SelectedLineRange | null,
  commenting: GuideCommenting | null,
): CommentDraft | null {
  if (range === null || commenting === null) return null;
  const anchor = resolveDiffReviewAnchor(file, range, commenting.rangeComments);
  return anchor === null ? null : { range, ...anchor };
}

export function GuideCommentDraft({
  path,
  file,
  draft,
  commenting,
  onClose,
}: {
  path: string;
  file: FileDiffMetadata;
  draft: CommentDraft;
  commenting: GuideCommenting;
  onClose: () => void;
}) {
  const gt = useGT();
  const onAskAgent = commenting.onAskAgent;
  const askAgent = (request: string) => {
    if (onAskAgent === null) return;
    const comment = buildDiffReviewComment({
      id: `pull-request-guide:${diffReviewSelectionId(path, draft.range)}`,
      sectionId: `pull-request-guide:${path}`,
      // oxlint-disable-next-line t3code/no-untranslated-copy -- context title sent to the agent
      sectionTitle: "Review guide",
      filePath: path,
      fileDiff: file,
      range: draft.range,
      text: request,
    });
    onClose();
    if (comment !== null) onAskAgent(comment, request);
  };
  return (
    <DiffCommentAnnotation
      kind="draft"
      rangeLabel={`${path}:${getReviewPositionAnchor(draft.position).line}`}
      text=""
      completionScope={commenting.canComment ? commenting.completionScope : null}
      placeholder={
        commenting.canComment ? gt`Add a comment…` : gt`Ask the agent about these lines…`
      }
      submitLabel={commenting.canComment ? gt`Add to review` : gt`Ask agent`}
      {...(commenting.canComment && onAskAgent !== null
        ? {
            secondaryAction: {
              label: gt`Ask agent`,
              onAction: (text: string) => askAgent(text),
            },
          }
        : {})}
      onCancel={onClose}
      onComment={(body) => {
        if (!commenting.canComment) {
          askAgent(body);
          return;
        }
        commenting.onComment({
          path,
          oldPath: previousPathOf(file, path),
          position: draft.position,
          startPosition: draft.startPosition,
          body,
        });
        onClose();
      }}
    />
  );
}
