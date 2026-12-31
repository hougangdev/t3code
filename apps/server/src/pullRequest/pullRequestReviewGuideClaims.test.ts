import type { ReviewGuideGenerationResult } from "@t3tools/provider-core/server/textGeneration";
import { expect, it } from "vite-plus/test";

import { claimsIn, splitClaims, withoutWrongClaims } from "./pullRequestReviewGuideClaims.ts";

type Answer = Partial<ReviewGuideGenerationResult>;

type Verdict = NonNullable<ReviewGuideGenerationResult["checkedClaims"]>[number];

const wrong = (
  id: string,
  correction: string | null,
  status: Verdict["status"] = null,
  signalApplies: Verdict["signalApplies"] = null,
): Verdict => ({ id, verdict: "wrong", correction, status, signalApplies });
const idOf = (answer: Answer, text: string) =>
  Object.entries(claimsIn(answer)).find(([, claim]) => JSON.stringify(claim).includes(text))![0];

const files: Answer = {
  fileReviews: [
    {
      path: "src/retry.ts",
      purpose: "Sends requests.",
      change: "Retries nine times.",
      signals: [
        { kind: "logic", note: "counts attempts" },
        { kind: "auth", note: "resends the token" },
        { kind: "public-api", note: "18 callers wait longer" },
      ],
      callers: [],
      lines: [],
    },
  ],
};

const node = (id: string, role: "changed" | "dependent") => ({
  id,
  name: `${id} name`,
  kind: "function",
  role,
  summary: `${id} summary`,
  path: null,
});
const uses: Answer = {
  blastRadius: {
    nodes: [node("retry", "changed"), node("client", "dependent"), node("page", "dependent")],
    links: [
      { from: "client", to: "retry", label: "calls it", citation: null },
      { from: "page", to: "retry", label: "shows it", citation: null },
    ],
  },
};

it("corrects a wrong statement and drops a signal that does not apply", () => {
  const checked = withoutWrongClaims(files, [
    wrong(idOf(files, "nine times"), "Retries three times."),
    wrong(idOf(files, "resends the token"), null),
    wrong(idOf(files, "18 callers"), "22 callers wait longer"),
  ]);
  expect(checked.fileReviews?.[0]).toMatchObject({
    change: "Retries three times.",
    signals: [
      { kind: "logic", note: "counts attempts" },
      { kind: "public-api", note: "22 callers wait longer" },
    ],
  });
});

it("drops a signal that does not apply whatever the check says about its note", () => {
  const checked = withoutWrongClaims(files, [
    wrong(idOf(files, "counts attempts"), "Repeats the old count; no new decision.", null, false),
    {
      ...wrong(idOf(files, "resends the token"), null, null, false),
      verdict: "misleading" as const,
    },
    wrong(idOf(files, "18 callers"), "22 callers wait longer", null, true),
  ]);
  expect(checked.fileReviews?.[0]?.signals).toEqual([
    { kind: "public-api", note: "22 callers wait longer" },
  ]);
});

it("removes a wrong connection together with the part it was the only reason for", () => {
  const checked = withoutWrongClaims(uses, [
    wrong(idOf(uses, "shows it"), "Shows another part.", "added"),
    wrong(idOf(uses, "client summary"), "Waits longer."),
  ]);
  expect(checked.blastRadius?.nodes.map(({ id, summary }) => [id, summary])).toEqual([
    ["retry", "retry summary"],
    ["client", "Waits longer."],
  ]);
  expect(checked.blastRadius?.links.map(({ from }) => from)).toEqual(["client"]);
});

it("corrects a part or connection wrongly shown as new", () => {
  const component = (id: string) => ({
    id,
    systemId: "app",
    name: `${id} name`,
    kind: "service",
    summary: `${id} summary`,
    status: "added" as const,
    paths: [],
  });
  const system: Answer = {
    architecture: {
      systems: [{ id: "app", name: "App" }],
      components: [component("retry"), component("client")],
      links: [{ from: "client", to: "retry", label: "calls it", status: "added" }],
    },
  };
  const checked = withoutWrongClaims(system, [
    wrong(idOf(system, "client summary"), "client summary", "changed"),
    wrong(idOf(system, "calls it"), null, "unchanged"),
  ]);
  expect(checked.architecture?.components.map(({ id, status }) => [id, status])).toEqual([
    ["retry", "added"],
    ["client", "changed"],
  ]);
  expect(checked.architecture?.links).toEqual([
    { from: "client", to: "retry", label: "calls it", status: "unchanged" },
  ]);
});

it("drops a place that looks the same as before, and says so when none is left", () => {
  const place = (id: string) => ({
    id,
    name: `${id} page`,
    kind: "Web page",
    status: "changed" as const,
    summary: `${id} shows a badge`,
    howToOpen: "",
    paths: [],
  });
  const places: Answer = {
    visualChanges: { reason: "", places: [place("members"), place("billing")] },
  };
  const members = wrong(idOf(places, "members shows"), null);
  const billing = wrong(idOf(places, "billing shows"), null);
  expect(withoutWrongClaims(places, [members]).visualChanges).toEqual({
    reason: "",
    places: [place("billing")],
  });
  expect(withoutWrongClaims(places, [members, billing]).visualChanges).toEqual({
    reason: "The places first thought to change look the same as before.",
    places: [],
  });
});

it("keeps a part whose only connection points nowhere when nothing was wrong", () => {
  const dangling: Answer = {
    blastRadius: {
      nodes: [node("retry", "changed"), node("client", "dependent")],
      links: [{ from: "client", to: "missing", label: "calls it", citation: null }],
    },
  };
  expect(withoutWrongClaims(dangling, []).blastRadius?.nodes).toEqual(dangling.blastRadius?.nodes);
});

it("checks the first of two parts with the same id, the one the review keeps", () => {
  const first = node("retry", "changed");
  const claims = claimsIn({
    blastRadius: { nodes: [first, { ...first, summary: "a repeat" }], links: [] },
  });
  expect(Object.values(claims)).toMatchObject([{ summary: "retry summary" }]);
});

it("keeps what the check calls misleading or never answers", () => {
  const verdicts = [
    { ...wrong(idOf(files, "nine times"), "Other"), verdict: "misleading" as const },
  ];
  expect(withoutWrongClaims(files, verdicts)).toEqual(files);
  expect(withoutWrongClaims(uses, [])).toEqual(uses);
  expect(withoutWrongClaims({ blastRadius: null }, [])).toEqual({ blastRadius: null });
});

it("splits many claims between agents without losing one", () => {
  const claims = Object.fromEntries(Array.from({ length: 50 }, (_, index) => [`${index}`, {}]));
  const split = splitClaims(claims);
  expect(split.map((part) => Object.keys(part).length)).toEqual([17, 17, 16]);
  expect(Object.assign({}, ...split)).toEqual(claims);
  expect(splitClaims({})).toEqual([]);
});
