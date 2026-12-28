import type {
  PullRequestReviewGuide,
  PullRequestReviewGuideArchitecture,
  PullRequestReviewGuideBlastRadius,
  PullRequestReviewGuideChangeStatus,
  PullRequestReviewGuideCitation,
  PullRequestReviewGuideStop,
} from "@t3tools/contracts/pullRequestReviewGuide";
import { mSource, msg } from "gt-i18n";
import type { M } from "gt-i18n";

import { stepTourPosition, stopFilePaths } from "./reviewGuideTour.ts";

export type GuideView = "overview" | "blast-radius" | "architecture" | number;

export function guideViews(guide: PullRequestReviewGuide): ReadonlyArray<GuideView> {
  return [
    ...(guide.overview === undefined ? [] : (["overview"] as const)),
    ...(guide.blastRadius === undefined ? [] : (["blast-radius"] as const)),
    ...(guide.architecture === undefined ? [] : (["architecture"] as const)),
    ...guide.stops.keys(),
  ];
}

export function stepGuideView(
  views: ReadonlyArray<GuideView>,
  current: GuideView,
  delta: 1 | -1,
): GuideView {
  return views[stepTourPosition(views.indexOf(current), delta, views.length)] ?? current;
}

export function stopNumbersNeeding(
  stops: ReadonlyArray<PullRequestReviewGuideStop>,
  stopNumber: number,
): ReadonlyArray<number> {
  return stops.flatMap((stop, index) => (stop.buildsOn?.includes(stopNumber) ? [index + 1] : []));
}

export function firstStopShowing(
  stops: ReadonlyArray<PullRequestReviewGuideStop>,
  paths: ReadonlyArray<string>,
): number | null {
  const index = stops.findIndex((stop) => stopFilePaths(stop).some((path) => paths.includes(path)));
  return index === -1 ? null : index;
}

export interface GuideMapCard {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly summary: string;
  readonly status: PullRequestReviewGuideChangeStatus;
  readonly paths: ReadonlyArray<string>;
}

interface GuideMapGroup {
  readonly id: string;
  readonly title: string;
  readonly column: number;
  readonly cards: ReadonlyArray<GuideMapCard>;
}

export interface GuideMapLink {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly label: string;
  readonly status: PullRequestReviewGuideChangeStatus;
  readonly citation?: PullRequestReviewGuideCitation | null;
}

export interface GuideMap {
  readonly groups: ReadonlyArray<GuideMapGroup>;
  readonly links: ReadonlyArray<GuideMapLink>;
}

export type ArchitectureView = "changes" | "before" | "after";

const HIDDEN_STATUS = { changes: null, before: "added", after: "removed" } as const;

function systemColumns(architecture: PullRequestReviewGuideArchitecture): Map<string, number> {
  const systemOf = new Map(
    architecture.components.map((component) => [component.id, component.systemId]),
  );
  const columns = new Map(architecture.systems.map((system) => [system.id, 0]));
  for (let round = 1; round < architecture.systems.length; round += 1) {
    for (const link of architecture.links) {
      const from = systemOf.get(link.from);
      const to = systemOf.get(link.to);
      if (from === undefined || to === undefined || from === to) continue;
      columns.set(to, Math.max(columns.get(to) ?? 0, (columns.get(from) ?? 0) + 1));
    }
  }
  const used = [...new Set(columns.values())].sort((a, b) => a - b);
  return new Map([...columns].map(([id, column]) => [id, used.indexOf(column)]));
}

export function architectureMap(
  architecture: PullRequestReviewGuideArchitecture,
  view: ArchitectureView,
): GuideMap {
  const hidden = HIDDEN_STATUS[view];
  const shownStatus = (status: PullRequestReviewGuideChangeStatus) =>
    view === "changes" ? status : "unchanged";
  const components = architecture.components.filter((component) => component.status !== hidden);
  const shown = new Set(components.map((component) => component.id));
  const columns = systemColumns(architecture);
  return {
    groups: architecture.systems
      .map((system) => ({
        id: system.id,
        title: system.name,
        column: columns.get(system.id) ?? 0,
        cards: components
          .filter((component) => component.systemId === system.id)
          .map((component) => ({ ...component, status: shownStatus(component.status) })),
      }))
      .filter((group) => group.cards.length > 0),
    links: architecture.links
      .filter((link) => link.status !== hidden && shown.has(link.from) && shown.has(link.to))
      .map((link, index) => ({ ...link, id: `${index}`, status: shownStatus(link.status) })),
  };
}

type BlastRadiusNode = PullRequestReviewGuideBlastRadius["nodes"][number];

const BLAST_RADIUS_GROUPS = [
  { id: "dependency", title: msg("Uses"), column: 0, roles: ["dependency"] },
  { id: "changed", title: msg("Changed"), column: 1, roles: ["added", "changed", "removed"] },
  { id: "dependent", title: msg("Used by"), column: 2, roles: ["dependent"] },
  { id: "test", title: msg("Tests"), column: 2, roles: ["test"] },
] as const satisfies ReadonlyArray<{
  readonly id: string;
  readonly title: string;
  readonly column: number;
  readonly roles: ReadonlyArray<BlastRadiusNode["role"]>;
}>;

const NODE_STATUS = {
  added: "added",
  changed: "changed",
  removed: "removed",
  dependency: "unchanged",
  dependent: "unchanged",
  test: "unchanged",
} as const satisfies Record<BlastRadiusNode["role"], PullRequestReviewGuideChangeStatus>;

export function blastRadiusMap(
  blastRadius: PullRequestReviewGuideBlastRadius,
  resolve: M = mSource,
): GuideMap {
  return {
    groups: BLAST_RADIUS_GROUPS.map(({ roles, title, ...group }) => ({
      ...group,
      title: resolve(title),
      cards: blastRadius.nodes
        .filter((node) => (roles as ReadonlyArray<string>).includes(node.role))
        .map(({ path, role, ...node }) => ({
          ...node,
          status: NODE_STATUS[role],
          paths: path === null ? [] : [path],
        })),
    })).filter((group) => group.cards.length > 0),
    links: blastRadius.links.map((link, index) => ({
      ...link,
      id: `${index}`,
      status: "unchanged",
    })),
  };
}

const CARD = { width: 176, height: 52, gap: 12 } as const;
const ROW = { height: 36, gap: 8 } as const;
const GROUP = { padding: 12, title: 26, gap: 20 } as const;
const COLUMN_WIDTH = CARD.width + GROUP.padding * 2;
const COLUMN_GAP = 112;
const LOOP_REACH = 36;
const LOOP_ROOM = 28;
const STACKED_LOOP_REACH = { nearest: 28, farthest: 84 } as const;
const STACKED_LOOP_ROOM = 56;

interface GuideMapBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

interface GuideMapLine {
  readonly path: string;
  readonly labelAt: { readonly nearFrom: Point; readonly nearTo: Point } | null;
}

interface GuideMapLayout {
  readonly stacked: boolean;
  readonly width: number;
  readonly height: number;
  readonly groups: ReadonlyMap<string, GuideMapBox>;
  readonly cards: ReadonlyMap<string, GuideMapBox>;
  readonly links: ReadonlyMap<string, GuideMapLine>;
}

type CardSize = Pick<typeof CARD, "height" | "gap"> | typeof ROW;

function groupHeight(group: GuideMapGroup, card: CardSize): number {
  return GROUP.title + GROUP.padding + group.cards.length * (card.height + card.gap) - card.gap;
}

function columnHeight(groups: ReadonlyArray<GuideMapGroup>, card: CardSize): number {
  return (
    groups.reduce((total, group) => total + groupHeight(group, card), 0) +
    Math.max(groups.length - 1, 0) * GROUP.gap
  );
}

function curvePath(from: Point, fromControl: Point, toControl: Point, to: Point): string {
  return `M ${from.x} ${from.y} C ${fromControl.x} ${fromControl.y}, ${toControl.x} ${toControl.y}, ${to.x} ${to.y}`;
}

function loopBeside(from: GuideMapBox, to: GuideMapBox, reach: number): GuideMapLine {
  const x = from.x + from.width;
  const fromY = from.y + from.height / 2;
  const toY = to.y + to.height / 2;
  return {
    path: curvePath(
      { x, y: fromY },
      { x: x + reach, y: fromY },
      { x: x + reach, y: toY },
      { x, y: toY },
    ),
    labelAt: null,
  };
}

function curveAcross(from: GuideMapBox, to: GuideMapBox): GuideMapLine {
  const forward = to.x > from.x;
  const start = {
    x: forward ? from.x + from.width : from.x,
    y: from.y + from.height / 2,
  };
  const end = { x: forward ? to.x : to.x + to.width, y: to.y + to.height / 2 };
  const middle = (start.x + end.x) / 2;
  const at = (share: number) => {
    const eased = 3 * share ** 2 - 2 * share ** 3;
    return {
      x: start.x + (end.x - start.x) * (1.5 * share * (1 - share) + share ** 3),
      y: start.y + (end.y - start.y) * eased,
    };
  };
  return {
    path: curvePath(start, { x: middle, y: start.y }, { x: middle, y: end.y }, end),
    labelAt: { nearFrom: at(0.35), nearTo: at(0.65) },
  };
}

export function layoutGuideMap(map: GuideMap, availableWidth: number): GuideMapLayout {
  const columnCount = Math.max(0, ...map.groups.map((group) => group.column + 1));
  const acrossWidth =
    columnCount * COLUMN_WIDTH + Math.max(columnCount - 1, 0) * COLUMN_GAP + LOOP_ROOM;
  const stacked = acrossWidth > availableWidth;
  const card: CardSize = stacked ? ROW : CARD;
  const columns = stacked
    ? [[...map.groups].sort((a, b) => a.column - b.column)]
    : Array.from({ length: columnCount }, (_, column) =>
        map.groups.filter((group) => group.column === column),
      );
  const groupWidth = stacked
    ? Math.max(availableWidth - STACKED_LOOP_ROOM, COLUMN_WIDTH)
    : COLUMN_WIDTH;
  const height = Math.max(0, ...columns.map((column) => columnHeight(column, card)));

  const groups = new Map<string, GuideMapBox>();
  const cards = new Map<string, GuideMapBox>();
  columns.forEach((column, columnIndex) => {
    const x = columnIndex * (COLUMN_WIDTH + COLUMN_GAP);
    let y = (height - columnHeight(column, card)) / 2;
    for (const group of column) {
      const box = { x, y, width: groupWidth, height: groupHeight(group, card) };
      groups.set(group.id, box);
      group.cards.forEach(({ id }, index) => {
        cards.set(id, {
          x: x + GROUP.padding,
          y: y + GROUP.title + index * (card.height + card.gap),
          width: groupWidth - GROUP.padding * 2,
          height: card.height,
        });
      });
      y += box.height + GROUP.gap;
    }
  });

  const line = (from: GuideMapBox, to: GuideMapBox): GuideMapLine => {
    if (from.x !== to.x) return curveAcross(from, to);
    if (!stacked) return loopBeside(from, to, LOOP_REACH);
    const { nearest, farthest } = STACKED_LOOP_REACH;
    const span = Math.abs(to.y - from.y) / height;
    return loopBeside(from, to, nearest + (farthest - nearest) * span);
  };
  return {
    stacked,
    width: stacked ? groupWidth + STACKED_LOOP_ROOM : acrossWidth,
    height,
    groups,
    cards,
    links: new Map(
      map.links.map(({ id, from, to }) => [id, line(cards.get(from)!, cards.get(to)!)]),
    ),
  };
}
