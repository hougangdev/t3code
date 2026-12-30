import type {
  PullRequestReviewGuideChangeStatus,
  PullRequestReviewGuideCitation,
} from "@t3tools/contracts/pullRequestReviewGuide";
import type {
  GuideMap as GuideMapData,
  GuideMapBox,
  GuideMapCard,
  GuideMapGroup,
  GuideMapLayout,
  GuideMapLink,
} from "@t3tools/client-runtime/review-guide-map";
import { msg, T, useGT, useMessages } from "gt-react";
import { ArrowRightIcon, XIcon } from "lucide-react";
import { Fragment, useId, useState, type ReactNode } from "react";

import { cn } from "~/lib/utils";

import { FileReadResult } from "../../chat/FileReadResult";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { AskAgentButton, OpenLayerButton } from "./GuideButtons";
import { GuideCanvas } from "./GuideCanvas";
import type { CanvasInsets } from "./GuideCanvas.logic";
import { GuideFileScore } from "./GuideFileScore";
import { GuideProse } from "./GuideProse";

export const STATUS_STYLES = {
  added: { label: msg("New"), variant: "success", dot: "bg-success", line: "stroke-success" },
  changed: {
    label: msg({ context: "part of a pull request" })`Changed`,
    variant: "info",
    dot: "bg-info",
    line: "stroke-info",
  },
  removed: {
    label: msg({ context: "part of a pull request" })`Removed`,
    variant: "error",
    dot: "bg-destructive",
    line: "stroke-destructive",
  },
  unchanged: {
    label: msg({ context: "part of a pull request" })`Unchanged`,
    variant: "secondary",
    dot: "bg-muted-foreground",
    line: "stroke-muted-foreground",
  },
} as const satisfies Record<PullRequestReviewGuideChangeStatus, unknown>;

export function GuideStatusBadge({ status }: { status: PullRequestReviewGuideChangeStatus }) {
  const resolve = useMessages();
  const { label, variant, dot } = STATUS_STYLES[status];
  return (
    <Badge variant={variant}>
      <span aria-hidden className={cn("size-1.5 rounded-full", dot)} />
      {resolve(label)}
    </Badge>
  );
}

const placed = (box: GuideMapBox) => ({
  left: box.x,
  top: box.y,
  width: box.width,
  height: box.height,
});

const STACK_OFFSETS = [12, 6];

const touchesCard = (link: GuideMapLink, cardId: string | null) =>
  link.from === cardId || link.to === cardId;

export interface GuideCardQuestion {
  readonly name: string;
  readonly summary: string;
  readonly citations: ReadonlyArray<PullRequestReviewGuideCitation>;
}

export interface GuideMapActions {
  scoreFor: (card: GuideMapCard) => number;
  stopIndexFor: (card: GuideMapCard) => number | null;
  onOpenStop: (stopIndex: number) => void;
  onAsk: ((card: GuideCardQuestion) => void) | null;
}

export function GuideMap({
  map,
  layout,
  focus,
  label,
  insets,
  panel,
  corner = null,
  renderGroup,
  renderCard,
  renderLinkLabel,
  cardClassName,
  onPickStacked,
  scoreFor,
  stopIndexFor,
  onOpenStop,
  onAsk,
}: {
  map: GuideMapData;
  layout: GuideMapLayout;
  focus: GuideMapBox | undefined;
  label: string;
  insets: CanvasInsets;
  panel: ReactNode;
  corner?: ReactNode;
  renderGroup: (group: GuideMapGroup) => ReactNode;
  renderCard: (card: GuideMapCard, links: ReadonlyArray<GuideMapLink>) => ReactNode;
  renderLinkLabel: (link: GuideMapLink) => ReactNode;
  cardClassName: (card: GuideMapCard) => string;
  onPickStacked?: () => void;
} & GuideMapActions) {
  const arrowId = useId();
  const [pickedId, setPickedId] = useState<string | null>(null);
  const cards = map.groups.flatMap((group) => group.cards);
  const picked = cards.find((card) => card.id === pickedId) ?? null;
  const linksOf = (cardId: string) => map.links.filter((link) => touchesCard(link, cardId));
  const connectedBoxes = (cardId: string) =>
    linksOf(cardId).map((link) => layout.cards.get(link.from === cardId ? link.to : link.from)!);
  const pickedLinks = picked === null ? [] : linksOf(picked.id);
  const connected = new Set([picked?.id, ...pickedLinks.flatMap((link) => [link.from, link.to])]);
  const dimmed = (shown: boolean) => picked !== null && !shown && "opacity-30";
  const names = new Map(cards.map((card) => [card.id, card.name]));

  return (
    <GuideCanvas
      label={label}
      bounds={layout.bounds}
      focus={focus}
      insets={insets}
      onBackgroundClick={() => setPickedId(null)}
      renderOverlay={(reveal) => (
        <>
          <div className="pointer-events-none absolute top-3 left-3 flex max-w-[calc(100%-1.5rem)] flex-col items-start gap-2 *:pointer-events-auto">
            {panel}
          </div>
          {corner === null || picked !== null ? null : (
            <div className="pointer-events-none absolute top-4 right-4 text-xs text-muted-foreground tabular-nums @max-[40rem]/canvas:hidden">
              {corner}
            </div>
          )}
          {picked === null ? null : (
            <GuideMapDetails
              card={picked}
              links={pickedLinks}
              score={scoreFor(picked)}
              names={names}
              stopIndex={stopIndexFor(picked)}
              onOpenStop={onOpenStop}
              onPick={(cardId) => {
                setPickedId(cardId);
                reveal(layout.cards.get(cardId)!, connectedBoxes(cardId));
              }}
              onClose={() => setPickedId(null)}
              onAsk={
                onAsk === null
                  ? null
                  : () =>
                      onAsk({
                        name: picked.name,
                        summary: picked.summary,
                        citations: pickedLinks.flatMap(({ citation }) => citation ?? []),
                      })
              }
            />
          )}
        </>
      )}
    >
      {(reveal) => (
        <>
          {map.groups.map((group) => (
            <section
              key={group.id}
              aria-label={group.title}
              className="absolute"
              style={placed(layout.groups.get(group.id)!)}
            >
              {renderGroup(group)}
            </section>
          ))}
          <svg aria-hidden width={1} height={1} className="absolute top-0 left-0 overflow-visible">
            <defs>
              <marker
                id={arrowId}
                viewBox="0 0 8 8"
                refX="7"
                refY="4"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M 1 1 L 7 4 L 1 7" fill="none" stroke="context-stroke" strokeWidth="1.5" />
              </marker>
            </defs>
            {map.links.map((link) => (
              <path
                key={link.id}
                d={layout.links.get(link.id)!.path}
                fill="none"
                strokeWidth={1.5}
                strokeDasharray={
                  link.citation === null || link.status === "removed" ? "5 5" : undefined
                }
                markerEnd={`url(#${arrowId})`}
                className={cn(
                  "transition-opacity",
                  STATUS_STYLES[link.status].line,
                  dimmed(pickedLinks.includes(link)),
                )}
              />
            ))}
          </svg>
          {cards.map((card) => {
            const box = layout.cards.get(card.id)!;
            const active = card === picked;
            const stacked = card.stacked === true;
            return (
              <Fragment key={card.id}>
                {stacked
                  ? STACK_OFFSETS.map((offset) => (
                      <div
                        key={offset}
                        aria-hidden
                        className={cn(
                          "absolute rounded-lg border border-border bg-card transition-opacity",
                          dimmed(connected.has(card.id)),
                        )}
                        style={placed({ ...box, x: box.x + offset, y: box.y + offset })}
                      />
                    ))
                  : null}
                <button
                  type="button"
                  aria-pressed={stacked ? undefined : active}
                  onClick={() => {
                    if (stacked) {
                      onPickStacked?.();
                      return;
                    }
                    setPickedId(active ? null : card.id);
                    if (!active) reveal(box, connectedBoxes(card.id));
                  }}
                  onFocus={(event) => {
                    if (event.currentTarget.matches(":focus-visible")) reveal(box, []);
                  }}
                  className={cn(
                    "pointer-events-auto absolute flex cursor-pointer rounded-lg border bg-card text-left text-card-foreground outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    cardClassName(card),
                    active && "ring-2 ring-ring/60",
                    dimmed(connected.has(card.id)),
                  )}
                  style={placed(box)}
                >
                  {renderCard(card, linksOf(card.id))}
                </button>
              </Fragment>
            );
          })}
          {map.links.map((link) =>
            link.label.trim() === "" ? null : (
              <div
                key={link.id}
                className={cn(
                  "absolute flex transition-opacity",
                  dimmed(pickedLinks.includes(link)),
                )}
                style={placed(layout.links.get(link.id)!.label)}
              >
                {renderLinkLabel(link)}
              </div>
            ),
          )}
        </>
      )}
    </GuideCanvas>
  );
}

export function GuideMapPanel({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-popover p-2.5 text-xs text-muted-foreground shadow-xs">
      {children}
    </div>
  );
}

export function GuideMapCounts({ counts }: { counts: ReadonlyArray<string> }) {
  return (
    <ul className="flex flex-wrap gap-y-1 tabular-nums">
      {counts.map((count) => (
        <li
          key={count}
          className="border-border not-first:border-s not-first:ps-2 not-last:pe-2 leading-none"
        >
          {count}
        </li>
      ))}
    </ul>
  );
}

function GuideCitation({ citation }: { citation: PullRequestReviewGuideCitation }) {
  const excerpt = {
    path: citation.path,
    startLine: citation.start,
    lines: citation.code.split("\n"),
  };
  return <FileReadResult excerpt={excerpt} workspaceRoot={undefined} />;
}

function GuideMapDetails({
  card,
  links,
  score,
  names,
  stopIndex,
  onOpenStop,
  onPick,
  onClose,
  onAsk,
}: {
  card: GuideMapCard;
  links: ReadonlyArray<GuideMapLink>;
  score: number;
  names: ReadonlyMap<string, string>;
  stopIndex: number | null;
  onOpenStop: (stopIndex: number) => void;
  onPick: (cardId: string) => void;
  onClose: () => void;
  onAsk: (() => void) | null;
}) {
  const gt = useGT();
  const linkEnd = (id: string) =>
    id === card.id ? (
      <span dir="auto" className="font-medium text-foreground">
        {card.name}
      </span>
    ) : (
      <button
        type="button"
        dir="auto"
        onClick={() => onPick(id)}
        className="rounded-sm font-medium text-foreground underline underline-offset-2 outline-none hover:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        {names.get(id)}
      </button>
    );
  return (
    <section
      aria-label={card.name}
      aria-live="polite"
      className="absolute flex min-w-0 flex-col rounded-lg border border-border bg-popover text-popover-foreground shadow-lg @min-[48rem]/canvas:top-3 @min-[48rem]/canvas:right-3 @min-[48rem]/canvas:max-h-[calc(100%-1.5rem)] @min-[48rem]/canvas:w-80 @max-[48rem]/canvas:inset-x-3 @max-[48rem]/canvas:bottom-14 @max-[48rem]/canvas:max-h-1/2"
    >
      <header className="flex items-start gap-2 p-3 pb-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h3 dir="auto" className="text-sm font-medium wrap-anywhere">
            {card.name}
          </h3>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <GuideStatusBadge status={card.status} />
            {score > 0 ? <GuideFileScore score={score} /> : null}
            {card.kind}
          </div>
        </div>
        <Button size="icon-xs" variant="ghost-muted" aria-label={gt`Close`} onClick={onClose}>
          <XIcon aria-hidden />
        </Button>
      </header>
      <div className="flex min-h-0 flex-col gap-2 overflow-y-auto px-3 pb-3">
        {card.summary.trim() !== "" ? (
          <div className="text-sm text-muted-foreground">
            <GuideProse text={card.summary} />
          </div>
        ) : null}
        {card.paths.map((path) => (
          <p key={path} dir="ltr" className="font-mono text-xs wrap-anywhere text-muted-foreground">
            {path}
          </p>
        ))}
        {links.length > 0 ? (
          <ul className="flex flex-col gap-2" aria-label={gt`Connections`}>
            {links.map((link) => (
              <li
                key={link.id}
                className="flex min-w-0 flex-col gap-1.5 border-t border-border/60 pt-2 text-xs text-muted-foreground"
              >
                <p className="flex flex-wrap items-center gap-1.5">
                  {linkEnd(link.from)}
                  <ArrowRightIcon aria-hidden className="size-3" />
                  {linkEnd(link.to)}
                </p>
                <p dir="auto">{link.label}</p>
                {link.citation === null ? (
                  <p>
                    <T>Not confirmed. Lighthouse cited no code for this.</T>
                  </p>
                ) : link.citation === undefined ? null : (
                  <GuideCitation citation={link.citation} />
                )}
              </li>
            ))}
          </ul>
        ) : null}
        {stopIndex !== null || onAsk !== null ? (
          <div className="flex flex-wrap items-center gap-2">
            {stopIndex === null ? null : (
              <OpenLayerButton stopIndex={stopIndex} onClick={() => onOpenStop(stopIndex)} />
            )}
            {onAsk === null ? null : <AskAgentButton onClick={onAsk} />}
          </div>
        ) : null}
      </div>
    </section>
  );
}

export function GuideMapEmpty({ children }: { children: ReactNode }) {
  return (
    <p className="flex flex-1 items-center justify-center p-6 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}
