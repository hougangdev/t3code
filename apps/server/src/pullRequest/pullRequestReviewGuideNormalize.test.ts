import { describe, expect, it } from "vite-plus/test";
import type { PullRequestReviewGuideStop } from "@t3tools/contracts/pullRequestReviewGuide";
import type { ReviewGuideGenerationResult } from "@t3tools/provider-core/server/textGeneration";

import {
  moreCompleteAnswer,
  normalizeReviewGuide,
  parseReviewGuideChange,
  repositoryPathCheck,
  unfinishedIn,
} from "./pullRequestReviewGuideNormalize.ts";

const patch = [
  "diff --git a/src/a.ts b/src/a.ts",
  "index 1111111..2222222 100644",
  "--- a/src/a.ts",
  "+++ b/src/a.ts",
  "@@ -9,0 +10,5 @@ export const x = 1;",
  "+added",
  "@@ -30 +34,0 @@ function y() {",
  "-removed",
  "@@ -35,0 +40,20 @@",
  "+added",
  "diff --git a/src/gone.ts b/src/gone.ts",
  "deleted file mode 100644",
  "--- a/src/gone.ts",
  "+++ /dev/null",
  "@@ -1,20 +0,0 @@",
  "-removed",
  "diff --git a/docs/readme.md b/docs/readme.md",
  "--- a/docs/readme.md",
  "+++ b/docs/readme.md",
  "@@ -2,0 +3 @@",
  "+added",
  "",
].join("\n");
const change = parseReviewGuideChange("src/a.ts\0src/gone.ts\0docs/readme.md\0", patch);

const stop = (overrides: Partial<PullRequestReviewGuideStop>): PullRequestReviewGuideStop => ({
  title: "Stop",
  summary: "",
  attention: null,
  excerpts: [],
  files: [],
  notes: [],
  questions: [],
  ...overrides,
});

const guide = (overrides: Partial<ReviewGuideGenerationResult>): ReviewGuideGenerationResult => ({
  stops: [],
  ...overrides,
});

const excerpt = (path: string, start: number, end: number, side: "new" | "old" = "new") => ({
  path,
  side,
  start,
  end,
  caption: "",
});

describe("parseReviewGuideChange", () => {
  it("reads each side's hunks, keying a deleted file by its old path", () => {
    expect(change.files).toEqual(["src/a.ts", "src/gone.ts", "docs/readme.md"]);
    expect(change.hunks.get("src/a.ts")).toEqual({
      new: [
        { start: 10, end: 14 },
        { start: 40, end: 59 },
      ],
      old: [{ start: 30, end: 30 }],
    });
    expect(change.hunks.get("src/gone.ts")).toEqual({ new: [], old: [{ start: 1, end: 20 }] });
    expect(change.hunks.get("docs/readme.md")).toEqual({ new: [{ start: 3, end: 3 }], old: [] });
  });

  it("reads a CRLF patch the same as an LF one", () => {
    const crlf = parseReviewGuideChange("", patch.replaceAll("\n", "\r\n"));
    expect(crlf.hunks).toEqual(change.hunks);
  });
});

describe("normalizeReviewGuide", () => {
  it("clamps excerpts to changed lines, merges touching ones, and caps their length", () => {
    const result = normalizeReviewGuide(
      guide({
        stops: [
          stop({
            excerpts: [
              excerpt("src/a.ts", 5, 12),
              excerpt("src/a.ts", 13, 14),
              excerpt("src/a.ts", 38, 80),
              excerpt("src/a.ts", 20, 25),
              excerpt("src/gone.ts", 2, 8, "old"),
            ],
            files: [{ path: "docs/readme.md", note: "" }],
          }),
        ],
      }),
      change,
    );
    expect(result.stops[0]?.excerpts).toEqual([
      excerpt("src/a.ts", 10, 14),
      excerpt("src/a.ts", 40, 59),
      excerpt("src/gone.ts", 2, 8, "old"),
    ]);
    expect(result.stops[0]?.files).toEqual([{ path: "docs/readme.md" }]);
    expect(result.stops).toHaveLength(1);
  });

  it("keeps neighbouring summaries apart and combines overlapping ones", () => {
    const summarised = (start: number, end: number, complexity: "high" | "low") => ({
      ...excerpt("src/a.ts", start, end),
      summary: `Lines ${start} to ${end}.`,
      complexity,
    });
    const excerptsOf = (excerpts: PullRequestReviewGuideStop["excerpts"]) =>
      normalizeReviewGuide(guide({ stops: [stop({ excerpts })] }), change).stops[0]?.excerpts;

    expect(excerptsOf([summarised(40, 44, "low"), summarised(45, 50, "high")])).toEqual([
      summarised(40, 44, "low"),
      summarised(45, 50, "high"),
    ]);
    expect(excerptsOf([summarised(40, 46, "low"), summarised(45, 50, "high")])).toEqual([
      {
        ...summarised(40, 50, "high"),
        summary: "Lines 40 to 46. Lines 45 to 50.",
      },
    ]);
  });

  it("puts a summary that spans two hunks on the first one only", () => {
    const spanning = { ...excerpt("src/a.ts", 10, 59), summary: "Adds both.", complexity: "low" };
    const result = normalizeReviewGuide(
      guide({ stops: [stop({ excerpts: [spanning as never] })] }),
      change,
    );
    expect(result.stops[0]?.excerpts).toEqual([
      { ...excerpt("src/a.ts", 10, 14), summary: "Adds both.", complexity: "low" },
      excerpt("src/a.ts", 40, 59),
    ]);
  });

  it("keeps one row per file, taking the first note a repeat offers", () => {
    const result = normalizeReviewGuide(
      guide({
        stops: [
          stop({
            files: [
              { path: "docs/readme.md", note: " " },
              { path: "src/gone.ts" },
              { path: "docs/readme.md", note: "Explains the flag" },
              { path: "docs/readme.md", note: "Later note" },
            ],
          }),
          stop({ title: "Again", files: [{ path: "docs/readme.md" }] }),
        ],
      }),
      change,
    );
    expect(result.stops.map((s) => s.files)).toEqual([
      [{ path: "docs/readme.md", note: "Explains the flag" }, { path: "src/gone.ts" }],
      [],
      [{ path: "src/a.ts" }],
    ]);
  });

  it("puts changed files the tour left out into a closing stop", () => {
    const result = normalizeReviewGuide(
      guide({ stops: [stop({ excerpts: [excerpt("src/a.ts", 10, 12)] })] }),
      change,
    );
    expect(result.stops.at(-1)).toMatchObject({
      title: "Other files",
      files: [{ path: "src/gone.ts" }, { path: "docs/readme.md" }],
    });
  });

  it("renumbers the stops a stop builds on when an untitled one is dropped", () => {
    const result = normalizeReviewGuide(
      guide({
        stops: [
          stop({ title: "Contract", why: "Everything reads it.", buildsOn: [] }),
          stop({ title: " " }),
          stop({ title: "Service", why: " ", buildsOn: [3, 1, 1, 2, 9] }),
          stop({ title: "Panel", buildsOn: [4, 3, 1] }),
        ],
      }),
      change,
    );
    expect(result.stops.map(({ title, why, buildsOn }) => ({ title, why, buildsOn }))).toEqual([
      { title: "Contract", why: "Everything reads it.", buildsOn: [] },
      { title: "Service", why: undefined, buildsOn: [1] },
      { title: "Panel", why: undefined, buildsOn: [1, 2] },
      { title: "Other files", why: undefined, buildsOn: undefined },
    ]);
  });

  it("drops architecture and blast radius entries that point at nothing", () => {
    const component = {
      systemId: "server",
      kind: "Service",
      summary: "",
      status: "changed" as const,
      paths: ["src/a.ts", "src/", "src/invented.ts", ""],
    };
    const node = { kind: "", summary: "", path: "src/a.ts", role: "changed" as const };
    const result = normalizeReviewGuide(
      guide({
        architecture: {
          systems: [
            { id: "server", name: "Server" },
            { id: "empty", name: "Empty" },
          ],
          components: [
            { ...component, id: "guide", name: "Guide" },
            { ...component, id: "guide", name: "Repeat" },
            { ...component, id: "lost", name: "Lost", systemId: "nowhere" },
          ],
          links: [{ from: "guide", to: "lost", label: "", status: "added" }],
        },
        blastRadius: {
          nodes: [
            { ...node, id: "a", name: "a" },
            { ...node, id: "b", name: "b", role: "dependent", path: "src/invented.ts" },
            { ...node, id: "c", name: "c", role: "dependent", path: "docs/readme.md" },
          ],
          links: [
            { from: "b", to: "a", label: "calls", citation: { path: "b.ts", start: 2, end: 3 } },
            {
              from: "b",
              to: "a",
              label: "past the end",
              citation: { path: "b.ts", start: 9, end: 9 },
            },
            { from: "b", to: "a", label: "no file", citation: { path: "c.ts", start: 1, end: 1 } },
            { from: "b", to: "gone", label: "", citation: null },
          ],
        },
      }),
      change,
      new Map([["b.ts", ["one", "two", "three", "four"]]]),
      repositoryPathCheck(["src/a.ts"], change),
    );
    expect(result.architecture).toEqual({
      systems: [{ id: "server", name: "Server" }],
      components: [{ ...component, id: "guide", name: "Guide", paths: ["src/a.ts", "src/"] }],
      links: [],
    });
    expect(result.blastRadius?.nodes.map(({ role, path }) => [role, path])).toEqual([
      ["changed", "src/a.ts"],
      ["dependent", null],
      ["changed", "docs/readme.md"],
    ]);
    expect(result.blastRadius?.links).toEqual([
      {
        from: "b",
        to: "a",
        label: "calls",
        citation: { path: "b.ts", start: 2, end: 3, code: "two\nthree" },
      },
      { from: "b", to: "a", label: "past the end", citation: null },
      { from: "b", to: "a", label: "no file", citation: null },
    ]);
  });

  it("corrects architecture statuses that contradict the change", () => {
    const component = {
      systemId: "server",
      kind: "Service",
      summary: "",
      status: "unchanged" as const,
      paths: ["src/other.ts"],
    };
    const { architecture } = normalizeReviewGuide(
      guide({
        architecture: {
          systems: [{ id: "server", name: "Server" }],
          components: [
            { ...component, id: "touched", name: "Touched", paths: ["src/a.ts"] },
            { ...component, id: "other", name: "Other" },
            { ...component, id: "new", name: "New", status: "added" },
            { ...component, id: "old", name: "Old", status: "removed" },
          ],
          links: [
            { from: "touched", to: "new", label: "calls", status: "unchanged" },
            { from: "touched", to: "old", label: "called", status: "changed" },
            { from: "touched", to: "other", label: "reads", status: "unchanged" },
          ],
        },
      }),
      change,
    );
    expect(architecture?.components.map(({ id, status }) => [id, status])).toEqual([
      ["touched", "changed"],
      ["other", "unchanged"],
      ["new", "added"],
      ["old", "removed"],
    ]);
    expect(architecture?.links.map(({ to, status }) => [to, status])).toEqual([
      ["new", "added"],
      ["old", "removed"],
      ["other", "unchanged"],
    ]);
  });

  it.each(["src/a.ts", "src/"])("leaves a part unchanged when another part at %s changed", (at) => {
    const component = { systemId: "app", kind: "Class", summary: "", paths: ["src/a.ts"] };
    const node = { kind: "class", summary: "", path: "src/a.ts" };
    const { architecture, blastRadius } = normalizeReviewGuide(
      guide({
        architecture: {
          systems: [{ id: "app", name: "App" }],
          components: [
            { ...component, id: "task", name: "Task", status: "unchanged" },
            { ...component, id: "column", name: "Column", status: "added", paths: [at] },
          ],
          links: [{ from: "column", to: "task", label: "reads", status: "added" }],
        },
        blastRadius: {
          nodes: [
            { ...node, id: "task", name: "Task", role: "dependent" },
            { ...node, id: "column", name: "Column", role: "added" },
          ],
          links: [],
        },
      }),
      change,
    );
    expect(architecture?.components.map(({ id, status }) => [id, status])).toEqual([
      ["task", "unchanged"],
      ["column", "added"],
    ]);
    expect(blastRadius?.nodes.map(({ id, role }) => [id, role])).toEqual([
      ["task", "dependent"],
      ["column", "added"],
    ]);
  });

  it("keeps signals the diff supports, counts real callers and puts the largest changes first", () => {
    const fileReview = (
      path: string,
      kinds: ReadonlyArray<"auth" | "untested" | "public-api" | "dependency">,
      lines: ReadonlyArray<number> = [],
      callers: ReadonlyArray<string> = [],
    ) => ({
      path,
      callers,
      purpose: "Purpose.",
      change: "Change.",
      signals: kinds.map((kind) => ({ kind, note: "" })),
      lines: lines.map((line) => ({ line, label: "Start here" })),
      question: " ",
    });
    const filePatch = (path: string, count: number) => [
      `diff --git a/${path} b/${path}`,
      `--- a/${path}`,
      `+++ b/${path}`,
      `@@ -0,0 +1,${count} @@`,
    ];
    const paths = [
      "src/sign.ts",
      "src/sign.test.ts",
      "src/session.ts",
      "src/worker.ts",
      "src/plain.ts",
      "package.json",
      "pnpm-lock.yaml",
    ];
    const callers = ["src/one.ts", "src/two.ts", "src/three.ts", "src/four.ts", "src/five.ts"];
    const reviewedChange = parseReviewGuideChange(
      `${paths.join("\0")}\0`,
      [
        ...filePatch("src/sign.ts", 12),
        ...filePatch("src/sign.test.ts", 5),
        ...filePatch("src/session.ts", 150),
        ...filePatch("src/worker.ts", 151),
        ...filePatch("src/plain.ts", 3),
        ...filePatch("package.json", 1),
        "",
      ].join("\n"),
    );
    const reviewed = normalizeReviewGuide(
      guide({
        fileReviews: [
          fileReview("src/sign.ts", ["auth", "untested", "dependency"], [4, 4, 90], callers),
          fileReview(
            "src/session.ts",
            ["untested", "untested"],
            [],
            [
              ...callers.slice(1),
              "src/two.ts",
              "src/session.ts",
              "src/one.test.ts",
              "src/missing.ts",
            ],
          ),
          fileReview("package.json", ["dependency"]),
          fileReview("src/sign.test.ts", ["auth"]),
          fileReview("pnpm-lock.yaml", ["public-api"]),
          fileReview("src/elsewhere.ts", ["auth"]),
        ],
      }),
      reviewedChange,
      new Map(),
      repositoryPathCheck([...callers, "src/one.test.ts"], reviewedChange),
    ).fileReviews;

    expect(
      reviewed?.map(({ path, signals, lines, question }) => ({
        path,
        signals: signals.map(({ kind }) => kind),
        lines: lines.map(({ line }) => line),
        question,
      })),
    ).toEqual([
      { path: "src/worker.ts", signals: ["large"], lines: [], question: undefined },
      { path: "src/session.ts", signals: ["untested"], lines: [], question: undefined },
      {
        path: "src/sign.ts",
        signals: ["auth", "untested", "shared"],
        lines: [4],
        question: undefined,
      },
      { path: "package.json", signals: ["dependency"], lines: [], question: undefined },
    ]);
  });
});

describe("an incomplete review guide", () => {
  const paths = Array.from({ length: 40 }, (_, index) => `src/part${index}.ts`);
  const changeOf = (files: ReadonlyArray<string>, linesPerFile: number) =>
    parseReviewGuideChange(
      files.map((path) => `${path}\0`).join(""),
      files
        .flatMap((path) => [
          `diff --git a/${path} b/${path}`,
          `--- a/${path}`,
          `+++ b/${path}`,
          `@@ -0,0 +1,${linesPerFile} @@`,
          "+added",
        ])
        .join("\n"),
    );
  const large = changeOf(paths, 20);
  const layer = (files: ReadonlyArray<string>) =>
    stop({
      title: "Add the queue",
      summary: "Jobs now wait in a queue.",
      why: "Every later layer reads the queue.",
      files: files.map((path) => ({ path })),
    });
  const finished: ReviewGuideGenerationResult = {
    overview: "Moves jobs onto a queue.",
    stops: [layer(paths)],
    fileReviews: [
      {
        path: paths[0]!,
        purpose: "Holds the jobs.",
        change: "Adds the queue.",
        signals: [{ kind: "public-api", note: "new queue" }],
        callers: [],
        lines: [],
      },
    ],
    architecture: {
      systems: [{ id: "app", name: "App" }],
      components: [
        {
          id: "queue",
          systemId: "app",
          name: "Queue",
          kind: "Service",
          summary: "Holds the jobs.",
          status: "added",
          paths: [paths[0]!],
        },
      ],
      links: [],
    },
    blastRadius: {
      nodes: [
        {
          id: "queue",
          name: "Queue",
          kind: "class",
          role: "added",
          summary: "Holds the jobs.",
          path: paths[0]!,
        },
      ],
      links: [],
    },
    visualChanges: { reason: "Only moves work to the background.", places: [] },
  };
  const withoutMaps = { fileReviews: [], architecture: null, blastRadius: null };
  const stoppedEarly: ReviewGuideGenerationResult = {
    ...finished,
    ...withoutMaps,
    stops: [layer(paths.slice(0, 30)), { ...layer([]), why: "x" }],
  };

  it.each([
    ["a finished review of a large change", large, finished],
    [
      "a small change with nothing to map",
      changeOf(paths.slice(0, 3), 20),
      { ...finished, ...withoutMaps, stops: [layer(paths.slice(0, 3))] },
    ],
    [
      "a rename across many files with nothing to map",
      changeOf(paths, 2),
      { ...finished, ...withoutMaps },
    ],
    [
      "a large change with a few files left out",
      large,
      { ...finished, stops: [layer(paths.slice(0, 37))] },
    ],
    [
      "a layer that gives no reason for its place",
      large,
      { ...finished, stops: [{ ...layer(paths), why: "" }] },
    ],
  ] as const)("is not %s", (_, reviewed, generated) => {
    expect(normalizeReviewGuide(generated, reviewed).incomplete).toBeUndefined();
  });

  it("lists what is missing when the agent stopped partway, and drops its placeholder", () => {
    const result = normalizeReviewGuide(stoppedEarly, large);
    expect(result.incomplete).toEqual({
      sections: ["layers", "file-reviews", "blast-radius", "architecture"],
      unplacedFiles: 10,
    });
    expect(result.stops.map(({ why }) => why)).toEqual([
      "Every later layer reads the queue.",
      undefined,
      undefined,
    ]);
  });

  it("is reported for a small change that no layer covers", () => {
    const small = changeOf(paths.slice(0, 2), 5);
    expect(normalizeReviewGuide({ ...finished, stops: [] }, small).incomplete).toEqual({
      sections: ["layers"],
      unplacedFiles: 2,
    });
  });

  it("is reported per part, for the part that is missing", () => {
    const { stops } = stoppedEarly;
    expect(unfinishedIn("layers", { overview: "Moves jobs.", stops }, large)).toEqual({
      sections: ["layers"],
      unplacedFiles: 10,
    });
    expect(unfinishedIn("architecture", { architecture: null }, large)).toEqual({
      sections: ["architecture"],
      unplacedFiles: 0,
    });
    expect(unfinishedIn("blast-radius", {}, changeOf(paths.slice(0, 1), 1))).toEqual({
      sections: ["blast-radius"],
      unplacedFiles: 0,
    });
    expect(unfinishedIn("blast-radius", { blastRadius: finished.blastRadius! }, large)).toBeNull();
  });

  it("keeps the places that change and only the changed files behind them", () => {
    const place = {
      id: "queue",
      name: "Queue page",
      kind: "Web page",
      status: "added" as const,
      summary: "Lists the waiting jobs.",
      howToOpen: "/queue",
      paths: [paths[0]!, "src/untouched.ts"],
    };
    const { visualChanges } = normalizeReviewGuide(
      {
        ...finished,
        visualChanges: {
          reason: "",
          places: [
            place,
            { ...place, name: "A repeat" },
            { ...place, id: "home", status: "unchanged" },
          ],
        },
      },
      large,
    );
    expect(visualChanges?.places).toEqual([{ ...place, paths: [paths[0]] }]);
    expect(unfinishedIn("visual-changes", {}, large)).toEqual({
      sections: ["visual-changes"],
      unplacedFiles: 0,
    });
  });

  it("gives way to the answer that is missing less", () => {
    const worse = { stops: stoppedEarly.stops };
    const better = { stops: [layer(paths.slice(0, 32))] };
    const complete = { stops: [layer(paths)] };
    expect(moreCompleteAnswer("layers", worse, better, large)).toBe(better);
    expect(moreCompleteAnswer("layers", better, worse, large)).toBe(better);
    expect(moreCompleteAnswer("layers", better, complete, large)).toBe(complete);
  });

  it("is not a folder that places its files, except those named or in a longer folder", () => {
    const change = changeOf(["src/a.ts", "src/b.ts", "src/ui/c.ts", "src/ui/d.ts"], 1);
    const { stops, incomplete } = normalizeReviewGuide(
      {
        ...finished,
        stops: [
          { ...layer([]), files: [{ path: "src/", note: "renamed import" }] },
          layer(["src/ui/", "src/b.ts"]),
        ],
      },
      change,
    );
    expect(stops.map(({ files }) => files)).toEqual([
      [{ path: "src/a.ts" }],
      [{ path: "src/ui/c.ts" }, { path: "src/ui/d.ts" }, { path: "src/b.ts" }],
    ]);
    expect(incomplete).toBeUndefined();
  });
});

it("does not call a deleted file large, or a file that only gains lines a changed public API", () => {
  const change = parseReviewGuideChange(
    "src/deleted.ts\0src/new.ts\0src/changed.ts\0",
    [
      "diff --git a/src/deleted.ts b/src/deleted.ts",
      "--- a/src/deleted.ts",
      "+++ /dev/null",
      "@@ -1,400 +0,0 @@",
      "-gone",
      "diff --git a/src/new.ts b/src/new.ts",
      "--- /dev/null",
      "+++ b/src/new.ts",
      "@@ -0,0 +1,200 @@",
      "+added",
      "diff --git a/src/changed.ts b/src/changed.ts",
      "--- a/src/changed.ts",
      "+++ b/src/changed.ts",
      "@@ -4 +4 @@",
      "-before",
      "+after",
    ].join("\n"),
  );
  const { fileReviews } = normalizeReviewGuide(
    {
      stops: [],
      fileReviews: change.files.map((path) => ({
        path,
        purpose: "Sends requests.",
        change: "Changes the send options.",
        signals: [{ kind: "public-api", note: "send options" }],
        callers: [],
        lines: [],
      })),
    },
    change,
  );
  expect(fileReviews?.map(({ path, signals }) => [path, signals.map(({ kind }) => kind)])).toEqual([
    ["src/new.ts", ["large"]],
    ["src/changed.ts", ["public-api"]],
    ["src/deleted.ts", ["public-api"]],
  ]);
});
