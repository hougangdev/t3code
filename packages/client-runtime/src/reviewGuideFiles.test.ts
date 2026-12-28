import type { PullRequestReviewGuideFileReview } from "@t3tools/contracts/pullRequestReviewGuide";
import { describe, expect, it } from "vite-plus/test";

import { highestFileScore, rankedFileGroups } from "./reviewGuideFiles.ts";

const review = (
  path: string,
  ...kinds: ReadonlyArray<PullRequestReviewGuideFileReview["signals"][number]["kind"]>
): PullRequestReviewGuideFileReview => ({
  path,
  purpose: "",
  change: "",
  signals: kinds.map((kind) => ({ kind, note: "" })),
  lines: [],
});

const shape = (groups: ReturnType<typeof rankedFileGroups>) =>
  groups.map(({ kind, files }) => [kind, ...files.map(({ path, score }) => [path, score])]);

describe("rankedFileGroups", () => {
  it("puts the highest scores first and keeps tests and generated files out of the ranking", () => {
    const groups = rankedFileGroups(
      [
        "src/b.ts",
        "src/a.ts",
        "pnpm-lock.yaml",
        "src/sign.test.ts",
        "db/001.sql",
        "src/sign.ts",
        "deploy.yml",
        "src/c.ts",
      ],
      [
        review("src/sign.ts", "auth", "public-api", "shared", "untested"),
        review("db/001.sql", "schema", "destructive"),
        review("deploy.yml", "deployment"),
        review("src/c.ts", "public-api", "untested"),
      ],
    );
    expect(shape(groups)).toEqual([
      ["close", ["src/sign.ts", 9], ["db/001.sql", 6]],
      ["read", ["src/c.ts", 4]],
      ["skim", ["deploy.yml", 2], ["src/a.ts", null], ["src/b.ts", null]],
      ["tests", ["src/sign.test.ts", null]],
      ["generated", ["pnpm-lock.yaml", null]],
    ]);
  });

  it("lists files alphabetically without scores for a review that has none", () => {
    expect(shape(rankedFileGroups(["src/b.ts", "src/a.test.ts"], undefined))).toEqual([
      ["unranked", ["src/a.test.ts", null], ["src/b.ts", null]],
    ]);
  });
});

describe("highestFileScore", () => {
  it("reads only the given files", () => {
    const reviews = [review("src/a.ts", "auth"), review("src/b.ts", "auth", "schema")];
    expect(highestFileScore(["src/a.ts", "src/c.ts"], reviews)).toBe(3);
    expect(highestFileScore(["src/c.ts"], reviews)).toBe(0);
    expect(highestFileScore(["src/a.ts"], undefined)).toBe(0);
  });
});
