import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PullRequestRef } from "@t3tools/contracts/pullRequest";
import type {
  PullRequestReviewGuide,
  PullRequestReviewGuideVisualChanges,
} from "@t3tools/contracts/pullRequestReviewGuide";
import { highestFileScore } from "@t3tools/client-runtime/review-guide-files";
import type { GuideMapCard } from "@t3tools/client-runtime/review-guide-map";
import {
  firstStopShowing,
  guideViews,
  stepGuideView,
  stopNumbersNeeding,
  type GuideView,
  type VisualChangesState,
} from "@t3tools/client-runtime/review-guide-map";
import { T, useGT, Var } from "gt-react";
import { PanelLeftCloseIcon } from "lucide-react";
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

import { Button } from "../../ui/button";
import { GuideArchitecture } from "./GuideArchitecture";
import { GuideBlastRadius } from "./GuideBlastRadius";
import { type GuideCardQuestion, GuideMapEmpty } from "./GuideMap";
import { GuideOverview, type GuideChangeSize } from "./GuideOverview";
import { GuideRail } from "./GuideRail";
import { GuideViewHeader } from "./GuideViewHeader";
import { GuideVisualChanges } from "./GuideVisualChanges";
import type { GuideCommenting } from "./GuideCommentDraft";
import { GuideLayer, type GuideLayerHandle, type LayerFileTarget } from "./GuideLayer";
import type { LayerLines } from "./GuideLayer.logic";
import { usePullRequestFilesViewed } from "../usePullRequestFilesViewed";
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
  visualChanges,
  stale,
  changes,
  viewedFiles,
  banner,
  runAgain,
  active,
  getShortcutContext,
  commenting,
  onAsk,
  onAskAboutCard,
  onAskForPictures,
  onFinish,
  onOpenFile,
}: {
  environmentId: EnvironmentId;
  reference: PullRequestRef;
  guide: PullRequestReviewGuide;
  visualChanges: VisualChangesState;
  stale: boolean;
  changes: GuideChangeSize;
  viewedFiles: boolean;
  banner: ReactNode;
  runAgain: ReactNode;
  active: boolean;
  getShortcutContext: () => ShortcutMatchContext;
  commenting: GuideCommenting | null;
  onAsk: ((stop: number, question: string, lines?: LayerLines) => void) | null;
  onAskAboutCard: ((card: GuideCardQuestion) => void) | null;
  onAskForPictures: ((places: PullRequestReviewGuideVisualChanges["places"]) => void) | null;
  onFinish: (() => void) | null;
  onOpenFile: (path: string) => void;
}) {
  const gt = useGT();
  const ownerWindow = useOwnerWindow();
  const runKey = guideRunKey(environmentId, reference);
  const key = guideProgressKey(runKey, guide.generatedAt);
  const tour = useGuideProgress(key);
  const update = (change: (current: GuideProgress) => Partial<GuideProgress>) =>
    useGuideRunStore.getState().setProgress(key, (current) => ({ ...current, ...change(current) }));
  const [menuOpen, setMenuOpen] = useState(false);
  const [railShown, setRailShown] = useState(true);
  const [contextOpen, setContextOpen] = useState(true);
  const [fileToShow, setFileToShow] = useState<LayerFileTarget | null>(null);
  const diffLayout = useGuideRunStore((state) => state.diffLayout);
  const filesViewed = usePullRequestFilesViewed({ environmentId, reference, enabled: viewedFiles });

  const stopCount = guide.stops.length;
  const views = guideViews(
    guide,
    visualChanges._tag === "Checked" || visualChanges._tag === "NotChecked",
  );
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
    cacheKey: `pull-request-guide:${runKey}:${guide.headSha}`,
  });

  const tourRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<GuideLayerHandle>(null);
  const railRef = useRef<HTMLElement>(null);
  const goTo = (next: GuideView, file: LayerFileTarget | null = null) => {
    const focused = ownerWindow.document.activeElement;
    if (tourRef.current?.contains(focused) && !railRef.current?.contains(focused)) {
      // Keeps focus off the unmounting stop; it is not navigation, so no workspace ring.
      tourRef.current.focus({ preventScroll: true, focusVisible: false });
    }
    update((current) => ({
      view: next,
      seen:
        typeof view === "number" && typeof next === "number" && next > view
          ? new Set(current.seen).add(view)
          : current.seen,
    }));
    setFileToShow(file);
    setMenuOpen(false);
  };
  const goToFile = (stopIndex: number | null, path: string, line: number | null = null) => {
    if (stopIndex === null) {
      onOpenFile(path);
      return;
    }
    const file = { path, line };
    if (stopIndex !== view) {
      goTo(stopIndex, file);
      return;
    }
    setMenuOpen(false);
    layerRef.current?.showFile(file);
  };
  const markRead = (stopIndex: number) =>
    update((current) => ({ seen: new Set(current.seen).add(stopIndex) }));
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
    if (floatingLayer !== null && !floatingLayer.contains(tourRef.current)) return;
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

  const rail = (collapseButton: ReactNode) => (
    <GuideRail
      guide={guide}
      visualChanges={visualChanges}
      view={view}
      seen={tour.seen}
      isFileViewed={filesViewed.isViewed}
      collapseButton={collapseButton}
      onSelect={goTo}
      onSelectFile={goToFile}
    />
  );
  const mapActions = {
    scoreFor: (card: GuideMapCard) =>
      card.status === "unchanged" ? 0 : highestFileScore(card.paths, guide.fileReviews),
    stopIndexFor,
    onOpenStop: goTo,
    onAsk: onAskAboutCard,
  };

  return (
    <div
      ref={tourRef}
      tabIndex={-1}
      data-workspace-focus-default
      aria-keyshortcuts="J K"
      className="@container/guide flex h-full flex-col outline-none"
    >
      {banner === null ? null : <div className="border-b border-border/60 p-3">{banner}</div>}
      <div className="flex min-h-0 flex-1">
        {railShown ? (
          <aside
            ref={railRef}
            className="w-68 shrink-0 overflow-y-auto border-e border-border/60 p-3 @max-[56rem]/guide:hidden"
          >
            {rail(
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Hide layers and files`}
                onClick={() => setRailShown(false)}
              >
                <PanelLeftCloseIcon aria-hidden />
              </Button>,
            )}
          </aside>
        ) : null}
        <main className="flex min-w-0 flex-1 flex-col">
          <GuideViewHeader
            view={view}
            stopCount={stopCount}
            canStepBack={view !== views[0]}
            canStepOn={view !== views.at(-1)}
            onStep={step}
            generatedAt={guide.generatedAt}
            runAgain={runAgain}
            menuOpen={menuOpen}
            onMenuOpenChange={setMenuOpen}
            rail={rail(null)}
            railShown={railShown}
            onShowRail={() => setRailShown(true)}
            contextOpen={contextOpen}
            onContextOpenChange={setContextOpen}
          />
          {diff.error !== null ? (
            <p className="border-b border-border/60 px-4 py-2 text-xs text-muted-foreground">
              <T>
                The diff could not be loaded, so files are missing: <Var>{diff.error}</Var>
              </T>
            </p>
          ) : null}
          {view === "overview" ? (
            <GuideOverview
              guide={guide}
              changes={changes}
              seen={tour.seen}
              isFileViewed={filesViewed.isViewed}
              onOpenView={goTo}
              onOpenFile={goToFile}
              onAsk={onAsk}
            />
          ) : view === "visual-changes" ? (
            <GuideVisualChanges
              environmentId={environmentId}
              guide={guide}
              state={visualChanges}
              onOpenStop={goTo}
              onAsk={onAskAboutCard}
              onAskForPictures={
                onAskForPictures === null
                  ? null
                  : () => onAskForPictures(guide.visualChanges?.places ?? [])
              }
            />
          ) : (view === "blast-radius" || view === "architecture") &&
            guide.incomplete?.sections.includes(view) ? (
            <GuideMapEmpty>
              <T>Lighthouse did not finish this part.</T>
            </GuideMapEmpty>
          ) : view === "blast-radius" ? (
            <GuideBlastRadius blastRadius={guide.blastRadius ?? null} {...mapActions} />
          ) : view === "architecture" ? (
            <GuideArchitecture architecture={guide.architecture ?? null} {...mapActions} />
          ) : stop === null ? (
            <p className="p-4 text-sm text-muted-foreground">
              <T>This change has no files to read.</T>
            </p>
          ) : (
            <GuideLayer
              key={`${guide.generatedAt}:${view}`}
              ref={layerRef}
              stop={stop}
              stopNumber={view + 1}
              stale={stale}
              neededBy={stopNumbersNeeding(guide.stops, view + 1)}
              nextTitle={guide.stops[view + 1]?.title ?? null}
              files={diff.files}
              loadDiffFiles={loadDiffFiles}
              diffLoading={diff.loading}
              filesViewed={filesViewed}
              commenting={commenting}
              fileReviews={guide.fileReviews}
              initialFile={fileToShow}
              sideBySide={diffLayout === "split"}
              contextOpen={contextOpen}
              onAllFilesViewed={() => markRead(view)}
              onNext={() => step(1)}
              onOpenStop={(stopNumber) => goTo(stopNumber - 1)}
              visualChangeCount={
                visualChanges._tag === "Checked"
                  ? visualChanges.check.changes.filter(
                      ({ paths }) => firstStopShowing([stop], paths) !== null,
                    ).length
                  : 0
              }
              onOpenVisualChanges={() => goTo("visual-changes")}
              onAsk={onAsk === null ? null : (question, lines) => onAsk(view, question, lines)}
              onFinish={
                onFinish === null
                  ? null
                  : () => {
                      markRead(view);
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
