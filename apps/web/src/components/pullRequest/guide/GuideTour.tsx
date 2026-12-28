import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PullRequestRef } from "@t3tools/contracts/pullRequest";
import type { PullRequestReviewGuide } from "@t3tools/contracts/pullRequestReviewGuide";
import type { GuideMapCard, GuideMapLink } from "@t3tools/client-runtime/review-guide-map";
import {
  firstStopShowing,
  guideViews,
  stepGuideView,
  stopNumbersNeeding,
  type GuideView,
} from "@t3tools/client-runtime/review-guide-map";
import { T, Var } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";

import { resolveShortcutCommand, type ShortcutMatchContext } from "~/keybindings";
import { createPullRequestDiffFileContentsLoader } from "~/lib/diffFileContents";
import { isEditableFocused } from "~/lib/editableFocus";
import { isElementOfAnyWindow, useOwnerWindow } from "~/lib/ownerWindow";
import { isInSideChatPane } from "~/lib/sideChatPane";
import { surfaceShortcutKey } from "~/lib/surfaceShortcutKey";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { pullRequestEnvironment } from "~/state/pullRequests";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { isCommandPaletteOpen } from "~/commandPaletteBus";

import { GuideArchitecture } from "./GuideArchitecture";
import { GuideBlastRadius } from "./GuideBlastRadius";
import { GuideOverview } from "./GuideOverview";
import { GuideRail } from "./GuideRail";
import { GuideStop } from "./GuideStop";
import { GuideViewHeader } from "./GuideViewHeader";
import type { ExcerptCommenting } from "./GuideExcerpt";
import {
  guideProgressKey,
  guideRunKey,
  useGuideProgress,
  useGuideRunStore,
  type GuideProgress,
} from "./guideRunStore";
import { stopFilePaths } from "@t3tools/client-runtime/review-guide-tour";
import { useGuideDiffFiles } from "./useGuideDiffFiles";

export function GuideTour({
  environmentId,
  reference,
  guide,
  banner,
  runAgain,
  active,
  getShortcutContext,
  commenting,
  onAsk,
  onAskAboutCard,
  onFinish,
  onOpenFile,
}: {
  environmentId: EnvironmentId;
  reference: PullRequestRef;
  guide: PullRequestReviewGuide;
  banner: ReactNode;
  runAgain: ReactNode;
  active: boolean;
  getShortcutContext: () => ShortcutMatchContext;
  commenting: ExcerptCommenting | null;
  onAsk: ((stop: number, question: string) => void) | null;
  onAskAboutCard: ((card: GuideMapCard, links: ReadonlyArray<GuideMapLink>) => void) | null;
  onFinish: (() => void) | null;
  onOpenFile: (path: string) => void;
}) {
  const ownerWindow = useOwnerWindow();
  const key = guideProgressKey(guideRunKey(environmentId, reference), guide.headSha);
  const tour = useGuideProgress(key);
  const update = (change: (current: GuideProgress) => Partial<GuideProgress>) =>
    useGuideRunStore.getState().setProgress(key, (current) => ({ ...current, ...change(current) }));
  const [railOpen, setRailOpen] = useState(false);

  const stopCount = guide.stops.length;
  const views = guideViews(guide);
  const view = tour.view !== null && views.includes(tour.view) ? tour.view : (views[0] ?? 0);
  const stop = typeof view === "number" ? (guide.stops[view] ?? null) : null;
  const stopIndexFor = (card: GuideMapCard) => firstStopShowing(guide.stops, card.paths);

  const wantedPaths = stop === null ? [] : stopFilePaths(stop);
  const diff = useGuideDiffFiles({
    environmentId,
    reference,
    headSha: guide.headSha,
    wantedPaths,
  });
  const getDiffFileContents = useAtomCommand(pullRequestEnvironment.diffFileContents);
  const loadDiffFiles = createPullRequestDiffFileContentsLoader(getDiffFileContents, {
    environmentId,
    reference,
    commit: null,
    cacheKey: `pull-request-guide:${key}`,
  });

  const scrollRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLElement>(null);
  const goTo = (next: GuideView) => {
    const focused = ownerWindow.document.activeElement;
    if (scrollRef.current?.contains(focused) && !railRef.current?.contains(focused)) {
      // Keeps focus off the unmounting stop; it is not navigation, so no workspace ring.
      scrollRef.current.focus({ preventScroll: true, focusVisible: false });
    }
    update((current) => ({
      view: next,
      seen:
        typeof view === "number" && typeof next === "number" && next > view
          ? new Set(current.seen).add(view)
          : current.seen,
    }));
    setRailOpen(false);
    scrollRef.current?.scrollTo({ top: 0 });
  };
  const step = (delta: 1 | -1) => goTo(stepGuideView(views, view, delta));

  const stepFromKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (isCommandPaletteOpen(ownerWindow)) return;
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    // A configured shortcut on this key keeps it: only the typed letter counts then.
    const bound =
      resolveShortcutCommand(event, appAtomRegistry.get(primaryServerKeybindingsAtom), {
        readContext: getShortcutContext,
      }) !== null;
    const key = bound ? event.key.toLowerCase() : surfaceShortcutKey(event);
    if (key !== "j" && key !== "k") return;
    if (isEditableFocused(event.target) || isInSideChatPane(event.target)) return;
    const floatingLayer = isElementOfAnyWindow(event.target)
      ? event.target.closest(
          '[role="dialog"], [role="alertdialog"], [aria-modal="true"], [role="menu"], [role="combobox"], [data-slot$="popup"]',
        )
      : null;
    if (floatingLayer !== null && !floatingLayer.contains(scrollRef.current)) return;
    event.preventDefault();
    step(key === "j" ? 1 : -1);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- document keydown listener for j/k tour stepping while the guide is active
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => stepFromKey(event);
    ownerWindow.document.addEventListener("keydown", onKeyDown);
    return () => ownerWindow.document.removeEventListener("keydown", onKeyDown);
  }, [active, ownerWindow]);

  const rail = <GuideRail guide={guide} view={view} seen={tour.seen} onSelect={goTo} />;

  return (
    <div
      ref={scrollRef}
      tabIndex={-1}
      data-workspace-focus-default
      aria-keyshortcuts="J K"
      className="@container/guide h-full overflow-y-auto scrollbar-gutter-both outline-none"
    >
      <div className="mx-auto grid max-w-[100rem] gap-6 px-4 py-4 @min-[56rem]/guide:grid-cols-[16rem_minmax(0,1fr)] @min-[90rem]/guide:gap-8 @min-[90rem]/guide:px-6">
        <aside ref={railRef} className="sticky top-4 self-start @max-[56rem]/guide:hidden">
          {rail}
        </aside>
        <main className="flex min-w-0 flex-col gap-4">
          {banner}
          <GuideViewHeader
            view={view}
            stopCount={stopCount}
            canStepBack={view !== views[0]}
            canStepOn={view !== views.at(-1)}
            onStep={step}
            generatedAt={guide.generatedAt}
            runAgain={runAgain}
            railOpen={railOpen}
            onRailOpenChange={setRailOpen}
            rail={rail}
          />
          {diff.error !== null ? (
            <p className="text-xs text-muted-foreground">
              <T>
                The diff could not be loaded, so excerpts are missing: <Var>{diff.error}</Var>
              </T>
            </p>
          ) : null}
          {view === "overview" ? (
            <GuideOverview guide={guide} onOpenView={goTo} onAsk={onAsk} />
          ) : view === "blast-radius" ? (
            <GuideBlastRadius
              blastRadius={guide.blastRadius ?? null}
              stopIndexFor={stopIndexFor}
              onOpenStop={goTo}
              onAsk={onAskAboutCard}
            />
          ) : view === "architecture" ? (
            <GuideArchitecture
              architecture={guide.architecture ?? null}
              stopIndexFor={stopIndexFor}
              onOpenStop={goTo}
              onAsk={onAskAboutCard}
            />
          ) : stop === null ? (
            <p className="text-sm text-muted-foreground">
              <T>This change has no files to tour.</T>
            </p>
          ) : (
            <GuideStop
              key={view}
              stop={stop}
              neededBy={stopNumbersNeeding(guide.stops, view + 1)}
              nextTitle={guide.stops[view + 1]?.title ?? null}
              files={diff.files}
              loadDiffFiles={loadDiffFiles}
              diffLoading={diff.loading}
              commenting={commenting}
              onNext={() => step(1)}
              onOpenStop={(stopNumber) => goTo(stopNumber - 1)}
              onAsk={onAsk === null ? null : (question) => onAsk(view, question)}
              onFinish={
                onFinish === null
                  ? null
                  : () => {
                      update((current) => ({ seen: new Set(current.seen).add(view) }));
                      onFinish();
                    }
              }
              onOpenFile={onOpenFile}
            />
          )}
        </main>
      </div>
    </div>
  );
}
