import type {
  PullRequestReviewGuide,
  PullRequestReviewGuideArchitecture,
  PullRequestReviewGuideBlastRadius,
} from "@t3tools/contracts/pullRequestReviewGuide";
import { describe, expect, it } from "vite-plus/test";

import {
  architectureMap,
  blastRadiusMap,
  firstStopShowing,
  guideViews,
  layoutArchitectureMap,
  layoutBlastRadiusMap,
  stackTests,
  type GuideMapBox,
  stepGuideView,
  stopNumbersNeeding,
  visualChangesState,
} from "./reviewGuideMap.ts";

const stop = (path: string, buildsOn?: ReadonlyArray<number>) => ({
  title: path,
  summary: "",
  attention: null,
  excerpts: [],
  files: [{ path, note: "" }],
  notes: [],
  questions: [],
  ...(buildsOn === undefined ? {} : { buildsOn }),
});

const olderGuide = {
  headSha: "head",
  generatedAt: "2026-11-07T00:00:00.000Z",
  modelSelection: { instanceId: "codex", model: "gpt-6.1-sol" },
  stops: [stop("schema.ts"), stop("service.ts", [1]), stop("route.ts", [1, 2])],
} as unknown as PullRequestReviewGuide;

const part = (
  id: string,
  systemId: string,
  status: PullRequestReviewGuideArchitecture["components"][number]["status"],
) => ({ id, systemId, name: id, kind: "module", summary: "", status, paths: [] });

const architecture: PullRequestReviewGuideArchitecture = {
  systems: [
    { id: "server", name: "Server" },
    { id: "web", name: "Web" },
  ],
  components: [
    part("panel", "web", "changed"),
    part("route", "server", "added"),
    part("poller", "server", "removed"),
  ],
  links: [
    { from: "panel", to: "route", label: "calls", status: "added" },
    { from: "panel", to: "poller", label: "waits on", status: "removed" },
  ],
};

const node = (id: string, role: PullRequestReviewGuideBlastRadius["nodes"][number]["role"]) => ({
  id,
  name: id,
  kind: "function",
  role,
  summary: "",
  path: `${id}.ts`,
});

const blastRadius: PullRequestReviewGuideBlastRadius = {
  nodes: [node("clock", "dependency"), node("retry", "changed"), node("client", "dependent")],
  links: [
    { from: "retry", to: "clock", label: "reads", citation: null },
    { from: "client", to: "retry", label: "calls", citation: null },
  ],
};

it("puts the maps before the stops and leaves them out of a guide written without them", () => {
  expect(guideViews(olderGuide, false)).toEqual([0, 1, 2]);
  expect(guideViews({ ...olderGuide, fileReviews: [] }, false)).toContain("overview");
  expect(
    guideViews({ ...olderGuide, overview: "Adds retries.", blastRadius: null }, false),
  ).toEqual(["overview", "blast-radius", 0, 1, 2]);
});

describe("visualChangesState", () => {
  const place = {
    id: "members",
    name: "Members page",
    kind: "Web page",
    status: "changed" as const,
    summary: "Shows a badge.",
    howToOpen: "/members",
    paths: ["members.tsx"],
  };
  const check = {
    headSha: "head",
    compared: ["Members page"],
    notOpened: [],
    changes: [],
  };
  const expected = { visualChanges: { reason: "", places: [place] } };
  const none = { visualChanges: { reason: "Only changes retries.", places: [] } };

  it("never calls a change invisible when no part or picture says so", () => {
    expect(visualChangesState({}, null, "head")).toEqual({ _tag: "NotWritten" });
    expect(visualChangesState(expected, null, "head")).toEqual({
      _tag: "NotChecked",
      placesWithoutPicture: [place],
    });
    expect(visualChangesState(none, null, "head")).toEqual({
      _tag: "NothingToSee",
      reason: "Only changes retries.",
    });
  });

  it("trusts pictures over what the code reader expected", () => {
    expect(visualChangesState(none, check, "head")).toMatchObject({
      _tag: "Checked",
      stale: false,
    });
    expect(visualChangesState({}, check, "pushed")).toMatchObject({ _tag: "Checked", stale: true });
    expect(visualChangesState(expected, check, "head")).toMatchObject({
      placesWithoutPicture: [place],
    });
    const change = {
      title: "Badge",
      placeIds: ["members"],
      paths: [],
      alsoOn: [],
      before: null,
      after: null,
    };
    expect(visualChangesState(expected, { ...check, changes: [change] }, "head")).toMatchObject({
      placesWithoutPicture: [],
    });
  });

  it("opens only when there is something to look at", () => {
    const guide = { ...olderGuide, overview: "Adds a badge.", blastRadius: null };
    expect(guideViews(guide, true).slice(0, 3)).toEqual([
      "overview",
      "visual-changes",
      "blast-radius",
    ]);
    expect(guideViews(guide, false)).not.toContain("visual-changes");
  });
});

it("steps between the maps and the stops and stays put at either end", () => {
  const views = ["overview", "architecture", 0, 1] as const;
  expect(stepGuideView(views, "architecture", 1)).toBe(0);
  expect(stepGuideView(views, 0, -1)).toBe("architecture");
  expect(stepGuideView(views, "overview", -1)).toBe("overview");
  expect(stepGuideView(views, 1, 1)).toBe(1);
});

it("finds the stops that build on a stop and the first stop that shows a file", () => {
  expect(stopNumbersNeeding(olderGuide.stops, 1)).toEqual([2, 3]);
  expect(stopNumbersNeeding(olderGuide.stops, 3)).toEqual([]);
  expect(firstStopShowing(olderGuide.stops, ["elsewhere.ts", "service.ts"])).toBe(1);
  expect(firstStopShowing(olderGuide.stops, ["elsewhere.ts"])).toBeNull();
});

it("shows the parts and connections that existed before, and those that exist after", () => {
  const shown = (view: "changes" | "before" | "after") => {
    const map = architectureMap(architecture, view);
    return {
      cards: map.groups.flatMap((group) => group.cards.map((card) => [card.id, card.status])),
      links: map.links.map((link) => link.label),
    };
  };
  expect(shown("changes").links).toEqual(["calls", "waits on"]);
  expect(shown("before")).toEqual({
    cards: [
      ["poller", "unchanged"],
      ["panel", "unchanged"],
    ],
    links: ["waits on"],
  });
  expect(shown("after")).toEqual({
    cards: [
      ["route", "unchanged"],
      ["panel", "unchanged"],
    ],
    links: ["calls"],
  });
});

it("places a caller's system before the system it calls, even when systems call each other", () => {
  const columns = (links: PullRequestReviewGuideArchitecture["links"]) =>
    Object.fromEntries(
      architectureMap({ ...architecture, links }, "changes").groups.map((group) => [
        group.id,
        group.column,
      ]),
    );
  expect(columns(architecture.links)).toEqual({ web: 0, server: 1 });
  const back = { from: "route", to: "panel", label: "pushes to", status: "added" } as const;
  expect(new Set(Object.values(columns([...architecture.links, back]))).size).toBe(2);
});

const overlap = (a: GuideMapBox, b: GuideMapBox) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const expectNoOverlap = (boxes: ReadonlyArray<GuideMapBox>) => {
  boxes.forEach((box, index) => {
    for (const other of boxes.slice(index + 1)) expect(overlap(box, other)).toBe(false);
  });
};

it("lays the blast radius out from what uses the change to what the change uses", () => {
  const layout = layoutBlastRadiusMap(blastRadiusMap(blastRadius));
  const [client, retry, clock] = ["client", "retry", "clock"].map((id) => layout.cards.get(id)!);
  expect(client!.x + client!.width).toBeLessThan(retry!.x);
  expect(retry!.x + retry!.width).toBeLessThan(clock!.x);
  expectNoOverlap([
    ...layout.cards.values(),
    ...[...layout.links.values()].map((line) => line.label),
  ]);
});

it("leads a link around the cards between its two ends", () => {
  const map = blastRadiusMap({
    nodes: [
      node("page", "dependent"),
      node("client", "dependent"),
      node("retry", "changed"),
      node("wait", "changed"),
      node("clock", "dependency"),
    ],
    links: [
      { from: "retry", to: "wait", label: "calls", citation: null },
      { from: "page", to: "wait", label: "calls", citation: null },
      { from: "client", to: "wait", label: "calls", citation: null },
      { from: "client", to: "clock", label: "reads", citation: null },
    ],
  });
  const layout = layoutBlastRadiusMap(map);
  const crossed = map.links.flatMap((link) => {
    const legs = layout.links.get(link.id)!.path.split("M ").slice(1);
    const segments = legs.flatMap((leg) => {
      const points = leg
        .trim()
        .split(" L ")
        .map((point) => point.split(" ").map(Number) as [number, number]);
      return points.slice(1).map((to, index) => [points[index]!, to] as const);
    });
    const inside = ([x, y]: readonly [number, number]) =>
      [...layout.cards].flatMap(([id, box]) =>
        x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height ? [id] : [],
      );
    return segments.flatMap(([from, to]) =>
      Array.from({ length: 99 }, (_, step) => (step + 1) / 100).flatMap((share) =>
        inside([from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share]),
      ),
    );
  });
  expect(crossed).toEqual([]);
});

it("starts the blast radius at the change when nothing uses it", () => {
  const map = blastRadiusMap({
    nodes: blastRadius.nodes.filter((entry) => entry.role !== "dependent"),
    links: blastRadius.links.slice(0, 1),
  });
  expect(layoutBlastRadiusMap(map).cards.get("retry")!.x).toBe(0);
});

it("stacks several tests into one card and keeps a single test as it is", () => {
  const citation = { path: "a.test.ts", start: 3, end: 3, code: "retry();" };
  const tested = (count: number) =>
    blastRadiusMap({
      nodes: [
        ...blastRadius.nodes,
        ...Array.from({ length: count }, (_, index) => node(`test${index}`, "test")),
      ],
      links: Array.from({ length: count }, (_, index) => ({
        from: `test${index}`,
        to: "retry",
        label: `checks ${index}`,
        citation: index === 1 ? citation : null,
      })),
    });
  expect(stackTests(tested(1))).toEqual(tested(1));

  const stacked = stackTests(tested(3));
  const tests = stacked.groups.find((group) => group.id === "test")!.cards;
  expect(tests.map((card) => [card.name, card.stacked])).toEqual([["3 tests", true]]);
  expect(stacked.links).toHaveLength(1);
  expect(stacked.links[0]).toMatchObject({ to: "retry", citation });
});

it("keeps architecture parts apart and inside their system", () => {
  const map = architectureMap(architecture, "changes");
  const layout = layoutArchitectureMap(map);
  expectNoOverlap([...layout.cards.values()]);
  expectNoOverlap([...layout.groups.values()]);
  for (const group of map.groups) {
    const system = layout.groups.get(group.id)!;
    for (const { id } of group.cards) {
      const card = layout.cards.get(id)!;
      expect(card.x).toBeGreaterThan(system.x);
      expect(card.x + card.width).toBeLessThan(system.x + system.width);
      expect(card.y).toBeGreaterThan(system.y);
      expect(card.y + card.height).toBeLessThan(system.y + system.height);
    }
  }
});

const segmentsOf = (path: string) => {
  const points = [...path.matchAll(/[MLQ] ([^MLQ]+)/gu)].map(([, numbers]) => {
    const [x, y] = numbers!.trim().split(" ").map(Number).slice(-2);
    return { x: x!, y: y! };
  });
  return points.slice(1).map((to, index) => ({ from: points[index]!, to }));
};

it("keeps a connection's label off the lines of other connections", () => {
  const map = architectureMap(
    {
      systems: [{ id: "app", name: "App" }],
      components: ["column", "formatter", "task"].map((id) => part(id, "app", "changed")),
      links: [
        { from: "column", to: "formatter", label: "formats with", status: "added" },
        { from: "column", to: "task", label: "reads", status: "added" },
        { from: "formatter", to: "task", label: "reads", status: "unchanged" },
      ],
    },
    "changes",
  );
  const layout = layoutArchitectureMap(map);
  const covered = map.links.flatMap(({ id }) => {
    const { label } = layout.links.get(id)!;
    return map.links.flatMap((other) =>
      other.id !== id &&
      segmentsOf(layout.links.get(other.id)!.path).some(({ from, to }) =>
        overlap(label, {
          x: Math.min(from.x, to.x),
          y: Math.min(from.y, to.y),
          width: Math.abs(from.x - to.x),
          height: Math.abs(from.y - to.y),
        }),
      )
        ? [`${id} covers ${other.id}`]
        : [],
    );
  });
  expect(covered).toEqual([]);
  expectNoOverlap([
    ...layout.cards.values(),
    ...[...layout.links.values()].map((line) => line.label),
  ]);
});

it("draws every connection of the before and after views from the layout of what changed", () => {
  const layout = layoutArchitectureMap(architectureMap(architecture, "changes"));
  for (const view of ["before", "after"] as const) {
    const map = architectureMap(architecture, view);
    expect(map.links.every((link) => layout.links.has(link.id))).toBe(true);
  }
});
