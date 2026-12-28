import type { SelectedLineRange } from "@pierre/diffs";
import type {
  PullRequestReviewGuideComplexity,
  PullRequestReviewGuideNote,
  PullRequestReviewGuideStop,
} from "@t3tools/contracts/pullRequestReviewGuide";

import { basenameOfPath } from "~/pierre-icons";

export interface LayerLines {
  readonly path: string;
  readonly side: "new" | "old";
  readonly start: number;
  readonly end: number;
}

export interface LayerSummary extends LayerLines {
  readonly key: string;
  readonly title: string;
  readonly summary: string;
  readonly complexity: PullRequestReviewGuideComplexity | null;
  readonly notes: ReadonlyArray<PullRequestReviewGuideNote>;
}

export function lineRangeLabel({ start, end }: Pick<LayerLines, "start" | "end">): string {
  return start === end ? `${start}` : `${start}-${end}`;
}

export function layerSummaries(stop: PullRequestReviewGuideStop): ReadonlyArray<LayerSummary> {
  const unplaced = new Set(stop.notes);
  const fromExcerpts = stop.excerpts.map(
    ({ path, side, start, end, caption, summary, complexity }): LayerSummary => {
      const notes = stop.notes.filter(
        (note) =>
          unplaced.has(note) && note.path === path && note.line >= start && note.line <= end,
      );
      for (const note of notes) unplaced.delete(note);
      return {
        key: `${path}:${side}:${start}-${end}`,
        path,
        side,
        start,
        end,
        title: caption.trim() || `${basenameOfPath(path)}:${lineRangeLabel({ start, end })}`,
        summary: summary ?? "",
        complexity: complexity ?? null,
        notes,
      };
    },
  );
  const fromNotes = [...unplaced].map((note, index): LayerSummary => ({
    key: `note:${index}`,
    path: note.path,
    side: "new",
    start: note.line,
    end: note.line,
    title: note.title,
    summary: note.body,
    complexity: null,
    notes: [],
  }));
  return [...fromExcerpts, ...fromNotes];
}

export function selectedRange({ side, start, end }: LayerLines): SelectedLineRange {
  const viewerSide = side === "new" ? "additions" : "deletions";
  return { start, end, side: viewerSide, endSide: viewerSide };
}

export function findLineRow(
  root: ParentNode,
  { side, start, end }: Omit<LayerLines, "path">,
): HTMLElement | null {
  const pane = root.querySelector(side === "new" ? "[data-additions]" : "[data-deletions]");
  for (let line = start; line <= end; line += 1) {
    for (const row of (pane ?? root).querySelectorAll<HTMLElement>(`[data-line="${line}"]`)) {
      const deleted = row.getAttribute("data-line-type") === "change-deletion";
      if (pane !== null || deleted === (side === "old")) return row;
    }
  }
  return null;
}
