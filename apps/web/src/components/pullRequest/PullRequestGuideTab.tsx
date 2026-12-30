import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PullRequestRef } from "@t3tools/contracts/pullRequest";
import {
  type PullRequestReviewGuideIncomplete,
  PullRequestReviewGuidePart,
  type PullRequestReviewGuideVisualChanges,
} from "@t3tools/contracts/pullRequestReviewGuide";
import { visualChangesState } from "@t3tools/client-runtime/review-guide-map";
import { reviewGuideState } from "@t3tools/client-runtime/review-guide-tour";
import { Link } from "@tanstack/react-router";
import { msg, part, plural, T, useGT, useMessages } from "gt-react";
import { CheckIcon, TowerControlIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useEffectEvent } from "react";

import type { ShortcutMatchContext } from "~/keybindings";
import { cn } from "~/lib/utils";
import type { ReviewCommentContext } from "~/reviewCommentContext";

import { Alert, AlertAction, AlertDescription } from "../ui/alert";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import type { GuideCommenting } from "./guide/GuideCommentDraft";
import type { GuideChangeSize } from "./guide/GuideOverview";
import { GuideProseContext } from "./guide/GuideProse";
import { GUIDE_VIEW_LABELS } from "./guide/GuideRail";
import { GuideTour } from "./guide/GuideTour";
import { useReviewGuideWriter } from "./guide/useReviewGuideWriter";
import type { GuideQuestionSubject } from "./pullRequestDetail.logic";
import {
  nextPendingReviewCommentId,
  pullRequestReviewKey,
  usePendingReviewComments,
  usePullRequestReviewStore,
} from "./pullRequestReviewStore";
import type { PullRequestCompletionScope } from "./PullRequestMarkdownTextarea";

export function PullRequestGuideTab({
  environmentId,
  reference,
  title,
  workspaceRoot,
  active,
  getShortcutContext,
  changes,
  viewedFiles,
  canComment,
  rangeComments,
  completionScope,
  onAskAboutLines,
  onAskAboutGuide,
  onAskForPictures,
  onFinishReview,
  onOpenFile,
  onTourShown,
}: {
  environmentId: EnvironmentId;
  reference: PullRequestRef;
  title: string | null;
  workspaceRoot: string;
  active: boolean;
  getShortcutContext: () => ShortcutMatchContext;
  changes: GuideChangeSize;
  viewedFiles: boolean;
  canComment: boolean;
  rangeComments: boolean;
  completionScope: PullRequestCompletionScope | null;
  onAskAboutLines: ((comment: ReviewCommentContext, request: string) => void) | null;
  onAskAboutGuide: ((subject: GuideQuestionSubject, question: string) => void) | null;
  onAskForPictures: ((places: PullRequestReviewGuideVisualChanges["places"]) => void) | null;
  onFinishReview: (() => void) | null;
  onOpenFile: (path: string) => void;
  onTourShown?: (() => void) | undefined;
}) {
  const gt = useGT();
  const { query, data, running, canWrite, write } = useReviewGuideWriter({
    environmentId,
    reference,
    title,
  });
  const reviewKey = pullRequestReviewKey(reference);
  const pending = usePendingReviewComments(reference);
  const addComment = usePullRequestReviewStore((store) => store.addComment);
  const removeComment = usePullRequestReviewStore((store) => store.removeComment);
  const commenting: GuideCommenting | null =
    !canComment && onAskAboutLines === null
      ? null
      : {
          canComment,
          rangeComments,
          completionScope,
          pending,
          onComment: ({ path, oldPath, position, startPosition, body }) =>
            addComment(reviewKey, {
              id: nextPendingReviewCommentId(),
              path,
              ...(oldPath === null ? {} : { oldPath }),
              ...(startPosition === undefined ? {} : { startPosition }),
              position,
              body,
            }),
          onRemove: (commentId) => removeComment(reviewKey, commentId),
          onAskAgent: onAskAboutLines,
        };
  const { guide: saved, draft, stale, failure } = reviewGuideState(data);
  const guide = saved ?? (draft === null ? null : { overview: "", ...draft });
  const finishedParts = data?.run?._tag === "Running" ? (data.run.finishedParts ?? []) : [];
  const checking = finishedParts.length === PullRequestReviewGuidePart.literals.length;
  const unfinishedSections = draft?.incomplete?.sections ?? [];
  const staleWarning = gt`This review is from before the latest push, so its line numbers may be off.`;
  const tourShown = active && guide !== null;
  const reportTourShown = useEffectEvent(() => onTourShown?.());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the parent once the loaded guide tour is on screen, which data arrival can cause
  useEffect(() => {
    if (tourShown) reportTourShown();
  }, [tourShown]);
  const guideSettings = {
    to: "/settings/source-control",
    search: { machine: environmentId },
    hash: "review-guides",
    className: "underline underline-offset-2 hover:text-foreground",
  } as const;
  const writeButton = (label: string, size: "sm" | "xs") =>
    canWrite ? (
      <Button size={size} variant="outline" disabled={running} onClick={() => void write()}>
        {running ? <Spinner /> : <TowerControlIcon aria-hidden className="size-3.5" />}
        {running ? gt`Running...` : label}
      </Button>
    ) : null;

  if (guide === null) {
    if (query.isPending && data === null) {
      return (
        <div
          tabIndex={-1}
          data-workspace-focus-default
          className="flex min-h-48 items-center justify-center outline-none"
        >
          <Spinner />
        </div>
      );
    }
    return (
      <div
        tabIndex={-1}
        data-workspace-focus-default
        className="scrollbar-gutter-both flex h-full flex-col items-center justify-center-safe gap-2 overflow-y-auto px-4 py-10 text-center outline-none"
      >
        <p className="text-sm font-medium text-foreground">
          {running
            ? gt`Lighthouse is reading the change`
            : failure === null
              ? gt`No Lighthouse review yet`
              : gt`Lighthouse could not finish`}
        </p>
        <p className="max-w-md text-xs text-muted-foreground">
          {running ? (
            (query.error ??
            gt`Five agents each write one part. You can leave; you will be told when it is ready.`)
          ) : failure === null ? (
            (query.error ??
            gt`An agent reads the change and lays it out for review: what to read in which order, what it could break, and how it changes the architecture.`)
          ) : (
            <T>
              Check the Lighthouse model in{" "}
              <Link {...guideSettings}>Settings → Source control & issues</Link>.
            </T>
          )}
        </p>
        {running ? (
          <RunProgress finishedParts={finishedParts} unfinishedSections={unfinishedSections} />
        ) : (
          writeButton(failure === null ? gt`Run Lighthouse` : gt`Try again`, "sm")
        )}
        {failure === null || running ? null : <FailureDetails detail={failure} />}
      </div>
    );
  }

  const banner =
    stale || failure !== null || running || guide.incomplete !== undefined ? (
      <Alert variant={running ? "info" : "warning"}>
        {running ? <Spinner /> : <TriangleAlertIcon />}
        <AlertDescription>
          {running ? (
            <>
              <p>
                {saved === null
                  ? checking
                    ? gt`Every part is written. Lighthouse is checking what it says against the code, so some details may still change.`
                    : gt`You can start with the parts that are done. The rest appear here as each agent finishes.`
                  : checking
                    ? gt`The new review is written. Lighthouse is checking what it says against the code, then it replaces this one.`
                    : gt`Lighthouse is reading the latest change. You will be told when it is ready.`}
              </p>
              {saved === null && stale ? <p>{staleWarning}</p> : null}
              {checking ? null : (
                <RunProgress
                  finishedParts={finishedParts}
                  unfinishedSections={unfinishedSections}
                />
              )}
            </>
          ) : (
            <>
              {failure !== null ? (
                <>
                  <p>
                    <T>
                      Lighthouse could not finish. Check the Lighthouse model in{" "}
                      <Link {...guideSettings}>Settings → Source control & issues</Link>.
                    </T>
                  </p>
                  {saved === null ? (
                    <p>{gt`You can still read the parts that were done.`}</p>
                  ) : null}
                  <FailureDetails detail={failure} />
                </>
              ) : stale ? (
                <p>{staleWarning}</p>
              ) : null}
              {guide.incomplete === undefined ? null : (
                <IncompleteDetails incomplete={guide.incomplete} />
              )}
            </>
          )}
        </AlertDescription>
        {!running && canWrite ? (
          <AlertAction>{writeButton(gt`Run again`, "xs")}</AlertAction>
        ) : null}
      </Alert>
    ) : null;

  return (
    <GuideProseContext value={{ environmentId, cwd: workspaceRoot }}>
      <GuideTour
        environmentId={environmentId}
        reference={reference}
        guide={guide}
        visualChanges={visualChangesState(
          guide,
          data?.visualCheck ?? null,
          data?.currentHeadSha ?? null,
        )}
        stale={stale}
        changes={changes}
        viewedFiles={viewedFiles}
        banner={banner}
        runAgain={banner === null ? writeButton(gt`Run again`, "xs") : null}
        active={active}
        getShortcutContext={getShortcutContext}
        commenting={commenting}
        onAsk={
          onAskAboutGuide === null
            ? null
            : (index, question, lines) => {
                const stop = guide.stops[index];
                if (stop === undefined) return;
                onAskAboutGuide(
                  {
                    index,
                    title: stop.title,
                    summary: stop.summary,
                    excerpts: lines === undefined ? stop.excerpts : [lines],
                  },
                  question,
                );
              }
        }
        onAskAboutCard={
          onAskAboutGuide === null
            ? null
            : ({ name, summary, citations }) =>
                onAskAboutGuide(
                  {
                    index: null,
                    title: name,
                    summary,
                    excerpts: citations.map((citation) => ({ ...citation, side: "new" as const })),
                  },
                  "",
                )
        }
        onAskForPictures={onAskForPictures}
        onFinish={onFinishReview}
        onOpenFile={onOpenFile}
      />
    </GuideProseContext>
  );
}

const PART_LABELS = {
  layers: msg({ context: "ordered groups of files in a review" })`Layers`,
  "file-reviews": msg("Files to read first"),
  "visual-changes": GUIDE_VIEW_LABELS["visual-changes"].label,
  "blast-radius": GUIDE_VIEW_LABELS["blast-radius"].label,
  architecture: GUIDE_VIEW_LABELS.architecture.label,
};

function RunProgress({
  finishedParts,
  unfinishedSections,
}: {
  finishedParts: ReadonlyArray<PullRequestReviewGuidePart>;
  unfinishedSections: PullRequestReviewGuideIncomplete["sections"];
}) {
  const gt = useGT();
  const resolve = useMessages();
  return (
    <ul
      aria-label={gt`Lighthouse progress`}
      className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground"
    >
      {PullRequestReviewGuidePart.literals.map((part) => {
        const finished = finishedParts.includes(part);
        return (
          <li key={part} className={cn("flex items-center gap-1.5", finished && "text-foreground")}>
            {finished && unfinishedSections.includes(part) ? (
              <TriangleAlertIcon
                aria-label={gt`Not finished`}
                className="size-3.5 text-warning-foreground"
              />
            ) : finished ? (
              <CheckIcon aria-label={gt`Done`} className="size-3.5 text-success-foreground" />
            ) : (
              <Spinner className="size-3.5" />
            )}
            {resolve(PART_LABELS[part])}
          </li>
        );
      })}
    </ul>
  );
}

const INCOMPLETE_SECTION_LABELS = {
  overview: GUIDE_VIEW_LABELS.overview.label,
  layers: msg("The text of one or more layers"),
  "file-reviews": msg("Which files to read closely"),
  "visual-changes": GUIDE_VIEW_LABELS["visual-changes"].label,
  "blast-radius": GUIDE_VIEW_LABELS["blast-radius"].label,
  architecture: GUIDE_VIEW_LABELS.architecture.label,
};

function IncompleteDetails({ incomplete }: { incomplete: PullRequestReviewGuideIncomplete }) {
  const gt = useGT();
  const resolve = useMessages();
  const { sections, unplacedFiles } = incomplete;
  return (
    <>
      <p>
        <T>This review is incomplete. Lighthouse did not finish:</T>
      </p>
      <ul className="list-disc ps-5">
        {sections.map((section) => (
          <li key={section}>{resolve(INCOMPLETE_SECTION_LABELS[section])}</li>
        ))}
        {unplacedFiles === 0 ? null : (
          <li>
            {gt`${plural(
              { count: unplacedFiles },
              {
                one: part`${{ count: unplacedFiles }} changed file, listed under Other files`,
                other: part`${{ count: unplacedFiles }} changed files, listed under Other files`,
              },
            )}`}
          </li>
        )}
      </ul>
    </>
  );
}

function FailureDetails({ detail }: { detail: string }) {
  return (
    <details className="w-full max-w-lg text-xs text-muted-foreground">
      <summary className="cursor-pointer rounded-sm -outline-offset-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
        <T>Technical details</T>
      </summary>
      <pre className="scrollbar-gutter-both mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-muted/40 p-3 text-left font-mono text-xs">
        {detail}
      </pre>
    </details>
  );
}
