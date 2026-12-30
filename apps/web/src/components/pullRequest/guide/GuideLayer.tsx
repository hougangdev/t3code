import type { FileDiffContentsLoader, FileDiffMetadata } from "@pierre/diffs";
import type {
  PullRequestReviewGuideFileReview,
  PullRequestReviewGuideStop,
} from "@t3tools/contracts/pullRequestReviewGuide";
import { stopFilePaths } from "@t3tools/client-runtime/review-guide-tour";
import { T, useGT, useMessages, Var } from "gt-react";
import { ArrowRightIcon, MessageSquareIcon } from "lucide-react";
import { useImperativeHandle, useRef, useState, type Ref, type UIEvent } from "react";

import { getDiffLineStat } from "~/lib/diffRendering";
import { observeResize } from "~/lib/observeResize";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { cn } from "~/lib/utils";

import { DiffWorkerPoolProvider } from "../../DiffWorkerPoolProvider";
import { Button } from "../../ui/button";
import {
  explainUnanchoredReviewSelection,
  getReviewPositionAnchor,
} from "../PullRequestReviewAnnotation";
import type { PullRequestFilesViewedView } from "../usePullRequestFilesViewed";
import { commentDraftFor, type CommentDraft, type GuideCommenting } from "./GuideCommentDraft";
import { GuideContextPanel } from "./GuideContextPanel";
import {
  findLineRow,
  layerSummaries,
  selectedRange,
  type LayerLines,
  type LayerSummary,
} from "./GuideLayer.logic";
import { GuideLayerFile } from "./GuideLayerFile";
import { GuideProse } from "./GuideProse";

const MAX_CHANGED_LINES_OPEN = 400;
const MIN_SIDE_BY_SIDE_WIDTH = 640;
const LINES_ABOVE_TARGET = 88;
const SETTLE_MS = 1500;

export interface LayerFileTarget {
  readonly path: string;
  readonly line: number | null;
}

export interface GuideLayerHandle {
  readonly showFile: (file: LayerFileTarget) => void;
}

const targetLines = ({ path, line }: LayerFileTarget): LayerLines | null =>
  line === null ? null : { path, side: "new", start: line, end: line };

interface ScrollTarget {
  readonly path: string;
  readonly lines: LayerLines | null;
  readonly until: number;
  readonly keepHeader?: true;
}

const isOwnScroller = (element: HTMLElement) =>
  getComputedStyle(element).overflowY === "auto" && element.scrollHeight > element.clientHeight;

export function GuideLayer({
  ref,
  stop,
  stopNumber,
  stale,
  neededBy,
  nextTitle,
  files,
  loadDiffFiles,
  diffLoading,
  filesViewed,
  commenting,
  fileReviews,
  initialFile,
  sideBySide,
  contextOpen,
  onAllFilesViewed,
  onNext,
  onOpenStop,
  visualChangeCount,
  onOpenVisualChanges,
  onAsk,
  onFinish,
  onOpenFile,
}: {
  ref: Ref<GuideLayerHandle>;
  stop: PullRequestReviewGuideStop;
  stopNumber: number;
  stale: boolean;
  neededBy: ReadonlyArray<number>;
  nextTitle: string | null;
  files: ReadonlyMap<string, FileDiffMetadata>;
  loadDiffFiles: FileDiffContentsLoader;
  diffLoading: boolean;
  filesViewed: PullRequestFilesViewedView;
  commenting: GuideCommenting | null;
  fileReviews: ReadonlyArray<PullRequestReviewGuideFileReview> | undefined;
  initialFile: LayerFileTarget | null;
  sideBySide: boolean;
  contextOpen: boolean;
  onAllFilesViewed: () => void;
  onNext: () => void;
  onOpenStop: (stopNumber: number) => void;
  visualChangeCount: number;
  onOpenVisualChanges: () => void;
  onAsk: ((question: string, lines?: LayerSummary) => void) | null;
  onFinish: (() => void) | null;
  onOpenFile: (path: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const ownerWindow = useOwnerWindow();
  const paths = stopFilePaths(stop);
  const summaries = layerSummaries(stop);
  const fileNotes = new Map(stop.files.map((file) => [file.path, file.note ?? ""]));

  const [fileOpen, setFileOpen] = useState<Readonly<Record<string, boolean>>>(
    initialFile === null ? {} : { [initialFile.path]: true },
  );
  const [drafts, setDrafts] = useState<Readonly<Record<string, CommentDraft | null>>>({});
  const [activeKey, setActiveKey] = useState(summaries[0]?.key ?? null);
  const firstLines = initialFile === null ? (summaries[0] ?? null) : targetLines(initialFile);
  const [highlightedLines, setHighlightedLines] = useState<LayerLines | null>(firstLines);
  const [summaryOpen, setSummaryOpen] = useState<Readonly<Record<string, boolean>>>({});
  const [followCode, setFollowCode] = useState(true);
  const [fitsSideBySide, setFitsSideBySide] = useState<boolean | null>(null);

  const sectionsRef = useRef(new Map<string, HTMLElement>());
  const lineRowsRef = useRef(new Map<string, HTMLElement>());
  const layerRef = useRef<HTMLDivElement>(null);
  const filesRef = useRef<HTMLDivElement>(null);
  const contextRef = useRef<HTMLElement>(null);
  const targetRef = useRef<ScrollTarget | null>(
    initialFile !== null
      ? { path: initialFile.path, lines: firstLines, until: Infinity }
      : firstLines !== null
        ? { path: firstLines.path, lines: firstLines, until: Infinity, keepHeader: true }
        : null,
  );
  const settledTopRef = useRef<number | null>(null);

  const opensByDefault = (path: string) => {
    if (filesViewed.isViewed(path)) return false;
    if (path === paths[0]) return true;
    const file = files.get(path);
    if (file === undefined || !stop.excerpts.some((excerpt) => excerpt.path === path)) return false;
    const { additions, deletions } = getDiffLineStat([file]);
    return additions + deletions <= MAX_CHANGED_LINES_OPEN;
  };

  const lineRow = (lines: LayerLines) => {
    const root = sectionsRef.current.get(lines.path)?.querySelector("diffs-container")?.shadowRoot;
    return root == null ? null : findLineRow(root, lines);
  };
  const scrollToTarget = () => {
    const target = targetRef.current;
    if (target === null) return;
    if (performance.now() > target.until) {
      targetRef.current = null;
      return;
    }
    const element =
      target.lines === null ? sectionsRef.current.get(target.path) : lineRow(target.lines);
    const scrollers = target.keepHeader ? [filesRef.current] : [filesRef.current, layerRef.current];
    const scroller = scrollers.find((candidate) => candidate !== null && isOwnScroller(candidate));
    if (element == null) return;
    if (scroller != null) {
      const above = target.lines === null ? 0 : LINES_ABOVE_TARGET;
      scroller.scrollTop +=
        element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - above;
      settledTopRef.current = scroller.scrollTop;
    }
    targetRef.current = {
      ...target,
      until: Math.min(target.until, performance.now() + SETTLE_MS),
    };
  };
  const onDiffRendered = () => {
    lineRowsRef.current.clear();
    scrollToTarget();
  };
  const scrollTo = (path: string, lines: LayerLines | null) => {
    setFileOpen((current) => ({ ...current, [path]: true }));
    targetRef.current = { path, lines, until: Infinity };
    ownerWindow.requestAnimationFrame(scrollToTarget);
  };
  const showLines = (lines: LayerLines) => {
    setHighlightedLines(lines);
    scrollTo(lines.path, lines);
  };
  const showFile = (file: LayerFileTarget) => {
    const lines = targetLines(file);
    if (lines === null) scrollTo(file.path, null);
    else showLines(lines);
  };
  useImperativeHandle(ref, () => ({ showFile }));

  const isSummaryOpen = ({ key }: LayerSummary) => summaryOpen[key] ?? key === activeKey;
  const activate = (summary: LayerSummary) => {
    setActiveKey(summary.key);
    showLines(summary);
  };

  const keepActiveCardVisible = (key: string) => {
    const context = contextRef.current;
    if (context === null || !isOwnScroller(context)) return;
    const card = [...context.querySelectorAll<HTMLElement>("[data-summary-key]")].find(
      (candidate) => candidate.dataset["summaryKey"] === key,
    );
    card?.scrollIntoView({ block: "nearest" });
  };
  const summaryRow = (summary: LayerSummary) => {
    const row = lineRowsRef.current.get(summary.key) ?? lineRow(summary);
    if (row !== null) lineRowsRef.current.set(summary.key, row);
    return row;
  };
  const isReaderScroll = ({ currentTarget }: UIEvent<HTMLDivElement>) => {
    if (currentTarget.scrollTop === settledTopRef.current) return false;
    settledTopRef.current = null;
    targetRef.current = null;
    return true;
  };
  const onFilesScroll = (event: UIEvent<HTMLDivElement>) => {
    if (!isReaderScroll(event) || !followCode || !contextOpen) return;
    const scroller = event.currentTarget;
    const edge = scroller.getBoundingClientRect();
    const progress =
      scroller.scrollTop / Math.max(scroller.scrollHeight - scroller.clientHeight, 1);
    const readingLine = edge.top + LINES_ABOVE_TARGET + progress * (edge.height - 160);
    let reading: { readonly key: string; readonly top: number } | null = null;
    for (const summary of summaries) {
      const top = summaryRow(summary)?.getBoundingClientRect().top;
      if (top === undefined || top > readingLine) continue;
      if (reading === null || top > reading.top) reading = { key: summary.key, top };
    }
    if (reading === null || reading.key === activeKey) return;
    const { key } = reading;
    setActiveKey(key);
    setHighlightedLines(null);
    ownerWindow.requestAnimationFrame(() => keepActiveCardVisible(key));
  };

  const startComment = (summary: LayerSummary) => {
    const openDraft = drafts[summary.path] ?? null;
    if (openDraft !== null) {
      const { line, side } = getReviewPositionAnchor(openDraft.position);
      scrollTo(summary.path, {
        path: summary.path,
        side: side === "left" ? "old" : "new",
        start: line,
        end: line,
      });
      return;
    }
    const file = files.get(summary.path);
    const draft =
      file === undefined ? null : commentDraftFor(file, selectedRange(summary), commenting);
    if (draft === null) {
      explainUnanchoredReviewSelection(m);
      return;
    }
    setDraft(summary.path, draft);
    setActiveKey(summary.key);
    scrollTo(summary.path, { ...summary, start: summary.end });
  };
  const setDraft = (path: string, draft: CommentDraft | null) =>
    setDrafts((current) => ({ ...current, [path]: draft }));
  const setViewed = (path: string, viewed: boolean) => {
    filesViewed.setViewed(path, viewed, files.get(path)?.newObjectId);
    setFileOpen((current) => ({ ...current, [path]: !viewed }));
    if (viewed && paths.every((other) => other === path || filesViewed.isViewed(other)))
      onAllFilesViewed();
  };

  return (
    <div
      ref={(node) => {
        layerRef.current = node;
        if (node !== null) scrollToTarget();
      }}
      onScroll={(event) => void isReaderScroll(event)}
      className={cn(
        "flex min-h-0 flex-1 flex-col @max-[72rem]/guide:overflow-y-auto @min-[72rem]/guide:grid @min-[72rem]/guide:grid-rows-[auto_minmax(0,1fr)]",
        contextOpen
          ? "@min-[72rem]/guide:grid-cols-[minmax(0,1fr)_20rem]"
          : "@min-[72rem]/guide:grid-cols-[minmax(0,1fr)]",
      )}
    >
      <LayerHeader
        stop={stop}
        stopNumber={stopNumber}
        neededBy={neededBy}
        onOpenStop={onOpenStop}
      />
      <aside
        ref={contextRef}
        aria-label={gt`Layer context`}
        className={cn(
          "min-w-0 shrink-0 border-border/60 @min-[72rem]/guide:col-start-2 @min-[72rem]/guide:row-span-2 @min-[72rem]/guide:row-start-1 @min-[72rem]/guide:overflow-y-auto @min-[72rem]/guide:border-s @max-[72rem]/guide:border-b",
          !contextOpen && "hidden",
        )}
      >
        <GuideContextPanel
          stop={stop}
          summaries={summaries}
          comments={(commenting?.pending ?? []).filter((comment) => paths.includes(comment.path))}
          isSummaryOpen={isSummaryOpen}
          onSummaryOpenChange={(summary, open) => {
            setSummaryOpen((current) => ({ ...current, [summary.key]: open }));
            if (open) activate(summary);
            else setHighlightedLines(null);
          }}
          onAllSummariesOpenChange={(open) =>
            setSummaryOpen(Object.fromEntries(summaries.map(({ key }) => [key, open])))
          }
          activeKey={activeKey}
          followCode={followCode}
          onFollowCodeChange={setFollowCode}
          onShowLines={showLines}
          onComment={commenting?.canComment === true && !stale ? startComment : null}
          onRemoveComment={(commentId) => commenting?.onRemove(commentId)}
          visualChangeCount={visualChangeCount}
          onOpenVisualChanges={onOpenVisualChanges}
          onAsk={onAsk}
        />
      </aside>
      <div
        ref={(node) => {
          filesRef.current = node;
          if (node === null) return;
          return observeResize(node, ([entry]) => {
            if (entry !== undefined) {
              setFitsSideBySide(entry.contentRect.width >= MIN_SIDE_BY_SIDE_WIDTH);
            }
          });
        }}
        onScroll={onFilesScroll}
        className="min-w-0 @min-[72rem]/guide:col-start-1 @min-[72rem]/guide:row-start-2 @min-[72rem]/guide:overflow-y-auto"
      >
        <DiffWorkerPoolProvider>
          {(fitsSideBySide === null ? [] : paths).map((path) => (
            <GuideLayerFile
              key={path}
              ref={(node) => {
                if (node === null) return;
                sectionsRef.current.set(path, node);
                return () => void sectionsRef.current.delete(path);
              }}
              path={path}
              note={fileNotes.get(path) ?? ""}
              review={fileReviews?.find((review) => review.path === path) ?? null}
              onShowLine={(line) => showFile({ path, line })}
              onAsk={onAsk}
              file={files.get(path) ?? null}
              loading={diffLoading}
              open={fileOpen[path] ?? opensByDefault(path)}
              onOpenChange={(open) => setFileOpen((current) => ({ ...current, [path]: open }))}
              viewed={filesViewed.isViewed(path)}
              onViewedChange={filesViewed.enabled ? (viewed) => setViewed(path, viewed) : null}
              commenting={commenting}
              draft={drafts[path] ?? null}
              onDraftChange={setDraft}
              highlighted={highlightedLines?.path === path ? selectedRange(highlightedLines) : null}
              sideBySide={sideBySide && fitsSideBySide === true}
              loadDiffFiles={loadDiffFiles}
              onRendered={onDiffRendered}
              onOpenFile={() => onOpenFile(path)}
            />
          ))}
        </DiffWorkerPoolProvider>
        <footer className="flex flex-wrap items-center justify-end gap-3 p-4">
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
      </div>
    </div>
  );
}

function LayerHeader({
  stop,
  stopNumber,
  neededBy,
  onOpenStop,
}: {
  stop: PullRequestReviewGuideStop;
  stopNumber: number;
  neededBy: ReadonlyArray<number>;
  onOpenStop: (stopNumber: number) => void;
}) {
  const gt = useGT();
  const buildsOn = stop.buildsOn ?? [];
  return (
    <header className="flex shrink-0 flex-col gap-2 border-b border-border/60 bg-muted/30 px-4 py-3">
      <h2 dir="auto" className="text-base font-semibold text-foreground">
        <span className="sr-only">{gt`Layer ${{ number: stopNumber }}: `}</span>
        {stop.title}
      </h2>
      {stop.summary.trim() !== "" ? (
        <div className="max-w-[80ch] text-sm text-muted-foreground">
          <GuideProse text={stop.summary} />
        </div>
      ) : null}
      {buildsOn.length > 0 || neededBy.length > 0 ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
          <LayerLinks label={gt`Depends on`} numbers={buildsOn} onOpenStop={onOpenStop} />
          <LayerLinks label={gt`Needed by`} numbers={neededBy} onOpenStop={onOpenStop} />
        </div>
      ) : null}
    </header>
  );
}

function LayerLinks({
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
          {gt`Layer ${{ number }}`}
        </Button>
      ))}
    </div>
  );
}
