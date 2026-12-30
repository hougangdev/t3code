import type {
  PullRequestReviewGuide,
  PullRequestReviewGuideStop,
} from "@t3tools/contracts/pullRequestReviewGuide";
import { highestFileScore } from "@t3tools/client-runtime/review-guide-files";
import {
  guideViews,
  type GuideView,
  type VisualChangesState,
} from "@t3tools/client-runtime/review-guide-map";
import {
  reviewedPaths,
  stopFilePaths,
  stopSubline,
} from "@t3tools/client-runtime/review-guide-tour";
import { msg, T, useGT, useMessages } from "gt-react";
import {
  ArrowRightIcon,
  CheckIcon,
  FileIcon,
  ImagesIcon,
  LayersIcon,
  LayoutListIcon,
  NetworkIcon,
  RadarIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "~/lib/utils";

import { Badge } from "../../ui/badge";
import { PreviewCard, PreviewCardPopup, PreviewCardTrigger } from "../../ui/preview-card";
import { ToggleGroup, ToggleGroupItem } from "../../ui/toggle-group";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../ui/tooltip";
import { GuideFileList } from "./GuideFileList";
import { GuideFileScore } from "./GuideFileScore";
import { GuideProse } from "./GuideProse";

export const GUIDE_VIEW_LABELS = {
  overview: { label: msg({ context: "review guide view" })`Overview`, Icon: LayoutListIcon },
  "visual-changes": { label: msg("Visual changes"), Icon: ImagesIcon },
  "blast-radius": { label: msg("Blast radius"), Icon: RadarIcon },
  architecture: { label: msg("Architecture impact"), Icon: NetworkIcon },
} as const;

type RailTab = "layers" | "files";

const ROW_CLASS =
  "flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
const ACTIVE_ROW_CLASS =
  "bg-accent text-accent-foreground forced-colors:outline-2 forced-colors:outline-solid forced-colors:-outline-offset-2 forced-colors:focus-visible:outline-4 forced-colors:focus-visible:-outline-offset-4";

export function GuideRail({
  guide,
  visualChanges,
  view,
  seen,
  isFileViewed,
  collapseButton,
  onSelect,
  onSelectFile,
}: {
  guide: PullRequestReviewGuide;
  visualChanges: VisualChangesState;
  view: GuideView;
  seen: ReadonlySet<number>;
  isFileViewed: (path: string) => boolean;
  collapseButton: ReactNode;
  onSelect: (view: GuideView) => void;
  onSelectFile: (stopIndex: number | null, path: string) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const [tab, setTab] = useState<RailTab>("layers");
  const { stops } = guide;
  const firstStop = new Map<string, number>();
  stops.forEach((stop, index) => {
    for (const path of stopFilePaths(stop)) if (!firstStop.has(path)) firstStop.set(path, index);
  });
  const viewsBeforeStops = guideViews(guide, visualChanges._tag).filter(
    (entry) => typeof entry !== "number",
  );
  const rows =
    visualChanges._tag === "NothingToSee"
      ? viewsBeforeStops.toSpliced(
          viewsBeforeStops.includes("overview") ? 1 : 0,
          0,
          "visual-changes",
        )
      : viewsBeforeStops;

  return (
    <nav aria-label={gt`Review tour`} className="flex min-h-0 flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <ToggleGroup
          aria-label={gt`Show layers or files`}
          value={[tab]}
          onValueChange={([next]) => {
            if (next !== undefined) setTab(next as RailTab);
          }}
        >
          <ToggleGroupItem value="layers">
            <LayersIcon aria-hidden className="size-3.5" />
            <T context="ordered groups of files in a review">Layers</T>
          </ToggleGroupItem>
          <ToggleGroupItem value="files">
            <FileIcon aria-hidden className="size-3.5" />
            <T>Files</T>
          </ToggleGroupItem>
        </ToggleGroup>
        {collapseButton}
      </div>
      {tab === "files" ? (
        <GuideFileList
          paths={reviewedPaths(guide)}
          reviews={guide.fileReviews}
          layerOf={(path) => firstStop.get(path) ?? null}
          isFileViewed={isFileViewed}
          onSelectFile={(path) => onSelectFile(firstStop.get(path) ?? null, path)}
        />
      ) : (
        <>
          {rows.length > 0 ? (
            <ul className="flex flex-col gap-0.5 border-b border-border/60 pb-3">
              {rows.map((entry) => {
                if (entry === "visual-changes" && visualChanges._tag === "NothingToSee") {
                  return (
                    <li key={entry}>
                      <NoVisualChangesRow reason={visualChanges.reason} />
                    </li>
                  );
                }
                const { label, Icon } = GUIDE_VIEW_LABELS[entry];
                const active = view === entry;
                return (
                  <li key={entry}>
                    <button
                      type="button"
                      aria-current={active ? "step" : undefined}
                      onClick={() => onSelect(entry)}
                      className={cn(
                        ROW_CLASS,
                        "items-center text-sm",
                        active ? ACTIVE_ROW_CLASS : "text-muted-foreground hover:bg-accent/50",
                      )}
                    >
                      <span className="flex size-5 shrink-0 items-center justify-center">
                        <Icon aria-hidden className="size-3.5" />
                      </span>
                      {messages(label)}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
          <ol className="flex flex-col gap-1">
            {stops.map((stop, index) => (
              // oxlint-disable-next-line react/no-array-index-key -- layers keep their order for the life of a guide
              <li key={index}>
                <RailLayer
                  stop={stop}
                  index={index}
                  stops={stops}
                  score={highestFileScore(stopFilePaths(stop), guide.fileReviews)}
                  active={view === index}
                  seen={seen.has(index)}
                  onSelect={() => onSelect(index)}
                />
              </li>
            ))}
          </ol>
        </>
      )}
    </nav>
  );
}

function NoVisualChangesRow({ reason }: { reason: string }) {
  const gt = useGT();
  const messages = useMessages();
  const { label, Icon } = GUIDE_VIEW_LABELS["visual-changes"];
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-disabled
            className={cn(ROW_CLASS, "cursor-default items-center text-sm opacity-50")}
          />
        }
      >
        <span className="flex size-5 shrink-0 items-center justify-center">
          <Icon aria-hidden className="size-3.5" />
        </span>
        {messages(label)}
      </TooltipTrigger>
      <TooltipPopup side="right">
        {reason === "" ? gt`Nothing a person looks at changes here.` : reason}
      </TooltipPopup>
    </Tooltip>
  );
}

function RailLayer({
  stop,
  index,
  stops,
  score,
  active,
  seen,
  onSelect,
}: {
  stop: PullRequestReviewGuideStop;
  index: number;
  stops: ReadonlyArray<PullRequestReviewGuideStop>;
  score: number;
  active: boolean;
  seen: boolean;
  onSelect: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const number = index + 1;
  const buildsOn = stop.buildsOn ?? [];
  return (
    <PreviewCard>
      <PreviewCardTrigger
        delay={350}
        closeDelay={80}
        render={
          <button
            type="button"
            aria-current={active ? "step" : undefined}
            onClick={onSelect}
            className={cn(ROW_CLASS, active ? ACTIVE_ROW_CLASS : "hover:bg-accent/50")}
          />
        }
      >
        <span
          className={cn(
            "flex size-5 shrink-0 items-center justify-center rounded-md bg-muted text-2xs tabular-nums",
            seen ? "text-success-foreground" : "text-muted-foreground",
          )}
        >
          {seen ? (
            <CheckIcon aria-label={gt`Layer ${{ number }}, read`} className="size-3" />
          ) : (
            number
          )}
        </span>
        <span className="flex min-w-0 flex-col items-start gap-1">
          <span dir="auto" className="text-sm font-medium text-foreground">
            {stop.title}
          </span>
          <span className="flex flex-wrap items-center gap-1">
            <Badge variant="secondary">
              <span className="font-normal text-muted-foreground">
                {stopSubline(stop, messages)}
              </span>
            </Badge>
            {score > 0 ? <GuideFileScore score={score} /> : null}
          </span>
        </span>
      </PreviewCardTrigger>
      <PreviewCardPopup side="right" sideOffset={12} className="w-88 max-w-[calc(100vw-2rem)]">
        <div className="flex flex-col gap-2 p-3.5">
          <div className="flex items-start gap-2">
            <Badge variant="secondary">
              <span className="font-mono tabular-nums">{String(number).padStart(2, "0")}</span>
            </Badge>
            <p dir="auto" className="min-w-0 flex-1 text-sm font-medium">
              {stop.title}
            </p>
            <Badge variant="outline">{stopSubline(stop, messages)}</Badge>
          </div>
          {stop.summary.trim() === "" ? null : (
            <div className="text-sm text-muted-foreground">
              <GuideProse text={stop.summary} />
            </div>
          )}
          <div className="flex flex-col gap-1.5 border-t border-border/60 pt-2 text-xs text-muted-foreground">
            <div className="flex gap-2">
              <span className="shrink-0 font-medium text-foreground">
                <T>Depends on</T>
              </span>
              {buildsOn.length === 0 ? (
                <span>
                  <T>None. Start here or read it on its own.</T>
                </span>
              ) : (
                <ul className="flex min-w-0 flex-col gap-0.5">
                  {buildsOn.map((dependency) => (
                    <li key={dependency} className="flex min-w-0 gap-1.5">
                      <ArrowRightIcon aria-hidden className="size-3 h-lh shrink-0" />
                      <span className="tabular-nums">{String(dependency).padStart(2, "0")}</span>
                      <span dir="auto" className="min-w-0">
                        {stops[dependency - 1]?.title}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {stop.why === undefined ? null : (
              <p dir="auto">
                <GuideProse text={stop.why} plain />
              </p>
            )}
          </div>
        </div>
      </PreviewCardPopup>
    </PreviewCard>
  );
}
