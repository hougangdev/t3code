import type { FileDiffContentsLoader, FileDiffMetadata, SelectedLineRange } from "@pierre/diffs";
import type { PullRequestReviewGuideFileReview } from "@t3tools/contracts/pullRequestReviewGuide";
import { fileReviewScore } from "@t3tools/client-runtime/review-guide-files";
import { T, useGT } from "gt-react";
import { ArrowUpRightIcon, CheckIcon, ChevronRightIcon } from "lucide-react";
import type { Ref } from "react";

import { useRenderedAppearance } from "~/hooks/useTheme";
import { getDiffLineStat } from "~/lib/diffRendering";
import { cn } from "~/lib/utils";

import { PierreEntryIcon } from "../../chat/PierreEntryIcon";
import { DiffFilePathCopyButton } from "../../DiffFilePathCopyButton";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../ui/tooltip";
import { PullRequestDiffStat } from "../pullRequestPresentation";
import type { CommentDraft, GuideCommenting } from "./GuideCommentDraft";
import { GuideFileDiff } from "./GuideFileDiff";
import { GuideFileReasons } from "./GuideFileReasons";
import { GuideFileScore } from "./GuideFileScore";
import { GuideProse } from "./GuideProse";

export function GuideLayerFile({
  ref,
  path,
  note,
  review,
  onShowLine,
  onAsk,
  file,
  loading,
  open,
  onOpenChange,
  viewed,
  onViewedChange,
  commenting,
  draft,
  onDraftChange,
  highlighted,
  sideBySide,
  loadDiffFiles,
  onRendered,
  onOpenFile,
}: {
  ref: Ref<HTMLElement>;
  path: string;
  note: string;
  review: PullRequestReviewGuideFileReview | null;
  onShowLine: (line: number) => void;
  onAsk: ((question: string) => void) | null;
  file: FileDiffMetadata | null;
  loading: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  viewed: boolean;
  onViewedChange: ((viewed: boolean) => void) | null;
  commenting: GuideCommenting | null;
  draft: CommentDraft | null;
  onDraftChange: (path: string, draft: CommentDraft | null) => void;
  highlighted: SelectedLineRange | null;
  sideBySide: boolean;
  loadDiffFiles: FileDiffContentsLoader;
  onRendered: () => void;
  onOpenFile: () => void;
}) {
  const gt = useGT();
  const theme = useRenderedAppearance();
  const stat = file === null ? null : getDiffLineStat([file]);
  return (
    <section ref={ref} aria-label={path} className="min-w-0">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-border/60 bg-background px-3 py-2 text-xs">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => onOpenChange(!open)}
          className="flex min-w-0 items-center gap-2 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <ChevronRightIcon
            aria-hidden
            className={cn("size-3.5 shrink-0 text-muted-foreground", open && "rotate-90")}
          />
          <PierreEntryIcon pathValue={path} kind="file" theme={theme} className="size-3.5" />
          <Tooltip>
            <TooltipTrigger
              render={
                <span
                  dir="ltr"
                  className={cn("min-w-0 truncate font-mono", viewed && "text-muted-foreground")}
                />
              }
            >
              {path}
            </TooltipTrigger>
            <TooltipPopup variant="path">{path}</TooltipPopup>
          </Tooltip>
        </button>
        {review === null ? null : <GuideFileScore score={fileReviewScore(review)} />}
        <DiffFilePathCopyButton filePath={path} workspaceRoot={undefined} />
        {file?.type === "new" ? (
          <Badge size="sm" variant="success">
            <T context="file added by a pull request">New</T>
          </Badge>
        ) : file?.type === "deleted" ? (
          <Badge size="sm" variant="error">
            <T context="file deleted by a pull request">Deleted</T>
          </Badge>
        ) : null}
        <span className="ml-auto flex shrink-0 items-center gap-2">
          {stat === null ? null : (
            <PullRequestDiffStat
              additions={stat.additions}
              deletions={stat.deletions}
              className="font-mono"
            />
          )}
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt`Open ${{ path }} in Code`}
            onClick={onOpenFile}
          >
            <ArrowUpRightIcon aria-hidden />
          </Button>
          {onViewedChange === null ? null : (
            <Button
              size="xs"
              variant="outline"
              aria-pressed={viewed}
              onClick={() => onViewedChange(!viewed)}
            >
              <CheckIcon aria-hidden className={cn(viewed ? "text-success" : "opacity-50")} />
              <span className="@max-[40rem]/guide:sr-only">
                {viewed ? gt({ context: "file marked as viewed" })`Viewed` : gt`Mark viewed`}
              </span>
            </Button>
          )}
        </span>
      </header>
      {open ? (
        <>
          {review === null ? null : (
            <div className="border-b border-border/60 px-3 py-2.5">
              <GuideFileReasons review={review} onShowLine={onShowLine} onAsk={onAsk} />
            </div>
          )}
          {note.trim() === "" || review?.change.trim() ? null : (
            <div
              dir="auto"
              className="border-b border-border/60 px-3 py-2 text-xs text-muted-foreground"
            >
              <GuideProse text={note} />
            </div>
          )}
          {file === null ? (
            <p className="border-b border-border/60 px-3 py-2 text-xs text-muted-foreground">
              {loading ? gt`Loading the diff...` : gt`This file is not in the loaded diff.`}
            </p>
          ) : (
            <GuideFileDiff
              path={path}
              file={file}
              commenting={commenting}
              draft={draft}
              onDraftChange={onDraftChange}
              highlighted={highlighted}
              sideBySide={sideBySide}
              loadDiffFiles={loadDiffFiles}
              onRendered={onRendered}
            />
          )}
        </>
      ) : null}
    </section>
  );
}
