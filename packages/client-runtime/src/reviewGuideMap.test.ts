import type {
  PullRequestReviewGuide,
  PullRequestReviewGuideArchitecture,
  PullRequestReviewGuideBlastRadius,
} from "@t3tools/contracts/pullRequestReviewGuide";
import { expect, it } from "vite-plus/test";

import {
  architectureMap,
  blastRadiusMap,
  firstStopShowing,
  guideViews,
  layoutGuideMap,
  stepGuideView,
  stopNumbersNeeding,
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
  expect(guideViews(olderGuide)).toEqual([0, 1, 2]);
  expect(guideViews({ ...olderGuide, overview: "Adds retries.", blastRadius: null })).toEqual([
    "overview",
    "blast-radius",
    0,
    1,
    2,
  ]);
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

it("lays groups side by side when they fit and stacks them inside a narrow width", () => {
  const map = blastRadiusMap(blastRadius);
  const wide = layoutGuideMap(map, 1200);
  const [clock, retry, client] = ["clock", "retry", "client"].map((id) => wide.cards.get(id)!);
  expect(clock!.y).toBe(retry!.y);
  expect(clock!.x).toBeLessThan(retry!.x);
  expect(retry!.x).toBeLessThan(client!.x);

  const narrow = layoutGuideMap(map, 360);
  expect(narrow.width).toBe(360);
  for (const card of narrow.cards.values()) expect(card.x + card.width).toBeLessThanOrEqual(360);
  expect(narrow.cards.get("clock")!.y).toBeLessThan(narrow.cards.get("retry")!.y);
  expect(narrow.cards.get("retry")!.y).toBeLessThan(narrow.cards.get("client")!.y);
});
