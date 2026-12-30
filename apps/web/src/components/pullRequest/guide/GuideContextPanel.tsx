import {
  PullRequestReviewGuideComplexity,
  type PullRequestReviewGuideStop,
} from "@t3tools/contracts/pullRequestReviewGuide";
import { msg, part, plural, T, useGT, useMessages } from "gt-react";
import {
  ChevronRightIcon,
  ChevronsDownUpIcon,
  ChevronsUpDownIcon,
  FocusIcon,
  ImagesIcon,
  MessageCircleQuestionIcon,
  MessageSquareIcon,
} from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { basenameOfPath } from "~/pierre-icons";

import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../../ui/collapsible";
import { Toggle } from "../../ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "../../ui/toggle-group";
import { getReviewPositionAnchor, PendingReviewCommentCard } from "../PullRequestReviewAnnotation";
import type { PendingReviewComment } from "../pullRequestReviewStore";
import { lineRangeLabel, type LayerLines, type LayerSummary } from "./GuideLayer.logic";
import { GuideProse } from "./GuideProse";

const COMPLEXITIES = {
  high: { label: msg("High complexity"), color: "text-destructive", chevrons: 3 },
  medium: { label: msg("Medium complexity"), color: "text-warning", chevrons: 2 },
  low: { label: msg("Low complexity"), color: "text-muted-foreground", chevrons: 1 },
} as const satisfies Record<PullRequestReviewGuideComplexity, unknown>;

const COMPLEXITY_LEVELS = PullRequestReviewGuideComplexity.literals;

type ContextTab = "summaries" | "comments";

function ComplexityIcon({ level }: { level: PullRequestReviewGuideComplexity }) {
  const { color, chevrons } = COMPLEXITIES[level];
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("size-3.5 shrink-0", color)}
    >
      {Array.from({ length: chevrons }, (_, index) => {
        const tip = 6 - (chevrons - 1) * 2 + index * 4;
        return <path key={index} d={`M 4 ${tip + 4} L 8 ${tip} L 12 ${tip + 4}`} />;
      })}
    </svg>
  );
}

export function GuideContextPanel({
  stop,
  summaries,
  comments,
  isSummaryOpen,
  onSummaryOpenChange,
  onAllSummariesOpenChange,
  activeKey,
  followCode,
  onFollowCodeChange,
  onShowLines,
  onComment,
  onRemoveComment,
  visualChangeCount,
  onOpenVisualChanges,
  onAsk,
}: {
  stop: PullRequestReviewGuideStop;
  summaries: ReadonlyArray<LayerSummary>;
  comments: ReadonlyArray<PendingReviewComment>;
  isSummaryOpen: (summary: LayerSummary) => boolean;
  onSummaryOpenChange: (summary: LayerSummary, open: boolean) => void;
  onAllSummariesOpenChange: (open: boolean) => void;
  activeKey: string | null;
  followCode: boolean;
  onFollowCodeChange: (follow: boolean) => void;
  onShowLines: (lines: LayerLines) => void;
  onComment: ((summary: LayerSummary) => void) | null;
  onRemoveComment: (commentId: string) => void;
  visualChangeCount: number;
  onOpenVisualChanges: () => void;
  onAsk: ((question: string, lines?: LayerSummary) => void) | null;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const [tab, setTab] = useState<ContextTab>("summaries");
  const [levels, setLevels] =
    useState<ReadonlyArray<PullRequestReviewGuideComplexity>>(COMPLEXITY_LEVELS);
  const hasComplexity = summaries.some((summary) => summary.complexity !== null);
  const shown = summaries.filter(
    (summary) => summary.complexity === null || levels.includes(summary.complexity),
  );
  const allOpen = shown.length > 0 && shown.every(isSummaryOpen);

  return (
    <>
      <div className="flex flex-col gap-2 border-b border-border/60 p-3">
        <div className="flex items-center gap-2">
          <ToggleGroup
            aria-label={gt`Layer context`}
            className="min-w-0 flex-1 *:flex-1"
            value={[tab]}
            onValueChange={([next]) => {
              if (next !== undefined) setTab(next as ContextTab);
            }}
          >
            <ToggleGroupItem value="summaries">
              {gt`Summaries ${{ count: summaries.length }}`}
            </ToggleGroupItem>
            <ToggleGroupItem value="comments">
              {gt`Comments ${{ count: comments.length }}`}
            </ToggleGroupItem>
          </ToggleGroup>
          <Toggle
            size="compact"
            variant="ghost"
            pressed={followCode}
            onPressedChange={onFollowCodeChange}
            aria-label={gt`Follow the code`}
            title={gt`Follow the code: open the summary for the lines on screen`}
            className="shrink-0 @max-[72rem]/guide:hidden"
          >
            <FocusIcon aria-hidden className={cn(followCode && "text-info-foreground")} />
          </Toggle>
        </div>
        {tab === "summaries" && summaries.length > 0 ? (
          <div className="flex items-center gap-1">
            {hasComplexity ? (
              <span className="mr-auto text-xs font-medium text-foreground">
                <T>Complexity</T>
              </span>
            ) : null}
            <Button
              size="icon-xs"
              variant="ghost-muted"
              className={cn(!hasComplexity && "ml-auto")}
              aria-label={allOpen ? gt`Collapse all summaries` : gt`Expand all summaries`}
              onClick={() => onAllSummariesOpenChange(!allOpen)}
            >
              {allOpen ? <ChevronsDownUpIcon aria-hidden /> : <ChevronsUpDownIcon aria-hidden />}
            </Button>
            {hasComplexity ? (
              <ToggleGroup
                multiple
                aria-label={gt`Show summaries by complexity`}
                value={levels}
                onValueChange={(next) => setLevels(next as PullRequestReviewGuideComplexity[])}
              >
                {COMPLEXITY_LEVELS.map((level) => (
                  <ToggleGroupItem
                    key={level}
                    value={level}
                    aria-label={resolve(COMPLEXITIES[level].label)}
                  >
                    <span className={cn(!levels.includes(level) && "opacity-50")}>
                      <ComplexityIcon level={level} />
                    </span>
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="flex flex-col gap-2 p-3">
        {tab === "comments" ? (
          comments.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              <T>No comments on this layer yet. Select lines in the diff to write one.</T>
            </p>
          ) : (
            comments.map((comment) => {
              const anchor = getReviewPositionAnchor(comment.position);
              return (
                <div key={comment.id} className="flex min-w-0 flex-col items-start gap-1">
                  <Button
                    size="xs"
                    variant="ghost-muted"
                    className="max-w-full"
                    onClick={() =>
                      onShowLines({
                        path: comment.path,
                        side: anchor.side === "left" ? "old" : "new",
                        start: anchor.line,
                        end: anchor.line,
                      })
                    }
                  >
                    <span className="min-w-0 truncate font-mono">
                      {basenameOfPath(comment.path)}:{anchor.line}
                    </span>
                  </Button>
                  <div className="w-full">
                    <PendingReviewCommentCard
                      comment={comment}
                      onRemove={() => onRemoveComment(comment.id)}
                    />
                  </div>
                </div>
              );
            })
          )
        ) : (
          <>
            {shown.map((summary) => (
              <SummaryCard
                key={summary.key}
                summary={summary}
                open={isSummaryOpen(summary)}
                active={summary.key === activeKey}
                onOpenChange={(open) => onSummaryOpenChange(summary, open)}
                onShowLines={() => onShowLines(summary)}
                onComment={onComment === null ? null : () => onComment(summary)}
                onAsk={onAsk === null ? null : () => onAsk("", summary)}
              />
            ))}
            {shown.length < summaries.length ? (
              <p className="text-xs text-muted-foreground tabular-nums">
                {gt`${{ hidden: summaries.length - shown.length }} hidden by the complexity filter`}
              </p>
            ) : null}
            {visualChangeCount === 0 ? null : (
              <div>
                <Button size="xs" variant="outline" onClick={onOpenVisualChanges}>
                  <ImagesIcon aria-hidden />
                  {gt`${plural(
                    { count: visualChangeCount },
                    {
                      one: part`See ${{ count: visualChangeCount }} visual change`,
                      other: part`See ${{ count: visualChangeCount }} visual changes`,
                    },
                  )}`}
                </Button>
              </div>
            )}
            <LayerQuestions questions={stop.questions} onAsk={onAsk} />
          </>
        )}
      </div>
    </>
  );
}

function SummaryCard({
  summary,
  open,
  active,
  onOpenChange,
  onShowLines,
  onComment,
  onAsk,
}: {
  summary: LayerSummary;
  open: boolean;
  active: boolean;
  onOpenChange: (open: boolean) => void;
  onShowLines: () => void;
  onComment: (() => void) | null;
  onAsk: (() => void) | null;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const { complexity } = summary;
  const lines = summary.end - summary.start + 1;
  return (
    <div
      data-summary-key={summary.key}
      className={cn(
        "min-w-0 rounded-lg border bg-card text-card-foreground",
        active ? "border-ring/60" : "border-border/60",
      )}
    >
      <Collapsible open={open} onOpenChange={onOpenChange}>
        <CollapsibleTrigger className="group flex w-full min-w-0 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
          {complexity === null ? null : (
            <>
              <ComplexityIcon level={complexity} />
              <span className="sr-only">{resolve(COMPLEXITIES[complexity].label)}</span>
            </>
          )}
          <span
            dir="auto"
            className="min-w-0 flex-1 truncate font-medium group-data-panel-open:whitespace-normal"
          >
            <GuideProse text={summary.title} plain />
          </span>
          <Badge variant="secondary">
            <span className="font-mono tabular-nums">{lineRangeLabel(summary)}</span>
          </Badge>
          <ChevronRightIcon
            aria-hidden
            className="size-3.5 shrink-0 text-muted-foreground group-data-panel-open:rotate-90"
          />
        </CollapsibleTrigger>
        <CollapsiblePanel animate={false}>
          <div className="flex flex-col gap-2 px-2.5 pb-2.5 text-xs">
            <button
              type="button"
              onClick={onShowLines}
              className="max-w-full self-start truncate rounded-sm font-mono text-2xs text-muted-foreground outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              {gt`${plural({ lines }, { one: part`${{ lines }} line`, other: part`${{ lines }} lines` })}`}
              {" · "}
              {basenameOfPath(summary.path)}
            </button>
            {summary.summary.trim() !== "" ? (
              <div className="text-sm">
                <GuideProse text={summary.summary} />
              </div>
            ) : null}
            {summary.notes.map((note) => (
              <div
                key={`${note.line}:${note.title}`}
                className="flex flex-col gap-0.5 border-s-2 border-border ps-2 text-muted-foreground"
              >
                <p>
                  <span dir="auto" className="font-medium text-foreground">
                    {note.title}
                  </span>{" "}
                  <span className="font-mono text-2xs">{gt`line ${{ line: note.line }}`}</span>
                </p>
                {note.body.trim() !== "" ? <GuideProse text={note.body} /> : null}
              </div>
            ))}
            {onComment === null && onAsk === null ? null : (
              <div className="flex flex-wrap justify-end gap-1.5">
                {onComment === null ? null : (
                  <Button size="xs" variant="outline" onClick={onComment}>
                    <MessageSquareIcon aria-hidden />
                    <T>Comment</T>
                  </Button>
                )}
                {onAsk === null ? null : (
                  <Button size="xs" variant="outline" onClick={onAsk}>
                    <MessageCircleQuestionIcon aria-hidden />
                    <T>Ask an agent</T>
                  </Button>
                )}
              </div>
            )}
          </div>
        </CollapsiblePanel>
      </Collapsible>
    </div>
  );
}

function LayerQuestions({
  questions,
  onAsk,
}: {
  questions: ReadonlyArray<string>;
  onAsk: ((question: string) => void) | null;
}) {
  const gt = useGT();
  if (questions.length === 0 && onAsk === null) return null;
  return (
    <section className="flex flex-col items-start gap-1.5 pt-2">
      {questions.length > 0 ? (
        <h3 className="text-xs font-medium text-muted-foreground">
          <T>Questions to consider</T>
        </h3>
      ) : null}
      {questions.map((question) =>
        onAsk === null ? (
          <div key={question} className="text-xs text-foreground">
            <GuideProse text={question} />
          </div>
        ) : (
          <button
            key={question}
            type="button"
            onClick={() => onAsk(question)}
            className="flex w-full min-w-0 items-start gap-2 rounded-lg border border-border/60 px-2.5 py-1.5 text-left text-xs text-foreground outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <MessageCircleQuestionIcon
              aria-hidden
              className="size-3.5 h-lh shrink-0 text-muted-foreground"
            />
            <span className="sr-only">{gt`Ask an agent: `}</span>
            <span>
              <GuideProse text={question} plain />
            </span>
          </button>
        ),
      )}
      {onAsk === null ? null : (
        <Button size="xs" variant="ghost-muted" onClick={() => onAsk("")}>
          <MessageCircleQuestionIcon aria-hidden />
          <T>Ask about this layer</T>
        </Button>
      )}
    </section>
  );
}
