import type { PullRequestReviewGuideArchitecture } from "@t3tools/contracts/pullRequestReviewGuide";
import {
  architectureMap,
  layoutArchitectureMap,
  type ArchitectureView,
} from "@t3tools/client-runtime/review-guide-map";
import { msg, part, plural, T, useGT, useMessages } from "gt-react";
import {
  BoxIcon,
  DatabaseIcon,
  LayoutGridIcon,
  MailIcon,
  SquareTerminalIcon,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";

import { ToggleGroup, ToggleGroupItem } from "../../ui/toggle-group";
import { GuideFileScore } from "./GuideFileScore";
import {
  GuideMap,
  GuideMapCounts,
  GuideMapEmpty,
  GuideMapPanel,
  GuideStatusBadge,
  STATUS_STYLES,
  type GuideMapActions,
} from "./GuideMap";
import { GuideProse } from "./GuideProse";

const ARCHITECTURE_VIEWS = [
  { value: "changes", label: msg("What changed") },
  { value: "before", label: msg({ context: "state before a pull request" })`Before` },
  { value: "after", label: msg({ context: "state after a pull request" })`After` },
] as const satisfies ReadonlyArray<{ value: ArchitectureView; label: unknown }>;

const KIND_ICONS: ReadonlyArray<readonly [RegExp, LucideIcon]> = [
  [/data|store|storage|schema|model|table|cache/iu, DatabaseIcon],
  [/component|page|screen|view|panel|ui\b|form/iu, LayoutGridIcon],
  [/mail|message|notif|queue|event/iu, MailIcon],
  [/api|service|server|route|handler|command|cli|worker|job/iu, SquareTerminalIcon],
];

const kindIcon = (kind: string) =>
  KIND_ICONS.find(([pattern]) => pattern.test(kind))?.[1] ?? BoxIcon;

const INSETS = { top: 148, right: 24, bottom: 60, left: 24 };

export function GuideArchitecture({
  architecture,
  ...actions
}: {
  architecture: PullRequestReviewGuideArchitecture | null;
} & GuideMapActions) {
  const gt = useGT();
  const resolve = useMessages();
  const [view, setView] = useState<ArchitectureView>("changes");
  if (architecture === null) {
    return (
      <GuideMapEmpty>
        <T>This change does not add, remove or rewire any part of the system.</T>
      </GuideMapEmpty>
    );
  }

  const everything = architectureMap(architecture, "changes");
  const map = view === "changes" ? everything : architectureMap(architecture, view);
  const layout = layoutArchitectureMap(everything);
  const firstChanged = map.groups
    .flatMap(({ cards }) => cards)
    .find(({ status }) => status !== "unchanged");
  const countStatus = (status: keyof typeof STATUS_STYLES) =>
    architecture.components.filter((component) => component.status === status).length;
  const added = countStatus("added");
  const changed = countStatus("changed");
  const removed = countStatus("removed");
  const systems = everything.groups.length;
  const connections = architecture.links.length;

  return (
    <GuideMap
      map={map}
      layout={layout}
      focus={firstChanged === undefined ? undefined : layout.cards.get(firstChanged.id)}
      label={gt`Architecture map`}
      insets={INSETS}
      corner={[
        ...(added > 0 ? [gt`${{ added }} new`] : []),
        ...(changed > 0 ? [gt`${{ changed }} changed`] : []),
        ...(removed > 0 ? [gt`${{ removed }} removed`] : []),
      ].join(" · ")}
      panel={
        <GuideMapPanel>
          <GuideMapCounts
            counts={[
              gt`${plural({ systems }, { one: part`${{ systems }} system`, other: part`${{ systems }} systems` })}`,
              gt`${plural({ connections }, { one: part`${{ connections }} connection`, other: part`${{ connections }} connections` })}`,
            ]}
          />
          <ToggleGroup
            aria-label={gt`Architecture view`}
            value={[view]}
            onValueChange={([next]) => {
              if (next !== undefined) setView(next as ArchitectureView);
            }}
          >
            {ARCHITECTURE_VIEWS.map((option) => (
              <ToggleGroupItem key={option.value} value={option.value}>
                {resolve(option.label)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          {view === "changes" ? (
            <ul className="grid grid-cols-2 gap-x-4 gap-y-1">
              {(["unchanged", "changed", "added", "removed"] as const).map((status) => (
                <li key={status} className="flex items-center gap-1.5">
                  <span
                    aria-hidden
                    className={cn("size-1.5 rounded-full", STATUS_STYLES[status].dot)}
                  />
                  {resolve(STATUS_STYLES[status].label)}
                </li>
              ))}
            </ul>
          ) : null}
        </GuideMapPanel>
      }
      renderGroup={(group) => (
        <div className="flex h-full items-start justify-between gap-3 rounded-xl border border-dashed border-muted-foreground/40 bg-muted/40 px-5 py-4 text-sm">
          <h3 dir="auto" className="min-w-0 truncate font-medium text-foreground">
            {group.title}
          </h3>
          <span dir="auto" className="shrink-0 text-xs text-muted-foreground">
            {group.kind}
          </span>
        </div>
      )}
      cardClassName={(card) =>
        cn("shadow-xs", card.status === "removed" ? "border-dashed" : "border-border")
      }
      renderCard={(card) => {
        const Icon = kindIcon(card.kind);
        const score = view === "changes" ? actions.scoreFor(card) : 0;
        return (
          <span className="flex min-w-0 flex-1 flex-col gap-1.5 p-3.5">
            <span className="flex items-center gap-2">
              <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span dir="auto" className="min-w-0 truncate text-sm font-medium">
                {card.name}
              </span>
              {score > 0 ? (
                <span className="ml-auto flex">
                  <GuideFileScore score={score} />
                </span>
              ) : null}
            </span>
            <span dir="auto" className="line-clamp-3 text-xs text-muted-foreground">
              <GuideProse text={card.summary} plain />
            </span>
            <span className="mt-auto flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span dir="auto" className="min-w-0 truncate">
                {card.kind}
              </span>
              {view === "changes" ? <GuideStatusBadge status={card.status} /> : null}
            </span>
          </span>
        );
      }}
      renderLinkLabel={(link) => (
        <span
          dir="auto"
          className="m-auto line-clamp-2 rounded-md bg-background px-1.5 py-0.5 text-center text-2xs text-muted-foreground"
        >
          {link.label}
        </span>
      )}
      {...actions}
    />
  );
}
