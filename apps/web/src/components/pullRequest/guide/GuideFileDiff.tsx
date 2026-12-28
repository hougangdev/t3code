import { useMessages } from "gt-react";
import {
  cloneFileDiffMetadata,
  type DiffLineAnnotation,
  type FileDiffContentsLoader,
  type FileDiffMetadata,
  type SelectedLineRange,
} from "@pierre/diffs";
import { FileDiff } from "@pierre/diffs/react";

import { useRenderedAppearance } from "~/hooks/useTheme";
import { useDiffThemeName } from "~/lib/diffRendering";
import { PREFERRED_HIGHLIGHTER } from "~/lib/syntaxHighlighting";

import { DIFF_VIEW_UNSAFE_CSS } from "../../diffs/StyledDiffCodeView";
import {
  explainUnanchoredReviewSelection,
  getReviewPositionAnchor,
  PendingReviewCommentCard,
  toViewerSide,
} from "../PullRequestReviewAnnotation";
import type { PendingReviewComment } from "../pullRequestReviewStore";
import {
  commentDraftFor,
  GuideCommentDraft,
  type CommentDraft,
  type GuideCommenting,
} from "./GuideCommentDraft";

interface FileAnnotation {
  readonly pending: ReadonlyArray<PendingReviewComment>;
  readonly draft: boolean;
}

export function GuideFileDiff({
  path,
  file,
  commenting,
  draft,
  onDraftChange,
  highlighted,
  sideBySide,
  loadDiffFiles,
  onRendered,
}: {
  path: string;
  file: FileDiffMetadata;
  commenting: GuideCommenting | null;
  draft: CommentDraft | null;
  onDraftChange: (path: string, draft: CommentDraft | null) => void;
  highlighted: SelectedLineRange | null;
  sideBySide: boolean;
  loadDiffFiles: FileDiffContentsLoader;
  onRendered: () => void;
}) {
  const m = useMessages();
  const resolvedTheme = useRenderedAppearance();
  const diffThemeName = useDiffThemeName(resolvedTheme);
  const expandable = cloneFileDiffMetadata(file);

  const annotations = (() => {
    const groups = new Map<string, DiffLineAnnotation<FileAnnotation>>();
    const update = (
      side: "additions" | "deletions",
      line: number,
      change: (metadata: FileAnnotation) => FileAnnotation,
    ) => {
      const key = `${side}:${line}`;
      const group = groups.get(key) ?? {
        side,
        lineNumber: line,
        metadata: { pending: [], draft: false },
      };
      groups.set(key, { ...group, metadata: change(group.metadata) });
    };
    for (const comment of commenting?.pending ?? []) {
      if (comment.path !== path) continue;
      const anchor = getReviewPositionAnchor(comment.position);
      update(toViewerSide(anchor.side), anchor.line, (metadata) => ({
        ...metadata,
        pending: [...metadata.pending, comment],
      }));
    }
    if (draft !== null) {
      const anchor = getReviewPositionAnchor(draft.position);
      update(toViewerSide(anchor.side), anchor.line, (metadata) => ({ ...metadata, draft: true }));
    }
    return [...groups.values()];
  })();

  const beginComment = (range: SelectedLineRange | null, explainInvalidSelection = false) => {
    const next = commentDraftFor(file, range, commenting);
    if (next !== null) onDraftChange(path, next);
    else if (explainInvalidSelection && range !== null) explainUnanchoredReviewSelection(m);
  };
  const interactive = commenting !== null && draft === null;

  const options = {
    diffStyle: sideBySide ? ("split" as const) : ("unified" as const),
    lineDiffType: "none" as const,
    overflow: "scroll" as const,
    disableFileHeader: true,
    theme: diffThemeName,
    themeType: resolvedTheme,
    preferredHighlighter: PREFERRED_HIGHLIGHTER,
    unsafeCSS: DIFF_VIEW_UNSAFE_CSS,
    enableGutterUtility: interactive,
    enableLineSelection: interactive,
    onGutterUtilityClick: (range: SelectedLineRange | null) => beginComment(range),
    onLineSelectionEnd: (range: SelectedLineRange | null) =>
      beginComment(range ?? highlighted, true),
    loadDiffFiles,
    onPostRender: onRendered,
  };
  return (
    <div className="border-b border-border/60">
      <FileDiff<FileAnnotation>
        fileDiff={expandable}
        options={options}
        lineAnnotations={annotations}
        selectedLines={draft?.range ?? highlighted}
        renderAnnotation={(annotation) => (
          <div className="font-sans">
            {annotation.metadata.pending.map((comment) => (
              <PendingReviewCommentCard
                key={comment.id}
                comment={comment}
                onRemove={() => commenting?.onRemove(comment.id)}
              />
            ))}
            {annotation.metadata.draft && draft !== null && commenting !== null ? (
              <GuideCommentDraft
                path={path}
                file={file}
                draft={draft}
                commenting={commenting}
                onClose={() => onDraftChange(path, null)}
              />
            ) : null}
          </div>
        )}
      />
    </div>
  );
}
