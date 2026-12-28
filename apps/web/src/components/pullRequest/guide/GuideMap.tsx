import type {
  PullRequestReviewGuideChangeStatus,
  PullRequestReviewGuideCitation,
} from "@t3tools/contracts/pullRequestReviewGuide";
import {
  layoutGuideMap,
  type GuideMap as GuideMapData,
  type GuideMapCard,
  type GuideMapLink,
} from "@t3tools/client-runtime/review-guide-map";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import { ArrowRightIcon, MessageCircleQuestionIcon } from "lucide-react";
import { useId, useState } from "react";

import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";

import { FileReadResult } from "../../chat/FileReadResult";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { GuideProse } from "./GuideProse";

const STATUS_BADGES = {
  added: { label: msg("New"), variant: "success" },
  changed: { label: msg({ context: "part of a pull request" })`Changed`, variant: "info" },
  removed: { label: msg({ context: "part of a pull request" })`Removed`, variant: "error" },
} as const;

const CARD_BORDERS: Record<PullRequestReviewGuideChangeStatus, string> = {
  added: "border-success/50",
  changed: "border-info/50",
  removed: "border-destructive/50 border-dashed",
  unchanged: "border-border",
};

const LINK_COLORS: Record<PullRequestReviewGuideChangeStatus, string> = {
  added: "stroke-success",
  changed: "stroke-info",
  removed: "stroke-destructive",
  unchanged: "stroke-muted-foreground",
};

function GuideStatusBadge({ status }: { status: PullRequestReviewGuideChangeStatus }) {
  const resolve = useMessages();
  if (status === "unchanged") return null;
  const { label, variant } = STATUS_BADGES[status];
  return (
    <Badge size="sm" variant={variant}>
      {resolve(label)}
    </Badge>
  );
}

function touchesCard(link: GuideMapLink, cardId: string | undefined): boolean {
  return link.from === cardId || link.to === cardId;
}

export interface GuideMapActions {
  stopIndexFor: (card: GuideMapCard) => number | null;
  onOpenStop: (stopIndex: number) => void;
  onAsk: ((card: GuideMapCard, links: ReadonlyArray<GuideMapLink>) => void) | null;
}

export function GuideMap({
  map,
  label,
  showAll = false,
  stopIndexFor,
  onOpenStop,
  onAsk,
}: {
  map: GuideMapData;
  label: string;
  showAll?: boolean;
} & GuideMapActions) {
  const arrowId = useId();
  const [width, setWidth] = useState(0);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const cards = map.groups.flatMap((group) => group.cards);
  const selected =
    cards.find((card) => card.id === pickedId) ??
    cards.find((card) => card.status !== "unchanged") ??
    cards[0];
  const layout = layoutGuideMap(map, width);
  const isSelectedLink = (link: GuideMapLink) => touchesCard(link, selected?.id);
  const related = new Set(map.links.filter(isSelectedLink).flatMap((link) => [link.from, link.to]));
  const detailed = showAll ? cards : selected === undefined ? [] : [selected];
  const names = new Map(cards.map((card) => [card.id, card.name]));

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div
        ref={(element) => {
          if (element === null) return;
          return observeResize(element, ([entry]) => {
            if (entry !== undefined) setWidth(Math.floor(entry.contentRect.width));
          });
        }}
        role="group"
        aria-label={label}
        className="min-w-0 overflow-x-auto"
      >
        {width === 0 ? null : (
          <div className="relative mx-auto" style={{ width: layout.width, height: layout.height }}>
            {map.groups.map((group) => {
              const box = layout.groups.get(group.id)!;
              return (
                <section
                  key={group.id}
                  aria-label={group.title}
                  className="absolute rounded-lg border border-border/60 bg-muted/30"
                  style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
                >
                  <h3
                    dir="auto"
                    className="truncate px-3 pt-1.5 text-2xs font-medium text-muted-foreground"
                  >
                    {group.title}
                  </h3>
                </section>
              );
            })}
            <svg
              aria-hidden
              width={layout.width}
              height={layout.height}
              className="pointer-events-none absolute inset-0 overflow-visible"
            >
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
                  <path d="M 0 1 L 7 4 L 0 7 z" fill="context-stroke" />
                </marker>
              </defs>
              {map.links.map((link) => (
                <path
                  key={link.id}
                  d={layout.links.get(link.id)!.path}
                  fill="none"
                  strokeWidth={isSelectedLink(link) ? 1.75 : 1.25}
                  strokeDasharray={
                    link.citation === null || link.status === "removed" ? "4 4" : undefined
                  }
                  markerEnd={`url(#${arrowId})`}
                  className={cn(
                    LINK_COLORS[link.status],
                    isSelectedLink(link) ? "opacity-100" : "opacity-35",
                  )}
                />
              ))}
            </svg>
            {cards.map((card) => {
              const box = layout.cards.get(card.id)!;
              const active = card.id === selected?.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPickedId(card.id)}
                  className={cn(
                    "absolute flex rounded-md border bg-background px-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    layout.stacked ? "items-center gap-2" : "flex-col justify-center gap-0.5",
                    CARD_BORDERS[card.status],
                    active ? "ring-2 ring-ring/60 ring-inset" : "hover:bg-accent",
                    !active && !related.has(card.id) && "text-muted-foreground",
                  )}
                  style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
                >
                  <span
                    dir="auto"
                    className={cn(
                      "min-w-0 truncate text-xs font-medium",
                      !layout.stacked && "w-full",
                    )}
                  >
                    {card.name}
                  </span>
                  <span
                    className={cn(
                      "flex items-center gap-1.5 text-2xs text-muted-foreground",
                      layout.stacked ? "min-w-0 flex-1" : "w-full",
                    )}
                  >
                    <GuideStatusBadge status={card.status} />
                    <span dir="auto" className="min-w-0 truncate">
                      {card.kind}
                    </span>
                  </span>
                </button>
              );
            })}
            {map.links.map((link) => {
              const { labelAt } = layout.links.get(link.id)!;
              if (labelAt === null || !isSelectedLink(link) || link.label.trim() === "")
                return null;
              const at = link.from === selected?.id ? labelAt.nearTo : labelAt.nearFrom;
              return (
                <span
                  key={link.id}
                  aria-hidden
                  dir="auto"
                  className="pointer-events-none absolute max-w-28 -translate-x-1/2 -translate-y-1/2 truncate rounded-sm bg-background px-1 text-2xs text-muted-foreground"
                  style={{ left: at.x, top: at.y }}
                >
                  {link.label}
                </span>
              );
            })}
          </div>
        )}
      </div>
      <div className="flex flex-col gap-3" aria-live={showAll ? undefined : "polite"}>
        {detailed.map((card) => {
          const links = map.links.filter((link) => touchesCard(link, card.id));
          return (
            <GuideMapDetails
              key={card.id}
              card={card}
              links={links}
              names={names}
              stopIndex={stopIndexFor(card)}
              onOpenStop={onOpenStop}
              onPick={setPickedId}
              onAsk={onAsk === null ? null : () => onAsk(card, links)}
            />
          );
        })}
      </div>
    </div>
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
  names,
  stopIndex,
  onOpenStop,
  onPick,
  onAsk,
}: {
  card: GuideMapCard;
  links: ReadonlyArray<GuideMapLink>;
  names: ReadonlyMap<string, string>;
  stopIndex: number | null;
  onOpenStop: (stopIndex: number) => void;
  onPick: (cardId: string) => void;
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
      className="flex min-w-0 flex-col gap-2 rounded-lg border border-border/60 p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h4 dir="auto" className="min-w-0 text-sm font-medium wrap-anywhere text-foreground">
          {card.name}
        </h4>
        <GuideStatusBadge status={card.status} />
        <span className="text-xs text-muted-foreground">{card.kind}</span>
      </div>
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
              className="flex min-w-0 flex-col gap-1 border-t border-border/60 pt-2 text-xs text-muted-foreground"
            >
              <p className="flex flex-wrap items-center gap-1.5">
                {linkEnd(link.from)}
                <span dir="auto">{link.label}</span>
                <ArrowRightIcon aria-hidden className="size-3" />
                {linkEnd(link.to)}
                <GuideStatusBadge status={link.status} />
              </p>
              {link.citation === null ? (
                <p>
                  <T>Inferred by the agent. It cited no line for this.</T>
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
            <Button size="xs" variant="outline" onClick={() => onOpenStop(stopIndex)}>
              <ArrowRightIcon aria-hidden />
              <T>
                Open in stop <Var>{stopIndex + 1}</Var>
              </T>
            </Button>
          )}
          {onAsk === null ? null : (
            <Button size="xs" variant="ghost-muted" onClick={onAsk}>
              <MessageCircleQuestionIcon aria-hidden />
              <T>Ask an agent</T>
            </Button>
          )}
        </div>
      ) : null}
    </section>
  );
}
