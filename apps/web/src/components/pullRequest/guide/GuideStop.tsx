import type { FileDiffContentsLoader, FileDiffMetadata } from "@pierre/diffs";
import type { PullRequestReviewGuideStop } from "@t3tools/contracts/pullRequestReviewGuide";
import {
  ArrowRightIcon,
  ChevronRightIcon,
  EyeIcon,
  FileIcon,
  MessageCircleQuestionIcon,
  MessageSquareIcon,
} from "lucide-react";
import { T, useGT, useMessages, Var } from "gt-react";

import { getDiffLineStat } from "~/lib/diffRendering";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";

import { DiffWorkerPoolProvider } from "../../DiffWorkerPoolProvider";
import { Alert, AlertDescription, AlertTitle } from "../../ui/alert";
import { Button } from "../../ui/button";
import { TooltipPath } from "../../ui/tooltip";
import { PullRequestDiffStat } from "../pullRequestPresentation";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../../ui/collapsible";
import { ATTENTION_LABELS } from "./attentionLabels";
import { GuideExcerpt, type ExcerptCommenting } from "./GuideExcerpt";
import { GuideFileDiff } from "./GuideFileDiff";
import { GuideNotes } from "./GuideNotes";
import { GuideProse } from "./GuideProse";
import { letterStopNotes } from "@t3tools/client-runtime/review-guide-tour";

export function GuideStop({
  stop,
  neededBy,
  nextTitle,
  files,
  loadDiffFiles,
  diffLoading,
  commenting,
  onNext,
  onOpenStop,
  onAsk,
  onFinish,
  onOpenFile,
}: {
  stop: PullRequestReviewGuideStop;
  neededBy: ReadonlyArray<number>;
  nextTitle: string | null;
  files: ReadonlyMap<string, FileDiffMetadata>;
  loadDiffFiles: FileDiffContentsLoader;
  diffLoading: boolean;
  commenting: ExcerptCommenting | null;
  onNext: () => void;
  onOpenStop: (stopNumber: number) => void;
  onAsk: ((question: string) => void) | null;
  onFinish: (() => void) | null;
  onOpenFile: (path: string) => void;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const { lettered, byExcerpt } = letterStopNotes(stop);
  const excerptPaths = new Set(stop.excerpts.map((excerpt) => excerpt.path));
  const otherFiles = stop.files.filter((file) => !excerptPaths.has(file.path));

  const hasNotes = lettered.length > 0;

  return (
    <div
      className={cn("grid gap-8", hasNotes && "@min-[90rem]/guide:grid-cols-[minmax(0,1fr)_20rem]")}
    >
      <article className="flex min-w-0 flex-col gap-5">
        <div className="flex max-w-[60rem] flex-col gap-2">
          <h2 className="text-lg font-semibold text-foreground">{stop.title}</h2>
          {stop.summary.trim() !== "" ? (
            <div className="text-sm text-muted-foreground">
              <GuideProse text={stop.summary} />
            </div>
          ) : null}
          <StopOrder stop={stop} neededBy={neededBy} onOpenStop={onOpenStop} />
        </div>

        {stop.attention !== null ? (
          <Alert controlAlignment="first-line">
            <EyeIcon />
            <AlertTitle>{resolve(ATTENTION_LABELS[stop.attention.kind])}</AlertTitle>
            <AlertDescription>
              <div>
                <GuideProse text={stop.attention.note} />
              </div>
            </AlertDescription>
          </Alert>
        ) : null}

        {stop.excerpts.length > 0 ? (
          <div className="flex min-w-0 flex-col gap-4">
            <DiffWorkerPoolProvider>
              {stop.excerpts.map((excerpt, excerptIndex) => (
                <GuideExcerpt
                  key={`${excerpt.path}:${excerpt.side}:${excerpt.start}-${excerpt.end}`}
                  excerpt={excerpt}
                  file={files.get(excerpt.path) ?? null}
                  loading={diffLoading}
                  notes={byExcerpt[excerptIndex] ?? []}
                  commenting={commenting}
                  loadDiffFiles={loadDiffFiles}
                  onOpenFile={onOpenFile}
                />
              ))}
            </DiffWorkerPoolProvider>
          </div>
        ) : null}
        <GuideNotes notes={lettered} className="@min-[90rem]/guide:hidden" />

        {otherFiles.length > 0 ? (
          <section className="flex flex-col gap-1.5">
            <h3 className="text-xs font-medium text-muted-foreground">
              {stop.excerpts.length > 0 ? gt`Also in this stop` : gt`Files in this stop`}
            </h3>
            <DiffWorkerPoolProvider>
              <ul className="flex flex-col overflow-hidden rounded-lg border border-border/60">
                {otherFiles.map((file) => {
                  const diff = files.get(file.path);
                  const stat = diff === undefined ? null : getDiffLineStat([diff]);
                  return (
                    <li key={file.path} className="border-border/60 not-first:border-t">
                      <Collapsible>
                        <CollapsibleTrigger className="group flex w-full min-w-0 items-center gap-2 data-panel-open:flex-wrap px-3 py-2 text-left text-xs outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
                          <ChevronRightIcon
                            aria-hidden
                            className="size-3.5 shrink-0 text-muted-foreground group-data-panel-open:rotate-90"
                          />
                          <FileIcon
                            aria-hidden
                            className="size-3.5 shrink-0 text-muted-foreground"
                          />
                          <span className="min-w-0 truncate font-mono text-foreground group-data-panel-open:sr-only">
                            {file.path}
                          </span>
                          <span
                            aria-hidden
                            className="hidden min-w-0 flex-1 font-mono text-foreground group-data-panel-open:block"
                          >
                            <TooltipPath>{file.path}</TooltipPath>
                          </span>
                          {file.note !== undefined && file.note.trim() !== "" ? (
                            <span
                              dir={textDirection(file.note)}
                              className="ml-auto min-w-0 truncate text-muted-foreground group-data-panel-open:order-last group-data-panel-open:basis-full group-data-panel-open:pl-11 group-data-panel-open:whitespace-normal group-data-panel-open:wrap-anywhere @max-[30rem]/guide:not-group-data-panel-open:hidden"
                            >
                              <GuideProse text={file.note} plain />
                            </span>
                          ) : null}
                          {stat !== null ? (
                            <PullRequestDiffStat
                              additions={stat.additions}
                              deletions={stat.deletions}
                              className="shrink-0 font-mono"
                            />
                          ) : null}
                        </CollapsibleTrigger>
                        <CollapsiblePanel animate={false}>
                          {diff !== undefined ? (
                            <GuideFileDiff
                              path={file.path}
                              file={diff}
                              commenting={commenting}
                              loadDiffFiles={loadDiffFiles}
                            />
                          ) : (
                            <p className="px-3 py-2 text-xs text-muted-foreground">
                              {diffLoading
                                ? gt`Loading the diff...`
                                : gt`This file is not in the loaded diff.`}
                            </p>
                          )}
                        </CollapsiblePanel>
                      </Collapsible>
                    </li>
                  );
                })}
              </ul>
            </DiffWorkerPoolProvider>
          </section>
        ) : null}

        {stop.questions.length > 0 || onAsk !== null ? (
          <section className="flex flex-col gap-1.5">
            {stop.questions.length > 0 ? (
              <h3 className="text-xs font-medium text-muted-foreground">
                <T>Questions to consider</T>
              </h3>
            ) : null}
            <div className="flex flex-col items-start gap-1.5">
              {stop.questions.map((question) =>
                onAsk === null ? (
                  <div key={question} className="text-sm text-foreground">
                    <GuideProse text={question} />
                  </div>
                ) : (
                  <button
                    key={question}
                    type="button"
                    onClick={() => onAsk(question)}
                    className="flex min-w-0 items-start gap-2 rounded-lg border border-border/60 px-3 py-1.5 text-left text-sm text-foreground outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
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
              {onAsk !== null ? (
                <Button size="sm" variant="ghost-muted" onClick={() => onAsk("")}>
                  <MessageCircleQuestionIcon aria-hidden />
                  <T>Ask about this stop</T>
                </Button>
              ) : null}
            </div>
          </section>
        ) : null}

        <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-border/60 pt-4">
          {nextTitle !== null ? (
            <Button size="multiline" className="max-w-full" onClick={onNext}>
              <span className="min-w-0 break-words">
                <T>
                  Next: <Var>{nextTitle}</Var>
                </T>
              </span>
              <ArrowRightIcon aria-hidden />
            </Button>
          ) : onFinish !== null ? (
            <Button onClick={onFinish}>
              <MessageSquareIcon aria-hidden />
              <T>Finish review</T>
            </Button>
          ) : null}
        </footer>
      </article>
      {hasNotes ? (
        <aside className="hidden @min-[90rem]/guide:block @min-[90rem]/guide:sticky @min-[90rem]/guide:top-4 @min-[90rem]/guide:self-start">
          <GuideNotes notes={lettered} />
        </aside>
      ) : null}
    </div>
  );
}

function StopOrder({
  stop,
  neededBy,
  onOpenStop,
}: {
  stop: PullRequestReviewGuideStop;
  neededBy: ReadonlyArray<number>;
  onOpenStop: (stopNumber: number) => void;
}) {
  const gt = useGT();
  const buildsOn = stop.buildsOn ?? [];
  if (stop.why === undefined && buildsOn.length === 0 && neededBy.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5 text-xs text-muted-foreground">
      {stop.why === undefined ? null : (
        <p dir="auto">
          <T>
            <span className="font-medium text-foreground">Why here:</span>{" "}
            <Var>
              <GuideProse text={stop.why} plain />
            </Var>
          </T>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <StopLinks label={gt`Builds on`} numbers={buildsOn} onOpenStop={onOpenStop} />
        <StopLinks label={gt`Needed by`} numbers={neededBy} onOpenStop={onOpenStop} />
      </div>
    </div>
  );
}

function StopLinks({
  label,
  numbers,
  onOpenStop,
}: {
  label: string;
  numbers: ReadonlyArray<number>;
  onOpenStop: (stopNumber: number) => void;
}) {
  const gt = useGT();
  if (numbers.length === 0) return null;
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1">
      <span>{label}</span>
      {numbers.map((number) => (
        <Button key={number} size="xs-pill" variant="outline" onClick={() => onOpenStop(number)}>
          {gt`Stop ${{ number }}`}
        </Button>
      ))}
    </div>
  );
}
