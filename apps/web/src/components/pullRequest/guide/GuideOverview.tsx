import type {
  PullRequestReviewGuide,
  PullRequestReviewGuideStop,
} from "@t3tools/contracts/pullRequestReviewGuide";
import { formatDiffCount } from "@t3tools/client-runtime/diff-count";
import { rankedFileGroups, scoreImportance } from "@t3tools/client-runtime/review-guide-files";
import { firstStopShowing, type GuideView } from "@t3tools/client-runtime/review-guide-map";
import { reviewedPaths } from "@t3tools/client-runtime/review-guide-tour";
import { T, useGT } from "gt-react";
import {
  ChevronDownIcon,
  EyeIcon,
  FileIcon,
  LayersIcon,
  MessageCircleQuestionIcon,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";

import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../../ui/collapsible";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../ui/tooltip";
import { PullRequestDiffStat } from "../pullRequestPresentation";
import { IMPORTANCE_STYLES } from "./GuideFileScore";
import { GuideProse } from "./GuideProse";
import { GuideReadFirst } from "./GuideReadFirst";

export interface GuideChangeSize {
  readonly additions: number;
  readonly deletions: number;
  readonly changedFiles: number;
}

export function GuideOverview({
  guide,
  changes,
  seen,
  isFileViewed,
  onOpenView,
  onOpenFile,
  onAsk,
}: {
  guide: PullRequestReviewGuide;
  changes: GuideChangeSize;
  seen: ReadonlySet<number>;
  isFileViewed: (path: string) => boolean;
  onOpenView: (view: GuideView) => void;
  onOpenFile: (stopIndex: number | null, path: string, line: number | null) => void;
  onAsk: ((stop: number, question: string) => void) | null;
}) {
  const gt = useGT();
  const { stops, fileReviews } = guide;
  const { additions, deletions, changedFiles } = changes;
  const overview = (guide.overview ?? "").trim();
  const groups = rankedFileGroups(reviewedPaths(guide), fileReviews);
  const readFirst = groups.flatMap(({ kind, files }) =>
    kind === "close" || kind === "read" ? files : [],
  );
  const viewed = readFirst.filter(({ path }) => isFileViewed(path)).length;
  const readFirstBar = Map.groupBy(
    readFirst.toSorted(
      (left, right) => Number(isFileViewed(right.path)) - Number(isFileViewed(left.path)),
    ),
    ({ path, score }) =>
      isFileViewed(path) ? "bg-success" : IMPORTANCE_STYLES[scoreImportance(score ?? 0)].barColor,
  );
  const questions = stops.flatMap((stop, index) =>
    stop.questions.map((question) => ({ index, question })),
  );

  const renderStop = (stop: PullRequestReviewGuideStop, index: number) => (
    <OverviewRow
      key={index}
      icon={
        <span className="flex h-lh w-3.5 shrink-0 items-center justify-center text-muted-foreground tabular-nums">
          {index + 1}
        </span>
      }
      onClick={() => onOpenView(index)}
    >
      <span dir="auto">{stop.title}</span>
      {stop.why === undefined ? null : (
        <span dir="auto" className="text-xs text-muted-foreground">
          <GuideProse text={stop.why} plain />
        </span>
      )}
    </OverviewRow>
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
      <article className="mx-auto flex max-w-[60rem] flex-col gap-6 p-4 @min-[56rem]/guide:p-6">
        <div className="grid gap-3 @min-[36rem]/guide:grid-cols-3">
          {stops.length === 0 ? null : (
            <OverviewStat
              Icon={LayersIcon}
              label={gt({ context: "ordered groups of files in a review" })`Layers`}
              value={stops.length}
              detail={gt`${{ reviewed: seen.size }} read`}
            >
              {stops.map((stop, index) => (
                // oxlint-disable-next-line react/no-array-index-key -- layers keep their order for the life of a guide
                <Tooltip key={index}>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        aria-label={gt`Open layer ${{ number: index + 1 }}`}
                        onClick={() => onOpenView(index)}
                        className={cn(
                          "h-1.5 flex-1 rounded-full outline-none hover:opacity-70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                          seen.has(index) ? "bg-success" : "bg-info",
                        )}
                      />
                    }
                  />
                  <TooltipPopup>{stop.title}</TooltipPopup>
                </Tooltip>
              ))}
            </OverviewStat>
          )}
          <OverviewStat
            Icon={FileIcon}
            label={gt`Files changed`}
            value={changedFiles}
            detail={<PullRequestDiffStat additions={additions} deletions={deletions} />}
          >
            {additions > 0 ? (
              <span
                aria-hidden
                className="h-1.5 rounded-full bg-diff-addition-foreground"
                style={{ flexGrow: additions }}
              />
            ) : null}
            {deletions > 0 ? (
              <span
                aria-hidden
                className="h-1.5 rounded-full bg-diff-deletion"
                style={{ flexGrow: deletions }}
              />
            ) : null}
          </OverviewStat>
          {fileReviews === undefined ? null : (
            <OverviewStat
              Icon={EyeIcon}
              label={gt`Read first`}
              value={readFirst.length}
              detail={gt`${{ viewed }} viewed`}
            >
              {[...readFirstBar].map(([barColor, files]) => (
                <span
                  key={barColor}
                  aria-hidden
                  className={cn("h-1.5 rounded-full", barColor)}
                  style={{ flexGrow: files.length }}
                />
              ))}
            </OverviewStat>
          )}
        </div>

        {overview === "" ? null : (
          <div className="rounded-lg border border-border/60">
            <Collapsible defaultOpen>
              <CollapsibleTrigger className="group flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-foreground outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
                <T>What changed</T>
                <ChevronDownIcon
                  aria-hidden
                  className="size-3.5 text-muted-foreground group-data-panel-open:rotate-180"
                />
              </CollapsibleTrigger>
              <CollapsiblePanel>
                <div className="border-t border-border/60 p-3 text-sm text-muted-foreground">
                  <GuideProse text={overview} />
                </div>
              </CollapsiblePanel>
            </Collapsible>
          </div>
        )}

        {fileReviews === undefined ? null : (
          <GuideReadFirst
            key={guide.generatedAt}
            readFirst={readFirst}
            groups={groups}
            layerOf={(path) => firstStopShowing(stops, [path])}
            isFileViewed={isFileViewed}
            onOpenFile={onOpenFile}
            onAsk={onAsk}
          />
        )}

        {stops.length === 0 ? null : (
          <OverviewSection title={gt`Reading order`}>{stops.map(renderStop)}</OverviewSection>
        )}

        {questions.length > 0 ? (
          <OverviewSection title={gt`Questions to consider`}>
            {questions.map(({ index, question }) => (
              <OverviewRow
                key={`${index}:${question}`}
                icon={
                  <MessageCircleQuestionIcon
                    aria-hidden
                    className="size-3.5 h-lh shrink-0 text-muted-foreground"
                  />
                }
                onClick={() => (onAsk === null ? onOpenView(index) : onAsk(index, question))}
              >
                {onAsk === null ? null : <span className="sr-only">{gt`Ask an agent: `}</span>}
                <span dir="auto">
                  <GuideProse text={question} plain />
                </span>
              </OverviewRow>
            ))}
          </OverviewSection>
        ) : null}
      </article>
    </div>
  );
}

function OverviewStat({
  Icon,
  label,
  value,
  detail,
  children,
}: {
  Icon: LucideIcon;
  label: string;
  value: number;
  detail: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-border/60 bg-card p-3">
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon aria-hidden className="size-3.5" />
        {label}
      </span>
      <span className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="text-2xl font-semibold text-foreground tabular-nums">
          {formatDiffCount(value)}
        </span>
        <span className="text-xs text-muted-foreground tabular-nums">{detail}</span>
      </span>
      <span className="mt-auto flex gap-1">{children}</span>
    </div>
  );
}

function OverviewSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      <div className="flex flex-col overflow-hidden rounded-lg border border-border/60">
        {children}
      </div>
    </section>
  );
}

function OverviewRow({
  icon,
  onClick,
  children,
}: {
  icon: ReactNode;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full min-w-0 items-start gap-2 border-border/60 px-3 py-2 text-left text-sm text-foreground outline-none not-first:border-t hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      {icon}
      <span className="flex min-w-0 flex-col gap-0.5">{children}</span>
    </button>
  );
}
