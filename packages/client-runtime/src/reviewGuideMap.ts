import type {
  PullRequestReviewGuide,
  PullRequestReviewGuideArchitecture,
  PullRequestReviewGuideBlastRadius,
  PullRequestReviewGuideChangeStatus,
  PullRequestReviewGuideCitation,
  PullRequestReviewGuideStop,
  PullRequestReviewGuideVisualChanges,
  PullRequestVisualCheck,
} from "@t3tools/contracts/pullRequestReviewGuide";
import { mSource, msg, part, plural } from "gt-i18n";
import type { M } from "gt-i18n";

import { stepTourPosition, stopFilePaths } from "./reviewGuideTour.ts";

export type GuideView = "overview" | "visual-changes" | "blast-radius" | "architecture" | number;

export type VisualChangesState =
  | { readonly _tag: "NotWritten" }
  | { readonly _tag: "NothingToSee"; readonly reason: string }
  | {
      readonly _tag: "NotChecked";
      readonly placesWithoutPicture: PullRequestReviewGuideVisualChanges["places"];
    }
  | {
      readonly _tag: "Checked";
      readonly check: PullRequestVisualCheck;
      readonly stale: boolean;
      readonly placesWithoutPicture: PullRequestReviewGuideVisualChanges["places"];
    };

export function visualChangesState(
  { visualChanges }: Pick<PullRequestReviewGuide, "visualChanges">,
  check: PullRequestVisualCheck | null,
  currentHeadSha: string | null,
): VisualChangesState {
  const places = visualChanges?.places ?? [];
  if (check !== null) {
    const pictured = new Set(check.changes.flatMap(({ placeIds }) => placeIds));
    return {
      _tag: "Checked",
      check,
      stale: currentHeadSha !== null && check.headSha !== currentHeadSha,
      placesWithoutPicture: places.filter(({ id }) => !pictured.has(id)),
    };
  }
  if (visualChanges === undefined) return { _tag: "NotWritten" };
  return places.length === 0
    ? { _tag: "NothingToSee", reason: visualChanges.reason }
    : { _tag: "NotChecked", placesWithoutPicture: places };
}

export function guideViews(
  guide: PullRequestReviewGuide,
  showVisualChanges: boolean,
): ReadonlyArray<GuideView> {
  return [
    ...(guide.overview === undefined && guide.fileReviews === undefined
      ? []
      : (["overview"] as const)),
    ...(showVisualChanges ? (["visual-changes"] as const) : []),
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
  readonly stacked?: true;
}

export interface GuideMapGroup {
  readonly id: string;
  readonly title: string;
  readonly kind?: string;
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

interface Connection {
  readonly from: string;
  readonly to: string;
}

function callerFirstColumns(
  ids: ReadonlyArray<string>,
  connections: ReadonlyArray<Connection>,
): Map<string, number> {
  const columns = new Map(ids.map((id) => [id, 0]));
  for (let round = 1; round < ids.length; round += 1) {
    for (const { from, to } of connections) {
      const fromColumn = columns.get(from);
      const toColumn = columns.get(to);
      if (fromColumn === undefined || toColumn === undefined || from === to) continue;
      columns.set(to, Math.max(toColumn, fromColumn + 1));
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
  const systemOf = new Map(
    architecture.components.map((component) => [component.id, component.systemId]),
  );
  const columns = callerFirstColumns(
    architecture.systems.map((system) => system.id),
    architecture.links.map(({ from, to }) => ({
      from: systemOf.get(from)!,
      to: systemOf.get(to)!,
    })),
  );
  return {
    groups: architecture.systems
      .map(({ id, name, kind }) => ({
        id,
        title: name,
        ...(kind === undefined ? {} : { kind }),
        column: columns.get(id) ?? 0,
        cards: components
          .filter((component) => component.systemId === id)
          .map((component) => ({ ...component, status: shownStatus(component.status) })),
      }))
      .filter((group) => group.cards.length > 0),
    links: architecture.links
      .map((link, index) => ({ ...link, id: `${index}` }))
      .filter((link) => link.status !== hidden && shown.has(link.from) && shown.has(link.to))
      .map((link) => ({ ...link, status: shownStatus(link.status) })),
  };
}

type BlastRadiusNode = PullRequestReviewGuideBlastRadius["nodes"][number];

const BLAST_RADIUS_GROUPS = [
  { id: "dependent", title: msg("Used by"), column: 0, roles: ["dependent"] },
  { id: "test", title: msg("Tests"), column: 0, roles: ["test"] },
  { id: "changed", title: msg("Changed"), column: 1, roles: ["added", "changed", "removed"] },
  { id: "dependency", title: msg("Uses"), column: 2, roles: ["dependency"] },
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
  const groups = BLAST_RADIUS_GROUPS.map(({ roles, title, ...group }) => ({
    ...group,
    title: resolve(title),
    cards: blastRadius.nodes
      .filter((node) => (roles as ReadonlyArray<string>).includes(node.role))
      .map(({ path, role, ...node }) => ({
        ...node,
        status: NODE_STATUS[role],
        paths: path === null ? [] : [path],
      })),
  })).filter((group) => group.cards.length > 0);
  const usedColumns = [...new Set(groups.map((group) => group.column))];
  return {
    groups: groups.map((group) => ({ ...group, column: usedColumns.indexOf(group.column) })),
    links: blastRadius.links.map((link, index) => ({
      ...link,
      id: `${index}`,
      status: "unchanged",
    })),
  };
}

const STACKED_TESTS_ID = "stacked-tests";

export function stackTests(map: GuideMap, resolve: M = mSource): GuideMap {
  const tests = map.groups.find((group) => group.id === "test")?.cards ?? [];
  if (tests.length < 2) return map;
  const testIds = new Set(tests.map((card) => card.id));
  const count = tests.length;
  const stacked: GuideMapCard = {
    id: STACKED_TESTS_ID,
    name: resolve(
      msg`${plural({ count }, { one: part`${{ count }} test`, other: part`${{ count }} tests` })}`,
    ),
    kind: "",
    summary: "",
    status: "unchanged",
    paths: [...new Set(tests.flatMap((card) => card.paths))],
    stacked: true,
  };
  const end = (id: string) => (testIds.has(id) ? STACKED_TESTS_ID : id);
  const links = new Map<string, GuideMapLink>();
  for (const link of map.links) {
    const from = end(link.from);
    const to = end(link.to);
    if (from === to) continue;
    const key = from === link.from && to === link.to ? link.id : `${from}:${to}`;
    const kept = links.get(key);
    links.set(
      key,
      kept === undefined
        ? { ...link, id: key, from, to }
        : {
            ...kept,
            label: resolve(msg("Covered by several tests")),
            citation: kept.citation ?? link.citation ?? null,
          },
    );
  }
  return {
    groups: map.groups.map((group) =>
      group.id === "test" ? { ...group, cards: [stacked] } : group,
    ),
    links: [...links.values()],
  };
}

export interface GuideMapBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

export interface GuideMapLine {
  readonly path: string;
  readonly label: GuideMapBox;
}

export interface GuideMapLayout {
  readonly bounds: GuideMapBox;
  readonly groups: ReadonlyMap<string, GuideMapBox>;
  readonly cards: ReadonlyMap<string, GuideMapBox>;
  readonly links: ReadonlyMap<string, GuideMapLine>;
}

const center = (box: GuideMapBox): Point => ({
  x: box.x + box.width / 2,
  y: box.y + box.height / 2,
});

function orderByNeighbours(
  ids: ReadonlyArray<string>,
  connections: ReadonlyArray<Connection>,
  placed: ReadonlyMap<string, number>,
): ReadonlyArray<string> {
  const position = (id: string, index: number) => {
    const neighbours = connections.flatMap(({ from, to }) =>
      from === id ? (placed.get(to) ?? []) : to === id ? (placed.get(from) ?? []) : [],
    );
    return neighbours.length === 0
      ? index
      : neighbours.reduce((sum, value) => sum + value, 0) / neighbours.length;
  };
  return ids
    .map((id, index) => ({ id, position: position(id, index) }))
    .sort((a, b) => a.position - b.position)
    .map(({ id }) => id);
}

const COMPONENT = { width: 236, height: 148, gapX: 168, gapY: 60 } as const;
const SYSTEM = { padding: 20, title: 48, gapX: 132, gapY: 40 } as const;
const COMPONENT_LABEL = { width: 104, height: 34 } as const;
const CORNER = 10;
const LANE_STEP = 14;
const LANE_CLEARANCE = 20;
const MAX_COMPONENT_COLUMNS = 3;

interface SystemShape {
  readonly columns: ReadonlyArray<ReadonlyArray<string>>;
  readonly width: number;
  readonly height: number;
}

function stackHeight(count: number): number {
  return count * COMPONENT.height + Math.max(count - 1, 0) * COMPONENT.gapY;
}

function shapeSystem(
  group: GuideMapGroup,
  links: ReadonlyArray<GuideMapLink>,
  placed: Map<string, number>,
): SystemShape {
  const ids = group.cards.map((card) => card.id);
  const columnOf = callerFirstColumns(ids, links);
  const columnCount = Math.min(Math.max(...columnOf.values()) + 1, MAX_COMPONENT_COLUMNS);
  const columns = Array.from({ length: columnCount }, (_, column) => {
    const ordered = orderByNeighbours(
      ids.filter((id) => Math.min(columnOf.get(id)!, columnCount - 1) === column),
      links,
      placed,
    );
    ordered.forEach((id, index) => placed.set(id, index));
    return ordered;
  });
  return {
    columns,
    width: SYSTEM.padding * 2 + columnCount * COMPONENT.width + (columnCount - 1) * COMPONENT.gapX,
    height:
      SYSTEM.title +
      SYSTEM.padding +
      Math.max(...columns.map((column) => stackHeight(column.length))),
  };
}

function roundedPath(points: ReadonlyArray<Point>): string {
  const [first, ...rest] = points;
  const commands = [`M ${first!.x} ${first!.y}`];
  rest.forEach((point, index) => {
    const previous = points[index]!;
    const next = rest[index + 1];
    if (next === undefined) {
      commands.push(`L ${point.x} ${point.y}`);
      return;
    }
    const lengthIn = Math.hypot(point.x - previous.x, point.y - previous.y);
    const lengthOut = Math.hypot(next.x - point.x, next.y - point.y);
    const radius = Math.min(CORNER, lengthIn / 2, lengthOut / 2);
    if (radius < 1) {
      commands.push(`L ${point.x} ${point.y}`);
      return;
    }
    const towards = (target: Point, length: number) => ({
      x: point.x + ((target.x - point.x) / length) * radius,
      y: point.y + ((target.y - point.y) / length) * radius,
    });
    const enter = towards(previous, lengthIn);
    const leave = towards(next, lengthOut);
    commands.push(`L ${enter.x} ${enter.y}`, `Q ${point.x} ${point.y} ${leave.x} ${leave.y}`);
  });
  return commands.join(" ");
}

function crossesBox(from: Point, to: Point, box: GuideMapBox): boolean {
  return (
    Math.min(from.x, to.x) < box.x + box.width &&
    Math.max(from.x, to.x) > box.x &&
    Math.min(from.y, to.y) < box.y + box.height &&
    Math.max(from.y, to.y) > box.y
  );
}

type CardSide = "left" | "right" | "top" | "bottom";

function linkSides(
  from: GuideMapBox,
  to: GuideMapBox,
  boxes: ReadonlyArray<GuideMapBox>,
): readonly [CardSide, CardSide] {
  if (to.x >= from.x + from.width) return ["right", "left"];
  if (to.x + to.width <= from.x) return ["left", "right"];
  const down = to.y > from.y;
  const blocked = boxes.some(
    (box) => box !== from && box !== to && crossesBox(center(from), center(to), box),
  );
  if (blocked) return ["right", "right"];
  return down ? ["bottom", "top"] : ["top", "bottom"];
}

function componentRoutes(
  start: Point,
  end: Point,
  sides: readonly [CardSide, CardSide],
  lane: number,
  boxes: ReadonlyArray<GuideMapBox>,
): ReadonlyArray<ReadonlyArray<Point>> {
  const elbowAt = (x: number) => [start, { x, y: start.y }, { x, y: end.y }, end];
  if (sides[0] === "bottom" || sides[0] === "top") {
    if (start.x === end.x) return [[start, end]];
    const y = (start.y + end.y) / 2;
    return [[start, { x: start.x, y }, { x: end.x, y }, end]];
  }
  if (sides[0] === sides[1]) {
    return [elbowAt(Math.max(start.x, end.x) + COMPONENT.gapX / 3 + lane)];
  }
  const direction = sides[0] === "right" ? 1 : -1;
  const reach = (direction * COMPONENT.gapX) / 2;
  const nearEnd = end.x - reach + lane;
  const nearStart = start.x + reach + lane;
  const detours = [
    Math.min(...boxes.map((box) => box.y)) - SYSTEM.title - LANE_CLEARANCE + lane,
    ...boxes.map((box) => box.y + box.height + COMPONENT.gapY / 2 + lane / 2),
  ].map((y) => [
    start,
    { x: nearStart, y: start.y },
    { x: nearStart, y },
    { x: nearEnd, y },
    { x: nearEnd, y: end.y },
    end,
  ]);
  return [elbowAt(nearEnd), elbowAt(nearStart), ...detours];
}

function routeCost(points: ReadonlyArray<Point>, boxes: ReadonlyArray<GuideMapBox>): number {
  let crossings = 0;
  let length = 0;
  points.slice(1).forEach((point, index) => {
    const previous = points[index]!;
    length += Math.abs(point.x - previous.x) + Math.abs(point.y - previous.y);
    crossings += boxes.filter((box) => crossesBox(previous, point, box)).length;
  });
  return crossings * 100_000 + length;
}

function labelPoint(points: ReadonlyArray<Point>): Point {
  let longest = { from: points[0]!, to: points[1]!, length: -1 };
  points.slice(1).forEach((to, index) => {
    const from = points[index]!;
    const vertical = from.x === to.x;
    const length = vertical ? Math.abs(to.y - from.y) : 0;
    if (length > longest.length) longest = { from, to, length };
  });
  if (longest.length >= COMPONENT_LABEL.height) {
    return {
      x: (longest.from.x + longest.to.x) / 2,
      y: (longest.from.y + longest.to.y) / 2,
    };
  }
  const start = points[0]!;
  const end = points.at(-1)!;
  return { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
}

function spreadPorts(
  links: ReadonlyArray<GuideMapLink>,
  cards: ReadonlyMap<string, GuideMapBox>,
): ReadonlyMap<
  string,
  { readonly start: Point; readonly end: Point; readonly sides: readonly [CardSide, CardSide] }
> {
  const boxes = [...cards.values()];
  const sides = new Map(
    links.map((link) => [link.id, linkSides(cards.get(link.from)!, cards.get(link.to)!, boxes)]),
  );
  const endsAt = new Map<string, Array<{ readonly linkId: string; readonly other: Point }>>();
  const portKey = (cardId: string, side: CardSide) => `${side}:${cardId}`;
  for (const link of links) {
    const [fromSide, toSide] = sides.get(link.id)!;
    for (const [cardId, side, otherId] of [
      [link.from, fromSide, link.to],
      [link.to, toSide, link.from],
    ] as const) {
      const key = portKey(cardId, side);
      const other = center(cards.get(otherId)!);
      endsAt.set(key, [...(endsAt.get(key) ?? []), { linkId: link.id, other }]);
    }
  }
  const port = (linkId: string, cardId: string, side: CardSide): Point => {
    const box = cards.get(cardId)!;
    const horizontal = side === "top" || side === "bottom";
    const distanceAway = ({ other }: { readonly other: Point }) => Math.abs(other.x - box.x);
    const ends = [...endsAt.get(portKey(cardId, side))!].sort((a, b) =>
      horizontal
        ? a.other.x - b.other.x
        : a.other.y - b.other.y || distanceAway(a) - distanceAway(b),
    );
    const share = (ends.findIndex((end) => end.linkId === linkId) + 1) / (ends.length + 1);
    if (horizontal) {
      return {
        x: box.x + box.width * share,
        y: side === "top" ? box.y : box.y + box.height,
      };
    }
    return {
      x: side === "left" ? box.x : box.x + box.width,
      y: box.y + box.height * share,
    };
  };
  return new Map(
    links.map((link) => {
      const linkedSides = sides.get(link.id)!;
      return [
        link.id,
        {
          start: port(link.id, link.from, linkedSides[0]),
          end: port(link.id, link.to, linkedSides[1]),
          sides: linkedSides,
        },
      ];
    }),
  );
}

function boxAround(point: Point, size: { readonly width: number; readonly height: number }) {
  return { x: point.x - size.width / 2, y: point.y - size.height / 2, ...size };
}

function overlaps(label: GuideMapBox, taken: ReadonlyArray<GuideMapBox>): boolean {
  return taken.some((box) =>
    crossesBox(
      { x: label.x, y: label.y },
      { x: label.x + label.width, y: label.y + label.height },
      box,
    ),
  );
}

function clearOf(label: GuideMapBox, taken: ReadonlyArray<GuideMapBox>): GuideMapBox {
  for (let step = 0; step < 12; step += 1) {
    const offset = Math.ceil(step / 2) * (label.height / 2 + 4) * (step % 2 === 0 ? 1 : -1);
    const candidate = { ...label, y: label.y + offset };
    if (!overlaps(candidate, taken)) return candidate;
  }
  return label;
}

const LABEL_SPOTS = [1 / 2, 1 / 3, 2 / 3, 1 / 6, 5 / 6];

function placeLabel(
  route: ReadonlyArray<Point>,
  otherRoutes: ReadonlyArray<ReadonlyArray<Point>>,
  taken: ReadonlyArray<GuideMapBox>,
): GuideMapBox {
  const spots = [
    labelPoint(route),
    ...route.slice(1).flatMap((to, index) => {
      const from = route[index]!;
      return LABEL_SPOTS.map((share) => ({
        x: from.x + (to.x - from.x) * share,
        y: from.y + (to.y - from.y) * share,
      }));
    }),
  ].map((point) => boxAround(point, COMPONENT_LABEL));
  const free = spots.filter((spot) => !overlaps(spot, taken));
  if (free.length === 0) return clearOf(spots[0]!, taken);
  const linesCovered = (label: GuideMapBox) =>
    otherRoutes.filter((points) =>
      points.slice(1).some((to, index) => crossesBox(points[index]!, to, label)),
    ).length;
  return free.reduce((best, spot) => (linesCovered(spot) < linesCovered(best) ? spot : best));
}

function boundsOf(layout: Omit<GuideMapLayout, "bounds">): GuideMapBox {
  const boxes = [
    ...layout.groups.values(),
    ...layout.cards.values(),
    ...[...layout.links.values()].map((line) => line.label),
  ];
  const x = Math.min(0, ...boxes.map((box) => box.x));
  const y = Math.min(0, ...boxes.map((box) => box.y));
  return {
    x,
    y,
    width: Math.max(0, ...boxes.map((box) => box.x + box.width)) - x,
    height: Math.max(0, ...boxes.map((box) => box.y + box.height)) - y,
  };
}

export function layoutArchitectureMap(map: GuideMap): GuideMapLayout {
  const placed = new Map<string, number>();
  const columnCount = Math.max(0, ...map.groups.map((group) => group.column + 1));
  const systemColumns = Array.from({ length: columnCount }, (_, column) =>
    map.groups
      .filter((group) => group.column === column)
      .map((group) => ({ group, shape: shapeSystem(group, map.links, placed) })),
  );
  const columnHeights = systemColumns.map(
    (column) =>
      column.reduce((total, { shape }) => total + shape.height, 0) +
      Math.max(column.length - 1, 0) * SYSTEM.gapY,
  );
  const height = Math.max(0, ...columnHeights);

  const groups = new Map<string, GuideMapBox>();
  const cards = new Map<string, GuideMapBox>();
  let x = 0;
  systemColumns.forEach((column, columnIndex) => {
    const width = Math.max(0, ...column.map(({ shape }) => shape.width));
    let y = (height - columnHeights[columnIndex]!) / 2;
    for (const { group, shape } of column) {
      groups.set(group.id, { x, y, width, height: shape.height });
      const inner = shape.height - SYSTEM.title - SYSTEM.padding;
      shape.columns.forEach((ids, index) => {
        const top = y + SYSTEM.title + (inner - stackHeight(ids.length)) / 2;
        ids.forEach((id, row) =>
          cards.set(id, {
            x: x + SYSTEM.padding + index * (COMPONENT.width + COMPONENT.gapX),
            y: top + row * (COMPONENT.height + COMPONENT.gapY),
            width: COMPONENT.width,
            height: COMPONENT.height,
          }),
        );
      });
      y += shape.height + SYSTEM.gapY;
    }
    x += width + SYSTEM.gapX;
  });

  const ports = spreadPorts(map.links, cards);
  const boxes = [...cards.values()];
  const routes = map.links.map((link, index) => {
    const { start, end, sides } = ports.get(link.id)!;
    const lane = ((index % 5) - 2) * LANE_STEP;
    return componentRoutes(start, end, sides, lane, boxes).reduce((best, candidate) =>
      routeCost(candidate, boxes) < routeCost(best, boxes) ? candidate : best,
    );
  });
  const links = new Map<string, GuideMapLine>();
  const labels: Array<GuideMapBox> = [];
  map.links.forEach((link, index) => {
    const route = routes[index]!;
    const label = placeLabel(
      route,
      routes.filter((other) => other !== route),
      [...labels, ...boxes],
    );
    labels.push(label);
    links.set(link.id, { path: roundedPath(route), label });
  });
  return { bounds: boundsOf({ groups, cards, links }), groups, cards, links };
}

const NODE = { width: 224, height: 92, gapY: 28, title: 28 } as const;
const NODE_LABEL = { width: 184, height: 60, gapY: 12 } as const;
const NODE_GAP = NODE_LABEL.width + 76;

function spreadDown(
  wanted: ReadonlyArray<{ readonly id: string; readonly y: number }>,
): ReadonlyMap<string, number> {
  const step = NODE_LABEL.height + NODE_LABEL.gapY;
  const sorted = [...wanted].sort((a, b) => a.y - b.y);
  let previous = Number.NEGATIVE_INFINITY;
  const tops = sorted.map(({ y }) => {
    previous = Math.max(y, previous + step);
    return previous;
  });
  const drift =
    sorted.reduce((total, { y }, index) => total + tops[index]! - y, 0) /
    Math.max(sorted.length, 1);
  return new Map(sorted.map(({ id }, index) => [id, tops[index]! - drift]));
}

const CHANGED_GROUP = "changed";

function splitChangedCards(map: GuideMap): ReadonlyMap<string, number> {
  const changed = map.groups.find((group) => group.id === CHANGED_GROUP);
  const ids = changed?.cards.map((card) => card.id) ?? [];
  const steps = callerFirstColumns(ids, map.links);
  const extraColumns = Math.min(Math.max(0, ...steps.values()), 1);
  return new Map(
    map.groups.flatMap((group) =>
      group.cards.map((card) => {
        const extra =
          group === changed
            ? Math.min(steps.get(card.id)!, 1)
            : group.column > (changed?.column ?? 0)
              ? extraColumns
              : 0;
        return [card.id, group.column + extra] as const;
      }),
    ),
  );
}

export function layoutBlastRadiusMap(map: GuideMap): GuideMapLayout {
  const columnOf = splitChangedCards(map);
  const columnCount = Math.max(0, ...columnOf.values()) + 1;
  const changedColumn = map.groups.find((group) => group.id === CHANGED_GROUP)?.column ?? 0;
  const placed = new Map<string, number>();
  const orderColumn = (column: number) => {
    const ordered = map.groups
      .map((group) => ({
        group,
        ids: orderByNeighbours(
          group.cards.map((card) => card.id).filter((id) => columnOf.get(id) === column),
          map.links,
          placed,
        ),
      }))
      .filter(({ ids }) => ids.length > 0);
    ordered.flatMap(({ ids }) => ids).forEach((id, index) => placed.set(id, index));
    return ordered;
  };
  const allColumns = Array.from({ length: columnCount }, (_, column) => column);
  const rightwards = allColumns.slice(changedColumn).map(orderColumn);
  const columns = [...allColumns.slice(0, changedColumn).map(orderColumn), ...rightwards];
  const groupHeight = (count: number) => NODE.title + count * (NODE.height + NODE.gapY);
  const columnHeights = columns.map((column) =>
    column.reduce((total, { ids }) => total + groupHeight(ids.length), 0),
  );
  const height = Math.max(0, ...columnHeights);
  const groups = new Map<string, GuideMapBox>();
  const cards = new Map<string, GuideMapBox>();
  const columnX = (column: number) => column * (NODE.width + NODE_GAP);
  columns.forEach((column, columnIndex) => {
    const x = columnX(columnIndex);
    let y = (height - columnHeights[columnIndex]!) / 2;
    for (const { group, ids } of column) {
      if (!groups.has(group.id)) {
        groups.set(group.id, { x, y, width: NODE.width, height: NODE.title });
      }
      ids.forEach((id, index) =>
        cards.set(id, {
          x,
          y: y + NODE.title + index * (NODE.height + NODE.gapY),
          width: NODE.width,
          height: NODE.height,
        }),
      );
      y += groupHeight(ids.length);
    }
  });

  const gapOf = (link: GuideMapLink) => {
    const from = columnOf.get(link.from)!;
    const to = columnOf.get(link.to)!;
    return from === to ? Math.min(from, Math.max(columnCount - 2, 0)) : Math.min(from, to);
  };
  const labelTops = new Map(
    Array.from({ length: Math.max(columnCount - 1, 1) }, (_, gap) =>
      spreadDown(
        map.links
          .filter((link) => gapOf(link) === gap)
          .map((link) => ({
            id: link.id,
            y:
              (center(cards.get(link.from)!).y + center(cards.get(link.to)!).y) / 2 -
              NODE_LABEL.height / 2,
          })),
      ),
    ).flatMap((tops) => [...tops]),
  );
  const passColumn = passBetweenCards(
    columns.map((column, index) => ({
      x: columnX(index),
      boxes: column.flatMap(({ group, ids }) => [
        ...(groups.get(group.id)!.x === columnX(index) ? [groups.get(group.id)!] : []),
        ...ids.map((id) => cards.get(id)!),
      ]),
    })),
  );
  const links = new Map(
    map.links.map((link) => {
      const from = cards.get(link.from)!;
      const to = cards.get(link.to)!;
      const gap = gapOf(link);
      const label = {
        x: columnX(gap) + NODE.width + (NODE_GAP - NODE_LABEL.width) / 2,
        y: labelTops.get(link.id)!,
        width: NODE_LABEL.width,
        height: NODE_LABEL.height,
      };
      const middle = center(label).y;
      if (from.x === to.x) {
        const besideLabel = from.x < label.x;
        const cardX = besideLabel ? from.x + from.width : from.x;
        const labelX = besideLabel ? label.x : label.x + label.width;
        const nudge = NODE_LABEL.height / 4;
        const leave = [
          { x: cardX, y: center(from).y - nudge },
          { x: labelX, y: middle - nudge },
        ];
        const enter = [
          { x: labelX, y: middle + nudge },
          { x: cardX, y: center(to).y + nudge },
        ];
        return [link.id, { path: `${straightPath(leave)} ${straightPath(enter)}`, label }] as const;
      }
      const [left, right] = from.x < to.x ? [from, to] : [to, from];
      const intoLabel = [
        { x: left.x + left.width, y: center(left).y },
        { x: label.x, y: middle },
      ];
      const labelEnd = { x: label.x + label.width, y: middle };
      const outOfLabel = [labelEnd];
      const end = { x: right.x, y: center(right).y };
      for (let column = gap + 1; columnX(column) < right.x; column += 1) {
        outOfLabel.push(...passColumn(column, outOfLabel.at(-1)!, end));
      }
      outOfLabel.push(end);
      const legs =
        left === from ? [intoLabel, outOfLabel] : [outOfLabel.reverse(), intoLabel.reverse()];
      return [link.id, { path: legs.map(straightPath).join(" "), label }] as const;
    }),
  );
  return { bounds: boundsOf({ groups, cards, links }), groups, cards, links };
}

const straightPath = (points: ReadonlyArray<Point>) =>
  points.map(({ x, y }, index) => `${index === 0 ? "M" : "L"} ${x} ${y}`).join(" ");

const LINK_SPACING = 6;

function passBetweenCards(
  columns: ReadonlyArray<{ readonly x: number; readonly boxes: ReadonlyArray<GuideMapBox> }>,
) {
  const linksThrough = new Map<string, number>();
  return (column: number, from: Point, to: Point): ReadonlyArray<Point> => {
    const { x, boxes } = columns[column]!;
    const sorted = [...boxes].sort((a, b) => a.y - b.y);
    const openings = [
      sorted[0]!.y - NODE.gapY / 2,
      ...sorted.flatMap((box, index) => {
        const bottom = box.y + box.height;
        const next = sorted[index + 1];
        if (next === undefined) return [bottom + NODE.gapY / 2];
        return next.y - bottom < NODE.gapY ? [] : [(bottom + next.y) / 2];
      }),
    ];
    const straightAt = from.y + ((to.y - from.y) * (x + NODE.width / 2 - from.x)) / (to.x - from.x);
    const opening = openings.reduce((best, candidate) =>
      Math.abs(candidate - straightAt) < Math.abs(best - straightAt) ? candidate : best,
    );
    const key = `${column}:${opening}`;
    const before = linksThrough.get(key) ?? 0;
    linksThrough.set(key, before + 1);
    const y = opening + ([0, -1, 1, -2, 2][before % 5] ?? 0) * LINK_SPACING;
    return [
      { x, y },
      { x: x + NODE.width, y },
    ];
  };
}
