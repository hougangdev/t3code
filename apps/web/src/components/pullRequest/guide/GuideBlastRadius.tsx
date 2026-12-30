import type { PullRequestReviewGuideBlastRadius } from "@t3tools/contracts/pullRequestReviewGuide";
import {
  blastRadiusMap,
  layoutBlastRadiusMap,
  stackTests,
  type GuideMapCard,
} from "@t3tools/client-runtime/review-guide-map";
import { part, plural, T, useGT, useMessages } from "gt-react";
import { ArrowRightIcon, CodeXmlIcon, LayersIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";

import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { GuideFileScore } from "./GuideFileScore";
import {
  GuideMap,
  GuideMapCounts,
  GuideMapEmpty,
  GuideMapPanel,
  STATUS_STYLES,
  type GuideMapActions,
} from "./GuideMap";

const CARD_STYLES: Record<GuideMapCard["status"], string> = {
  added:
    "border-success/50 bg-[color-mix(in_srgb,var(--success)_10%,var(--card))] before:bg-success",
  changed: "border-info/50 bg-[color-mix(in_srgb,var(--info)_10%,var(--card))] before:bg-info",
  removed:
    "border-destructive/50 bg-[color-mix(in_srgb,var(--destructive)_10%,var(--card))] before:bg-destructive",
  unchanged: "border-border before:bg-muted-foreground/40",
};

const INSETS = { top: 112, right: 24, bottom: 60, left: 24 };

export function GuideBlastRadius({
  blastRadius,
  ...actions
}: {
  blastRadius: PullRequestReviewGuideBlastRadius | null;
} & GuideMapActions) {
  const gt = useGT();
  const resolve = useMessages();
  const [expanded, setExpanded] = useState(false);
  if (blastRadius === null) {
    return (
      <GuideMapEmpty>
        <T>Lighthouse found nothing outside this change that it could affect.</T>
      </GuideMapEmpty>
    );
  }

  const everything = blastRadiusMap(blastRadius, resolve);
  const map = expanded ? everything : stackTests(everything, resolve);
  const layout = layoutBlastRadiusMap(map);
  const firstChanged = map.groups.find(({ id }) => id === "changed")?.cards[0];
  const countIn = (groupId: string) =>
    everything.groups.find((group) => group.id === groupId)?.cards.length ?? 0;
  const changed = countIn("changed");
  const dependents = countIn("dependent");
  const dependencies = countIn("dependency");
  const tests = countIn("test");

  return (
    <GuideMap
      map={map}
      layout={layout}
      focus={
        firstChanged === undefined ? undefined : { ...layout.cards.get(firstChanged.id)!, x: 0 }
      }
      label={gt`Blast radius map`}
      insets={INSETS}
      onPickStacked={() => setExpanded(true)}
      panel={
        <GuideMapPanel>
          {tests > 1 ? (
            <Button
              size="xs"
              variant="outline"
              className="w-fit"
              onClick={() => setExpanded(!expanded)}
            >
              <LayersIcon aria-hidden />
              {expanded ? gt`Stack tests` : gt`Expand all`}
            </Button>
          ) : null}
          <GuideMapCounts
            counts={[
              gt`${{ changed }} changed`,
              gt`${{ dependents }} may be affected`,
              ...(dependencies > 0 ? [gt`${{ dependencies }} used`] : []),
              ...(tests > 0
                ? [
                    gt`${plural({ tests }, { one: part`${{ tests }} test`, other: part`${{ tests }} tests` })}`,
                  ]
                : []),
            ]}
          />
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            <li className="flex items-center gap-1.5">
              <span aria-hidden className="w-5 border-t border-current" />
              <T>Cited in the code</T>
            </li>
            <li className="flex items-center gap-1.5">
              <span aria-hidden className="w-5 border-t border-dashed border-current" />
              <T>Not confirmed</T>
            </li>
          </ul>
        </GuideMapPanel>
      }
      renderGroup={(group) => (
        <h3 dir="auto" className="truncate text-xs font-medium text-muted-foreground">
          {group.title}
        </h3>
      )}
      cardClassName={(card) =>
        cn(
          "before:absolute before:inset-y-0 before:start-0 before:w-1 before:rounded-s-lg",
          CARD_STYLES[card.status],
        )
      }
      renderCard={(card, links) => {
        const score = actions.scoreFor(card);
        const citedCount = links.filter((link) => link.citation != null).length;
        return (
          <span className="flex min-w-0 flex-1 flex-col gap-1 py-2.5 ps-4 pe-3">
            <span className="flex items-center justify-between gap-2">
              <span dir="auto" className="min-w-0 truncate text-sm font-medium">
                {card.name}
              </span>
              {citedCount > 0 ? (
                <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums">
                  <CodeXmlIcon aria-hidden className="size-3.5" />
                  <span className="sr-only">{gt`Lines cited:`}</span>
                  {citedCount}
                </span>
              ) : null}
            </span>
            <span dir="auto" className="truncate text-xs text-muted-foreground">
              {card.kind}
            </span>
            <span className="mt-auto flex items-center justify-between gap-2">
              {card.status === "unchanged" ? (
                <Badge size="sm" variant="outline">
                  <T>Related context</T>
                </Badge>
              ) : (
                <Badge size="sm" variant={STATUS_STYLES[card.status].variant}>
                  {resolve(STATUS_STYLES[card.status].label)}
                </Badge>
              )}
              {score > 0 ? <GuideFileScore size="sm" score={score} /> : null}
            </span>
          </span>
        );
      }}
      renderLinkLabel={(link) => (
        <div
          className={cn(
            "flex min-w-0 flex-1 items-center gap-2 rounded-md border border-info/60 bg-card px-2 text-2xs text-info-foreground",
            link.citation === null && "border-dashed",
          )}
        >
          <ArrowRightIcon aria-hidden className="size-3 shrink-0" />
          <span dir="auto" className="line-clamp-3 min-w-0">
            {link.label}
          </span>
        </div>
      )}
      {...actions}
    />
  );
}
