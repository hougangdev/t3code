import type {
  PullRequestReviewGuide,
  PullRequestReviewGuideStop,
} from "@t3tools/contracts/pullRequestReviewGuide";
import type { GuideView } from "@t3tools/client-runtime/review-guide-map";
import { T, useGT, useMessages } from "gt-react";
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

import { Button } from "../../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../../ui/collapsible";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../ui/tooltip";
import { PullRequestDiffStat } from "../pullRequestPresentation";
import { GuideProse } from "./GuideProse";
import { GuideReadFirst } from "./GuideReadFirst";
import { ATTENTION_LABELS } from "./attentionLabels";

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
  onOpenFile: (stopIndex: number, path: string, line: number | null) => void;
  onAsk: ((stop: number, question: string) => void) | null;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const { stops } = guide;
  const { additions, deletions, changedFiles } = changes;
  const stopsWithAttention = stops.flatMap((stop, index) =>
    stop.attention === null ? [] : [{ index, title: stop.title, attention: stop.attention }],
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
          <OverviewStat
            Icon={EyeIcon}
            label={gt`Look closely`}
            value={stopsWithAttention.length}
            detail={
              stopsWithAttention.length === 0
                ? gt`Nothing flagged`
                : gt`of ${{ total: stops.length }} layers`
            }
          >
            {stops.map((stop, index) => (
              <span
                // oxlint-disable-next-line react/no-array-index-key -- layers keep their order for the life of a guide
                key={index}
                aria-hidden
                className={cn(
                  "h-1.5 flex-1 rounded-full",
                  stop.attention === null ? "bg-muted" : "bg-warning",
                )}
              />
            ))}
          </OverviewStat>
        </div>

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
                <GuideProse text={guide.overview ?? ""} />
              </div>
            </CollapsiblePanel>
          </Collapsible>
        </div>

        <GuideReadFirst
          guide={guide}
          isFileViewed={isFileViewed}
          onOpenFile={onOpenFile}
          onAsk={onAsk}
        />

        {stopsWithAttention.length > 0 ? (
          <section className="flex flex-col gap-1.5">
            <h3 className="text-xs font-medium text-muted-foreground">
              <T>Look closely</T>
            </h3>
            {stopsWithAttention.map(({ index, title, attention }) => (
              <div
                key={index}
                className="flex items-start gap-3 rounded-lg border border-border/60 border-s-2 border-s-warning px-3 py-2.5 text-sm"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="font-medium">{resolve(ATTENTION_LABELS[attention.kind])}</span>
                  <div className="text-muted-foreground">
                    <GuideProse text={attention.note} />
                  </div>
                  <span dir="auto" className="text-xs text-muted-foreground">
                    {gt`Layer ${{ number: index + 1 }}: ${{ title }}`}
                  </span>
                </div>
                <Button
                  size="xs"
                  variant="outline"
                  aria-label={gt`View layer ${{ number: index + 1 }}`}
                  onClick={() => onOpenView(index)}
                >
                  <T>View layer</T>
                </Button>
              </div>
            ))}
          </section>
        ) : null}

        <OverviewSection title={gt`Reading order`}>{stops.map(renderStop)}</OverviewSection>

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
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-2xl font-semibold text-foreground tabular-nums">{value}</span>
        <span className="text-xs text-muted-foreground tabular-nums">{detail}</span>
      </span>
      <span className="flex gap-1">{children}</span>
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
