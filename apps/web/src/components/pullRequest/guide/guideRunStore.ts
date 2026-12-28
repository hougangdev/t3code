import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { GuideView } from "@t3tools/client-runtime/review-guide-map";
import type { PullRequestRef } from "@t3tools/contracts/pullRequest";
import type { DiffLayout } from "@t3tools/contracts/settings";
import { create } from "zustand";

import type { PullRequestDetailTab } from "~/rightPanelStore";

import { pullRequestReviewKey } from "../pullRequestReviewStore";

export interface GuideRunWatch {
  readonly environmentId: EnvironmentId;
  readonly reference: PullRequestRef;
  readonly title: string | null;
  readonly previousGuideAt: string | null;
  readonly previousFailedAt: string | null;
  readonly since: number;
  /**
   * Registered from a server answer that reports the run as Running. The guide atom still holds
   * the previous answer then, and its outcome belongs to an earlier run.
   */
  readonly answeredRunning?: boolean;
}

export interface GuideProgress {
  readonly view: GuideView | null;
  readonly seen: ReadonlySet<number>;
}

const NO_PROGRESS: GuideProgress = { view: null, seen: new Set() };

interface GuideRunStoreState {
  readonly watches: Readonly<Record<string, GuideRunWatch>>;
  /** The tab the pull requests page shows, keyed by pull request (run key). */
  readonly pageDetailTabs: Readonly<Record<string, PullRequestDetailTab>>;
  readonly progress: Readonly<Record<string, GuideProgress>>;
  readonly diffLayout: DiffLayout;
  readonly setDiffLayout: (diffLayout: DiffLayout) => void;
  readonly setProgress: (key: string, change: (current: GuideProgress) => GuideProgress) => void;
  readonly watch: (watch: GuideRunWatch) => void;
  readonly settle: (key: string) => void;
  readonly showPageDetailTab: (key: string, tab: PullRequestDetailTab) => void;
}

export function guideRunKey(environmentId: EnvironmentId, reference: PullRequestRef): string {
  return `${environmentId}:${pullRequestReviewKey(reference)}`;
}

export const useGuideRunStore = create<GuideRunStoreState>()((set) => ({
  watches: {},
  pageDetailTabs: {},
  progress: {},
  diffLayout: "split",
  setDiffLayout: (diffLayout) => set({ diffLayout }),
  setProgress: (key, change) =>
    set((state) => ({
      progress: { ...state.progress, [key]: change(state.progress[key] ?? NO_PROGRESS) },
    })),
  watch: (watch) =>
    set((state) => {
      const key = guideRunKey(watch.environmentId, watch.reference);
      if (state.watches[key] !== undefined) return state;
      return { watches: { ...state.watches, [key]: watch } };
    }),
  settle: (key) =>
    set((state) => {
      if (state.watches[key] === undefined) return state;
      const { [key]: _settled, ...watches } = state.watches;
      return { watches };
    }),
  showPageDetailTab: (key, tab) =>
    set((state) =>
      state.pageDetailTabs[key] === tab
        ? state
        : { pageDetailTabs: { ...state.pageDetailTabs, [key]: tab } },
    ),
}));

export function guideProgressKey(runKey: string, generatedAt: string): string {
  return `${runKey}:${generatedAt}`;
}

export function useGuideProgress(key: string): GuideProgress {
  return useGuideRunStore((state) => state.progress[key] ?? NO_PROGRESS);
}
