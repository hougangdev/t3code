import type { PullRequestReviewGuideStop } from "@t3tools/contracts/pullRequestReviewGuide";
import { expect, it } from "vite-plus/test";

import { layerSummaries } from "./GuideLayer.logic";

const stop: PullRequestReviewGuideStop = {
  title: "Wait between retries",
  summary: "",
  attention: null,
  excerpts: [
    {
      path: "src/retry.ts",
      side: "new",
      start: 4,
      end: 9,
      caption: "The new wait",
      summary: "Waits longer after each failure.",
      complexity: "high",
    },
    { path: "src/client.ts", side: "old", start: 20, end: 20, caption: "" },
  ],
  files: [],
  notes: [
    { path: "src/retry.ts", line: 6, title: "Doubles", body: "Up to a minute." },
    { path: "src/other.ts", line: 2, title: "Elsewhere", body: "Not in an excerpt." },
  ],
  questions: [],
};

it("puts each note on the lines it is about and keeps the rest as cards of their own", () => {
  expect(
    layerSummaries(stop).map(({ title, summary, complexity, notes }) => ({
      title,
      summary,
      complexity,
      notes: notes.map((note) => note.title),
    })),
  ).toEqual([
    {
      title: "The new wait",
      summary: "Waits longer after each failure.",
      complexity: "high",
      notes: ["Doubles"],
    },
    { title: "client.ts:20", summary: "", complexity: null, notes: [] },
    { title: "Elsewhere", summary: "Not in an excerpt.", complexity: null, notes: [] },
  ]);
});
