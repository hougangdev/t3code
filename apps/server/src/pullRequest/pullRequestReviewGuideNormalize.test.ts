import { describe, expect, it } from "vite-plus/test";
import type { PullRequestReviewGuideStop } from "@t3tools/contracts/pullRequestReviewGuide";
import type { ReviewGuideGenerationResult } from "@t3tools/provider-core/server/textGeneration";

import { normalizeReviewGuide, parseReviewGuideChange } from "./pullRequestReviewGuideNormalize.ts";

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
      paths: ["src/a.ts", ""],
    };
    const node = { kind: "", summary: "", path: null, role: "changed" as const };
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
            { ...node, id: "b", name: "b", role: "dependent" },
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
    );
    expect(result.architecture).toEqual({
      systems: [{ id: "server", name: "Server" }],
      components: [{ ...component, id: "guide", name: "Guide", paths: ["src/a.ts"] }],
      links: [],
    });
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
});
