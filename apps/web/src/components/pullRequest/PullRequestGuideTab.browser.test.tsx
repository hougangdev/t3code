import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { PullRequestRef } from "@t3tools/contracts/pullRequest";
import type {
  PullRequestReviewGuide,
  PullRequestVisualCheck,
} from "@t3tools/contracts/pullRequestReviewGuide";
import { parsePatchFiles, type FileDiffMetadata } from "@pierre/diffs";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

const guideDiffFiles = vi.hoisted(() => new Map<string, FileDiffMetadata>());
const filesViewed = vi.hoisted(() => ({ setViewed: vi.fn() }));
vi.mock(import("./usePullRequestFilesViewed"), () => ({
  usePullRequestFilesViewed: () => ({
    enabled: true,
    viewedCount: 0,
    truncated: false,
    error: null,
    refresh: () => {},
    isViewed: () => false,
    isStale: () => false,
    setViewed: filesViewed.setViewed,
  }),
}));
vi.mock(import("./guide/useReviewGuideWriter"), () => ({ useReviewGuideWriter: vi.fn() }));
vi.mock(import("./guide/useGuideDiffFiles"), () => ({
  useGuideDiffFiles: () => ({
    files: guideDiffFiles,
    loading: false,
    error: null,
    retry: () => {},
  }),
}));
vi.mock(import("~/assets/assetUrls"), async (original) => ({
  ...(await original()),
  useAssetUrlState: (_, resource) => ({
    _tag: "Success",
    expiresAt: Infinity,
    url:
      resource?._tag === "attachment"
        ? `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"/>')}`
        : "",
  }),
}));
import { compileResolvedKeybindingsConfig } from "@t3tools/shared/keybindings";

import "../../index.css";
import { render } from "../../../test/render";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { primaryServerKeybindingsAtom } from "../../state/server";
import type { ChatComposerHandle } from "../chat/ChatComposer";
import { useChatShortcuts } from "../chat/useChatShortcuts";
import { useReviewGuideWriter } from "./guide/useReviewGuideWriter";
import { GuideOverview } from "./guide/GuideOverview";
import { PullRequestGuideTab } from "./PullRequestGuideTab";

const reference: PullRequestRef = {
  projectId: ProjectId.make("project"),
  repository: "owner/repo",
  number: 1,
};

const threeStopGuide: PullRequestReviewGuide = {
  headSha: "head",
  generatedAt: "2026-11-07T00:00:00.000Z",
  modelSelection: { instanceId: "codex", model: "gpt-6.1-sol" } as never,
  stops: ["First", "Second", "Third"].map((title) => ({
    title,
    summary: `Prose for the ${title.toLowerCase()} layer.`,
    attention: null,
    excerpts: [],
    files: [],
    notes: [],
    questions: [],
  })),
};

const getShortcutContext = () => ({
  terminalFocus: false,
  terminalOpen: false,
  previewFocus: false,
  previewOpen: false,
  isWeb: true,
  isDesktop: false,
  modelPickerOpen: false,
});

function ChatBeside({
  composerKeys,
  maximizedAway,
}: {
  composerKeys: string[];
  maximizedAway: boolean;
}) {
  useChatShortcuts({
    enabled: true,
    keybindings: [],
    scriptKeybindings: [],
    getShortcutContext,
    threadFindActive: false,
    composerRef: {
      current: {
        insertTextAtEnd: (key: string) => {
          composerKeys.push(key);
          return true;
        },
      } as Partial<ChatComposerHandle> as ChatComposerHandle,
    },
    branchToolbarRef: { current: null },
    closeThreadFind: () => {},
    commands: {},
    fallback: () => undefined,
  });
  return <div data-chat-column-maximized-away={maximizedAway ? "true" : "false"} />;
}

it("steps with J and K beside a chat, also after a layer button or while the chat is maximized away", async () => {
  vi.mocked(useReviewGuideWriter).mockReturnValue({
    query: { isPending: false, error: null } as never,
    data: { guide: threeStopGuide, run: null, currentHeadSha: "head" },
    running: false,
    canWrite: false,
    write: async () => {},
  });
  const composerKeys: string[] = [];

  const tree = (maximizedAway: boolean) => (
    <>
      <ChatBeside composerKeys={composerKeys} maximizedAway={maximizedAway} />
      <PullRequestGuideTab
        environmentId={EnvironmentId.make("environment")}
        reference={reference}
        title="Test pull request"
        workspaceRoot="/workspace"
        active
        getShortcutContext={getShortcutContext}
        changes={{ additions: 12, deletions: 3, changedFiles: 2 }}
        viewedFiles={false}
        canComment={false}
        rangeComments={false}
        completionScope={null}
        onAskAboutLines={null}
        onAskAboutGuide={null}
        onAskForPictures={null}
        onFinishReview={null}
        onOpenFile={() => {}}
      />
    </>
  );
  await using screen = await render(tree(true));

  await userEvent.keyboard("j");
  await expect.element(screen.getByText("Prose for the second layer.")).toBeVisible();
  await screen.rerender(tree(false));
  await userEvent.click(screen.getByText("Prose for the second layer."));
  await userEvent.keyboard("k");
  await expect.element(screen.getByText("Prose for the first layer.")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Next layer" }));
  await userEvent.keyboard("j");
  await expect.element(screen.getByText("Prose for the third layer.")).toBeVisible();
  await userEvent.keyboard("k");
  await expect.element(screen.getByText("Prose for the second layer.")).toBeVisible();
  (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent("keydown", { key: "J", bubbles: true, cancelable: true, composed: true }),
  );
  await expect.element(screen.getByText("Prose for the third layer.")).toBeVisible();
  // The K key on a Russian layout.
  (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "л",
      code: "KeyK",
      bubbles: true,
      cancelable: true,
      composed: true,
    }),
  );
  await expect.element(screen.getByText("Prose for the second layer.")).toBeVisible();
  await userEvent.keyboard("a");
  expect(composerKeys).toEqual(["a"]);
});

it("leaves a non-Latin key to a shortcut configured on it", async () => {
  vi.mocked(useReviewGuideWriter).mockReturnValue({
    query: { isPending: false, error: null } as never,
    data: { guide: threeStopGuide, run: null, currentHeadSha: "head" },
    running: false,
    canWrite: false,
    write: async () => {},
  });
  const keybindings = compileResolvedKeybindingsConfig([
    { key: "j", command: "thread.jump.1", when: "rightPanelOpen" },
  ]);
  const get = appAtomRegistry.get.bind(appAtomRegistry);
  using _keybindings = vi
    .spyOn(appAtomRegistry, "get")
    .mockImplementation(((atom: Parameters<typeof get>[0]) =>
      atom === primaryServerKeybindingsAtom ? keybindings : get(atom)) as typeof get);
  await using screen = await render(
    <PullRequestGuideTab
      environmentId={EnvironmentId.make("environment")}
      reference={{ ...reference, number: 2 }}
      title="Test pull request"
      workspaceRoot="/workspace"
      active
      getShortcutContext={() => ({ ...getShortcutContext(), rightPanelOpen: true })}
      changes={{ additions: 12, deletions: 3, changedFiles: 2 }}
      viewedFiles={false}
      canComment={false}
      rangeComments={false}
      completionScope={null}
      onAskAboutLines={null}
      onAskAboutGuide={null}
      onAskForPictures={null}
      onFinishReview={null}
      onOpenFile={() => {}}
    />,
  );
  await expect.element(screen.getByText("Prose for the first layer.")).toBeVisible();

  // The thread's own panel state decides the binding, and a focused button skips the composer.
  const russianJ = new KeyboardEvent("keydown", {
    key: "о",
    code: "KeyJ",
    bubbles: true,
    cancelable: true,
  });
  const nextStop = screen.getByRole("button", { name: "Next layer" }).element();
  (nextStop as HTMLElement).focus();
  nextStop.dispatchEvent(russianJ);
  expect(russianJ.defaultPrevented).toBe(false);
  await expect.element(screen.getByText("Prose for the first layer.")).toBeVisible();
});

it("goes from the overview to a part on the blast radius map, asks about it and opens its layer", async () => {
  const [first, second, third] = threeStopGuide.stops;
  const guide: PullRequestReviewGuide = {
    ...threeStopGuide,
    overview: "Retries now wait between attempts.",
    architecture: null,
    blastRadius: {
      nodes: [
        {
          id: "retry",
          name: "retryRequest",
          kind: "function",
          role: "changed",
          summary: "Waits before each attempt.",
          path: "src/retry.ts",
        },
        {
          id: "client",
          name: "apiClient",
          kind: "module",
          role: "dependent",
          summary: "Now takes longer to give up.",
          path: "src/client.ts",
        },
        {
          id: "page",
          name: "statusPage",
          kind: "page",
          role: "dependent",
          summary: "Shows the time left.",
          path: null,
        },
      ],
      links: [
        { from: "page", to: "retry", label: "shows", citation: null },
        {
          from: "client",
          to: "retry",
          label: "calls",
          citation: { path: "src/client.ts", start: 4, end: 4, code: "await retryRequest(send);" },
        },
      ],
    },
    stops: [first!, { ...second!, buildsOn: [1], files: [{ path: "src/retry.ts" }] }, third!],
  };
  vi.mocked(useReviewGuideWriter).mockReturnValue({
    query: { isPending: false, error: null } as never,
    data: { guide, run: null, currentHeadSha: "head" },
    running: false,
    canWrite: true,
    write: async () => {},
  });
  const onAskAboutGuide = vi.fn();
  await page.viewport(1200, 800);
  await using screen = await render(
    <div className="h-[800px] w-[1200px]">
      <PullRequestGuideTab
        environmentId={EnvironmentId.make("environment")}
        reference={{ ...reference, number: 3 }}
        title="Test pull request"
        workspaceRoot="/workspace"
        active
        getShortcutContext={getShortcutContext}
        changes={{ additions: 12, deletions: 3, changedFiles: 2 }}
        viewedFiles={false}
        canComment={false}
        rangeComments={false}
        completionScope={null}
        onAskAboutLines={null}
        onAskAboutGuide={onAskAboutGuide}
        onAskForPictures={null}
        onFinishReview={null}
        onOpenFile={() => {}}
      />
    </div>,
  );
  await expect.element(screen.getByText("Retries now wait between attempts.")).toBeVisible();

  await userEvent.keyboard("j");
  const map = screen.getByRole("group", { name: "Blast radius map" });
  await userEvent.click(map.getByRole("button", { name: /statusPage/u }));
  await expect
    .element(screen.getByText("Not confirmed. Lighthouse cited no code for this."))
    .toBeVisible();
  await userEvent.click(map.getByRole("button", { name: /apiClient/u }));
  await expect.element(screen.getByText("Now takes longer to give up.")).toBeVisible();
  await expect
    .element(screen.getByRole("region", { name: "File contents" }))
    .toHaveTextContent("4await retryRequest(send);");
  await userEvent.click(screen.getByRole("button", { name: "Ask an agent" }));
  expect(onAskAboutGuide).toHaveBeenCalledExactlyOnceWith(
    {
      index: null,
      title: "apiClient",
      summary: "Now takes longer to give up.",
      excerpts: [expect.objectContaining({ path: "src/client.ts", start: 4, end: 4, side: "new" })],
    },
    "",
  );

  await userEvent.click(map.getByRole("button", { name: /retryRequest.*function/u }));
  await userEvent.click(screen.getByRole("button", { name: "Open in layer 2" }));
  await expect.element(screen.getByText("Prose for the second layer.")).toBeVisible();
  const dependsOn = screen.getByRole("group", { name: "Depends on" });
  await userEvent.click(dependsOn.getByRole("button", { name: "Layer 1" }));
  await expect.element(screen.getByText("Prose for the first layer.")).toBeVisible();
});

it("shows the files to read first before the layers are written", async () => {
  const startedAt = "2026-11-07T00:00:00.000Z";
  const draft: PullRequestReviewGuide = {
    ...threeStopGuide,
    generatedAt: startedAt,
    stops: [],
    fileReviews: [
      {
        path: "src/retry.ts",
        purpose: "Sends a request again after a failure.",
        change: "Waits before each attempt.",
        signals: [
          { kind: "logic", note: "Loop decides when to stop" },
          { kind: "auth", note: "Resends the sign-in token" },
        ],
        lines: [],
      },
    ],
  };
  const answer = (parts: ReadonlyArray<"file-reviews" | "layers">, written: typeof draft) =>
    vi.mocked(useReviewGuideWriter).mockReturnValue({
      query: { isPending: false, error: null } as never,
      data: {
        guide: null,
        run: { _tag: "Running", headSha: "head", startedAt, finishedParts: parts, draft: written },
        currentHeadSha: "head",
      },
      running: true,
      canWrite: true,
      write: async () => {},
    });
  const onOpenFile = vi.fn();
  const tab = (
    <PullRequestGuideTab
      environmentId={EnvironmentId.make("environment")}
      reference={{ ...reference, number: 4 }}
      title="Test pull request"
      workspaceRoot="/workspace"
      active
      getShortcutContext={getShortcutContext}
      changes={{ additions: 12, deletions: 3, changedFiles: 2 }}
      viewedFiles={false}
      canComment={false}
      rangeComments={false}
      completionScope={null}
      onAskAboutLines={null}
      onAskAboutGuide={null}
      onAskForPictures={null}
      onFinishReview={null}
      onOpenFile={onOpenFile}
    />
  );
  answer(["file-reviews"], draft);
  await using screen = await render(<div key="page">{tab}</div>);
  const reviewTour = screen.getByRole("navigation", { name: "Review tour" });
  await expect.element(reviewTour.getByRole("button", { name: "Overview" })).toBeVisible();
  expect(reviewTour.getByRole("button", { name: /First/u }).elements()).toEqual([]);
  await userEvent.click(screen.getByRole("button", { name: "Open in Code" }));
  expect(onOpenFile).toHaveBeenCalledExactlyOnceWith("src/retry.ts");

  answer(["file-reviews", "layers"], { ...draft, stops: threeStopGuide.stops });
  await screen.rerender(<section key="page">{tab}</section>);
  await expect.element(reviewTour.getByRole("button", { name: /First/u })).toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "Read first" })).toBeVisible();
});

it("keeps the overview numbers and bars inside their cards on a very large pull request", async () => {
  await page.viewport(900, 700);
  const paths = Array.from({ length: 120 }, (_, index) => `src/file${index}.ts`);
  await using screen = await render(
    <div className="@container/guide flex h-[600px] w-[580px]">
      <GuideOverview
        guide={{
          ...threeStopGuide,
          stops: threeStopGuide.stops.map((stop) => ({
            ...stop,
            files: paths.map((path) => ({ path })),
          })),
          fileReviews: paths.map((path) => ({
            path,
            purpose: "Sends a request again after a failure.",
            change: "Waits before each attempt.",
            signals: [
              { kind: "logic" as const, note: "Loop decides when to stop" },
              { kind: "auth" as const, note: "Resends the sign-in token" },
            ],
            lines: [],
          })),
        }}
        changes={{ additions: 18_184, deletions: 35_156, changedFiles: 1_082 }}
        seen={new Set()}
        isFileViewed={() => false}
        onOpenView={() => {}}
        onOpenFile={() => {}}
        onAsk={null}
      />
    </div>,
  );
  await expect.element(screen.getByText("1,082")).toBeVisible();
  const cards = [...screen.container.querySelectorAll("article > .grid > div")];
  expect(cards.map((card) => card.scrollWidth - card.clientWidth)).toEqual([0, 0, 0]);
  const bars = cards.map((card) => card.lastElementChild!);
  expect(new Set(bars.map((bar) => bar.getBoundingClientRect().top)).size).toBe(1);
  for (const segment of bars.flatMap((bar) => [...bar.children])) {
    expect(segment.getBoundingClientRect().width).toBeGreaterThan(0);
  }
});

const retryPatch = `diff --git a/src/retry.ts b/src/retry.ts
index 1111111..2222222 100644
--- a/src/retry.ts
+++ b/src/retry.ts
@@ -1,4 +1,7 @@
 export async function retryRequest(send) {
-  return send();
+  for (const delay of [100, 200]) {
+    await wait(delay);
+  }
+  return await send();
 }
 export const attempts = 2;
`;

it("shows a layer's diff beside summaries that can be filtered, commented on and marked viewed", async () => {
  const [file] = parsePatchFiles(retryPatch).flatMap((patch) => patch.files);
  guideDiffFiles.set("src/retry.ts", file!);
  const [first] = threeStopGuide.stops;
  const guide: PullRequestReviewGuide = {
    ...threeStopGuide,
    stops: [
      {
        ...first!,
        excerpts: [
          {
            path: "src/retry.ts",
            side: "new",
            start: 2,
            end: 4,
            caption: "Wait between attempts",
            summary: "Each attempt waits longer than the last.",
            complexity: "high",
          },
          {
            path: "src/retry.ts",
            side: "new",
            start: 5,
            end: 5,
            caption: "Return the last attempt",
            summary: "The caller still gets the final result.",
            complexity: "low",
          },
        ],
      },
    ],
  };
  vi.mocked(useReviewGuideWriter).mockReturnValue({
    query: { isPending: false, error: null } as never,
    data: { guide, run: null, currentHeadSha: "head" },
    running: false,
    canWrite: true,
    write: async () => {},
  });
  await page.viewport(1400, 800);
  await using screen = await render(
    <div className="h-[800px] w-[1400px]">
      <PullRequestGuideTab
        environmentId={EnvironmentId.make("environment")}
        reference={{ ...reference, number: 4 }}
        title="Test pull request"
        workspaceRoot="/workspace"
        active
        getShortcutContext={getShortcutContext}
        changes={{ additions: 4, deletions: 1, changedFiles: 1 }}
        viewedFiles
        canComment
        rangeComments
        completionScope={null}
        onAskAboutLines={null}
        onAskAboutGuide={null}
        onAskForPictures={null}
        onFinishReview={null}
        onOpenFile={() => {}}
      />
    </div>,
  );
  const context = screen.getByRole("complementary", { name: "Layer context" });
  await expect.element(context.getByText("Each attempt waits longer than the last.")).toBeVisible();
  await expect.element(screen.getByText("await wait(delay);")).toBeVisible();

  await userEvent.click(context.getByRole("button", { name: "High complexity" }));
  await expect.element(context.getByText("1 hidden by the complexity filter")).toBeVisible();
  await expect
    .element(context.getByRole("button", { name: /Wait between attempts/u }))
    .not.toBeInTheDocument();

  await userEvent.click(context.getByRole("button", { name: /Return the last attempt/u }));
  await expect.element(context.getByText("The caller still gets the final result.")).toBeVisible();
  await userEvent.click(context.getByRole("button", { name: "Comment", exact: true }));
  await userEvent.fill(screen.getByRole("textbox"), "Why await here?");
  await userEvent.click(context.getByRole("button", { name: "High complexity" }));
  await userEvent.click(context.getByRole("button", { name: /Wait between attempts/u }));
  await userEvent.click(context.getByRole("button", { name: "Comment", exact: true }).first());
  await userEvent.click(screen.getByRole("button", { name: "Add to review" }));
  await userEvent.click(context.getByRole("button", { name: "Comments 1" }));
  await expect.element(context.getByText("Why await here?")).toBeVisible();
  await expect.element(context.getByRole("button", { name: "retry.ts:5" })).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "Mark viewed" }));
  expect(filesViewed.setViewed).toHaveBeenCalledExactlyOnceWith(
    "src/retry.ts",
    true,
    file!.newObjectId,
  );
});

it("says which file to read first and why, then opens it at the line to start from", async () => {
  const [file] = parsePatchFiles(retryPatch).flatMap((patch) => patch.files);
  guideDiffFiles.set("src/retry.ts", file!);
  const [first, second] = threeStopGuide.stops;
  const guide: PullRequestReviewGuide = {
    ...threeStopGuide,
    overview: "Retries now wait between attempts.",
    stops: [
      { ...first!, files: [{ path: "src/log.ts" }, { path: "src/retry.test.ts" }] },
      { ...second!, files: [{ path: "src/retry.ts" }, { path: "pnpm-lock.yaml" }] },
    ],
    fileReviews: [
      {
        path: "src/retry.ts",
        purpose: "Sends a request again.",
        change: "Now waits first.",
        signals: [
          { kind: "auth", note: "" },
          { kind: "public-api", note: "" },
          { kind: "shared", note: "14" },
        ],
        lines: [{ line: 3, label: "the wait" }],
        question: "Which caller cannot wait?",
      },
    ],
  };
  vi.mocked(useReviewGuideWriter).mockReturnValue({
    query: { isPending: false, error: null } as never,
    data: { guide, run: null, currentHeadSha: "head" },
    running: false,
    canWrite: true,
    write: async () => {},
  });
  const onAskAboutGuide = vi.fn();
  await page.viewport(1200, 800);
  await using screen = await render(
    <div className="h-[800px] w-[1200px]">
      <PullRequestGuideTab
        environmentId={EnvironmentId.make("environment")}
        reference={{ ...reference, number: 5 }}
        title="Test pull request"
        workspaceRoot="/workspace"
        active
        getShortcutContext={getShortcutContext}
        changes={{ additions: 4, deletions: 1, changedFiles: 4 }}
        viewedFiles={false}
        canComment={false}
        rangeComments={false}
        completionScope={null}
        onAskAboutLines={null}
        onAskAboutGuide={onAskAboutGuide}
        onAskForPictures={null}
        onFinishReview={null}
        onOpenFile={() => {}}
      />
    </div>,
  );
  const readFirst = screen.getByRole("region", { name: "Read first" });
  await expect.element(readFirst.getByText("Read closely, score 7")).toBeInTheDocument();
  await expect
    .element(readFirst.getByRole("list", { name: "Why this score" }))
    .toHaveTextContent("Sign-in or security +3Used by other code +2Used by many files 14 +2");
  await expect.element(readFirst.getByText("1 to skim · 1 test · 1 generated")).toBeVisible();
  await userEvent.click(readFirst.getByRole("button", { name: "Ask an agent" }));
  expect(onAskAboutGuide).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ index: 1 }),
    "Which caller cannot wait?",
  );

  const rail = screen.getByRole("navigation", { name: "Review tour" });
  await userEvent.click(rail.getByRole("button", { name: "Files" }));
  for (const [group, name] of [
    ["Read closely", "retry.ts"],
    ["Skim", "log.ts"],
    ["Tests", "retry.test.ts"],
  ] as const) {
    const files = rail.getByRole("region", { name: group, exact: true });
    await expect.element(files.getByText(name, { exact: true })).toBeVisible();
  }
  await expect.element(rail.getByRole("button", { name: /pnpm-lock/u })).not.toBeInTheDocument();

  await userEvent.click(readFirst.getByRole("button", { name: "Line 3 the wait" }));
  await expect.element(screen.getByText("Prose for the second layer.")).toBeVisible();
  await expect.element(screen.getByText("await wait(delay);")).toBeVisible();
});

it("says what an unfinished review is missing, on the review and on the missing map", async () => {
  vi.mocked(useReviewGuideWriter).mockReturnValue({
    query: { isPending: false, error: null } as never,
    data: {
      guide: {
        ...threeStopGuide,
        overview: "Retries now wait between attempts.",
        architecture: null,
        blastRadius: null,
        incomplete: { sections: ["layers", "blast-radius"], unplacedFiles: 12 },
      },
      run: null,
      currentHeadSha: "head",
    },
    running: false,
    canWrite: true,
    write: async () => {},
  });
  await page.viewport(1200, 800);
  await using screen = await render(
    <div className="h-[800px] w-[1200px]">
      <PullRequestGuideTab
        environmentId={EnvironmentId.make("environment")}
        reference={{ ...reference, number: 6 }}
        title="Test pull request"
        workspaceRoot="/workspace"
        active
        getShortcutContext={getShortcutContext}
        changes={{ additions: 900, deletions: 3, changedFiles: 40 }}
        viewedFiles={false}
        canComment={false}
        rangeComments={false}
        completionScope={null}
        onAskAboutLines={null}
        onAskAboutGuide={null}
        onAskForPictures={null}
        onFinishReview={null}
        onOpenFile={() => {}}
      />
    </div>,
  );
  await expect
    .element(screen.getByRole("alert").getByRole("list"))
    .toHaveTextContent(
      "The text of one or more layersBlast radius12 changed files, listed under Other files",
    );

  await userEvent.keyboard("j");
  await expect.element(screen.getByText("Lighthouse did not finish this part.")).toBeVisible();
  await userEvent.keyboard("j");
  await expect
    .element(screen.getByText("This change does not add, remove or rewire any part of the system."))
    .toBeVisible();
});

const membersPlace = {
  id: "members",
  name: "Members page",
  kind: "Web page",
  status: "changed" as const,
  summary: "The status shows a colored badge.",
  howToOpen: "/members",
  paths: ["members.tsx"],
};

const visualChangesTab = (
  number: number,
  visualChanges: PullRequestReviewGuide["visualChanges"],
  visualCheck: PullRequestVisualCheck | null,
  onAskForPictures: ((places: ReadonlyArray<typeof membersPlace>) => void) | null = null,
) => {
  vi.mocked(useReviewGuideWriter).mockReturnValue({
    query: { isPending: false, error: null } as never,
    data: {
      guide: {
        ...threeStopGuide,
        overview: "The members page shows badges.",
        ...(visualChanges === undefined ? {} : { visualChanges }),
        stops: threeStopGuide.stops.map((stop, index) =>
          index === 1 ? { ...stop, files: [{ path: "members.tsx" }] } : stop,
        ),
      },
      visualCheck,
      run: null,
      currentHeadSha: "head",
    },
    running: false,
    canWrite: true,
    write: async () => {},
  });
  return (
    <div className="h-[800px] w-[1200px]">
      <PullRequestGuideTab
        environmentId={EnvironmentId.make("environment")}
        reference={{ ...reference, number }}
        title="Test pull request"
        workspaceRoot="/workspace"
        active
        getShortcutContext={getShortcutContext}
        changes={{ additions: 12, deletions: 3, changedFiles: 2 }}
        viewedFiles={false}
        canComment={false}
        rangeComments={false}
        completionScope={null}
        onAskAboutLines={null}
        onAskAboutGuide={null}
        onAskForPictures={onAskForPictures as never}
        onFinishReview={null}
        onOpenFile={() => {}}
      />
    </div>
  );
};

it("greys out visual changes with the reason when nobody sees a difference", async () => {
  await page.viewport(1200, 800);
  await using screen = await render(
    visualChangesTab(30, { reason: "Only changes how jobs are retried.", places: [] }, null),
  );
  const row = screen.getByRole("button", { name: "Visual changes" });
  await expect.element(row).toHaveAttribute("aria-disabled", "true");
  await row.hover();
  await expect.element(page.getByText("Only changes how jobs are retried.")).toBeVisible();
  await userEvent.keyboard("j");
  await expect.element(screen.getByText("Prose for the first layer.")).toBeVisible();
});

it("says that nothing was checked and asks an agent for pictures of the expected places", async () => {
  await page.viewport(1200, 800);
  const asked = vi.fn();
  await using screen = await render(
    visualChangesTab(31, { reason: "", places: [membersPlace] }, null, asked),
  );
  await userEvent.keyboard("j");
  await expect.element(screen.getByRole("heading", { name: "Not checked yet" })).toBeVisible();
  await expect.element(screen.getByText("The status shows a colored badge.")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Ask an agent for pictures" }));
  expect(asked).toHaveBeenCalledWith([membersPlace]);
});

it("shows a change before and after, opens its layer and comes back from there", async () => {
  await page.viewport(1200, 800);
  const text = (note: string, lines: ReadonlyArray<string>) => ({
    _tag: "Text" as const,
    note,
    lines,
    changedFrom: 1,
    changedTo: lines.length,
  });
  await using screen = await render(
    visualChangesTab(
      32,
      {
        reason: "",
        places: [membersPlace, { ...membersPlace, id: "billing", name: "Billing page" }],
      },
      {
        headSha: "older",
        compared: ["Members page", "Home page"],
        notOpened: ["Invoice email: needs a mail server"],
        changes: [
          {
            title: "The list ends with a total",
            placeIds: ["members"],
            paths: ["members.tsx"],
            alsoOn: ["Teams page"],
            before: text("no total", ["ada"]),
            after: text("a total", ["ada", "TOTAL 1"]),
          },
        ],
      },
    ),
  );
  await userEvent.keyboard("j");
  await expect
    .element(screen.getByRole("heading", { name: "1 change people can see" }))
    .toBeVisible();
  await expect
    .element(screen.getByText("These pictures are from before the latest push."))
    .toBeVisible();
  await expect
    .element(screen.getByRole("figure").nth(1))
    .toHaveTextContent("Aftera totaladaTOTAL 1");
  await expect.element(screen.getByText("Same change in: Teams page")).toBeVisible();
  await expect.element(screen.getByText("Invoice email: needs a mail server")).toBeInTheDocument();
  await expect.element(screen.getByText("Billing page")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Open in layer 2" }).first());
  await expect.element(screen.getByText("Prose for the second layer.")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "See 1 visual change" }));
  await expect.element(screen.getByText("TOTAL 1")).toBeVisible();
});

it("marks the changed part of a picture and says when a place is new", async () => {
  await page.viewport(1200, 800);
  await using screen = await render(
    visualChangesTab(
      33,
      { reason: "", places: [membersPlace] },
      {
        headSha: "head",
        compared: ["Members page"],
        notOpened: [],
        changes: [
          {
            title: "Members have a badge",
            placeIds: ["members"],
            paths: ["members.tsx"],
            alsoOn: [],
            before: null,
            after: {
              _tag: "Picture",
              note: "a colored badge",
              attachmentId: "after" as never,
              width: 400,
              height: 200,
              box: { x: 100, y: 50, width: 200, height: 100 },
            },
          },
        ],
      },
    ),
  );
  await userEvent.keyboard("j");
  await expect.element(screen.getByText("This did not exist before.")).toBeVisible();
  const picture = screen.getByRole("img", {
    name: "Members have a badge. After: a colored badge",
  });
  await expect.element(picture).toBeVisible();
  const shown = picture.element().getBoundingClientRect();
  const box = screen.getByTestId("visual-change-box").element().getBoundingClientRect();
  expect(Math.round((100 * (box.left - shown.left)) / shown.width)).toBe(25);
  expect(Math.round((100 * box.width) / shown.width)).toBe(50);
  expect(Math.round((100 * (box.top - shown.top)) / shown.height)).toBe(25);
});

it("shows which parts of a running review are done", async () => {
  vi.mocked(useReviewGuideWriter).mockReturnValue({
    query: { isPending: false, error: null } as never,
    data: {
      guide: null,
      run: {
        _tag: "Running",
        headSha: "head",
        startedAt: "2026-11-07T00:00:00.000Z",
        finishedParts: ["architecture", "file-reviews"],
      },
      currentHeadSha: "head",
    },
    running: true,
    canWrite: true,
    write: async () => {},
  });
  await using screen = await render(
    <PullRequestGuideTab
      environmentId={EnvironmentId.make("environment")}
      reference={{ ...reference, number: 7 }}
      title="Test pull request"
      workspaceRoot="/workspace"
      active
      getShortcutContext={getShortcutContext}
      changes={{ additions: 12, deletions: 3, changedFiles: 2 }}
      viewedFiles={false}
      canComment={false}
      rangeComments={false}
      completionScope={null}
      onAskAboutLines={null}
      onAskAboutGuide={null}
      onAskForPictures={null}
      onFinishReview={null}
      onOpenFile={() => {}}
    />,
  );
  const progress = screen.getByRole("list", { name: "Lighthouse progress" });
  await expect.element(progress).toBeVisible();
  const isDone = (name: string) =>
    progress.getByRole("listitem").filter({ hasText: name }).getByLabelText("Done").elements()
      .length === 1;
  expect(
    ["Layers", "Files to read first", "Blast radius", "Architecture impact"].map(isDone),
  ).toEqual([false, true, false, true]);
});

it("keeps the finished parts readable when the rest of a review fails", async () => {
  vi.mocked(useReviewGuideWriter).mockReturnValue({
    query: { isPending: false, error: null } as never,
    data: {
      guide: null,
      run: {
        _tag: "Failed",
        headSha: "head",
        failedAt: "2026-11-07T00:01:00.000Z",
        detail: "The agent did not answer.",
        draft: {
          ...threeStopGuide,
          stops: [],
          fileReviews: [
            {
              path: "src/retry.ts",
              purpose: "Sends a request again after a failure.",
              change: "Waits before each attempt.",
              signals: [{ kind: "logic", note: "Loop decides when to stop" }],
              lines: [],
            },
          ],
        },
      },
      currentHeadSha: "head",
    },
    running: false,
    canWrite: true,
    write: async () => {},
  });
  await using screen = await render(
    <PullRequestGuideTab
      environmentId={EnvironmentId.make("environment")}
      reference={{ ...reference, number: 8 }}
      title="Test pull request"
      workspaceRoot="/workspace"
      active
      getShortcutContext={getShortcutContext}
      changes={{ additions: 12, deletions: 3, changedFiles: 2 }}
      viewedFiles={false}
      canComment={false}
      rangeComments={false}
      completionScope={null}
      onAskAboutLines={null}
      onAskAboutGuide={null}
      onAskForPictures={null}
      onFinishReview={null}
      onOpenFile={() => {}}
    />,
  );
  await expect
    .element(screen.getByText("You can still read the parts that were done."))
    .toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Run again" })).toBeVisible();
  await expect.element(screen.getByText("Sends a request again after a failure.")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Open in Code" })).toBeVisible();
});
