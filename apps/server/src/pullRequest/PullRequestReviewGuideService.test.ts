import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as Tracer from "effect/Tracer";
import { PNG } from "pngjs";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { RepositoryIdentity } from "@t3tools/contracts/environment";
import { TextGenerationError } from "@t3tools/contracts/git";
import type { PullRequestActivity, PullRequestRef } from "@t3tools/contracts/pullRequest";
import type {
  PullRequestReviewGuide,
  PullRequestReviewGuideIncomplete,
  PullRequestReviewGuidePart,
  PullRequestPictureBox,
} from "@t3tools/contracts/pullRequestReviewGuide";
import { SourceControlProviderKind } from "@t3tools/contracts/sourceControl";
import type { ReviewGuideGenerationResult } from "@t3tools/provider-core/server/textGeneration";
import * as TextGenerationOperations from "@t3tools/provider-core/server/textGenerationOperations";
import type {
  ProviderChangeRequestDetail,
  ProviderChangeRequestStack,
} from "@t3tools/source-control-core/server/PullRequestProvider";
import { fakePullRequestProvider } from "@t3tools/source-control-testing/fakeSourceControlDriver";

import * as ServerConfig from "../config.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as PullRequestReviewGuides from "../persistence/PullRequestReviewGuides.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as TextGeneration from "../textGeneration/TextGeneration.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import { makePullRequestServiceHarness } from "../../testkit/PullRequestServiceHarness.ts";
import * as PullRequestReviewGuideService from "./PullRequestReviewGuideService.ts";
import * as PullRequestService from "./PullRequestService.ts";
import type { VisualCheckSubmission } from "./pullRequestVisualCheckFiles.ts";

const projectId = ProjectId.make("project-1");
const ACME_APP: RepositoryIdentity = {
  canonicalKey: "github.com/acme/app",
  locator: {
    source: "git-remote",
    remoteName: "origin",
    remoteUrl: "https://github.com/acme/app.git",
  },
  provider: SourceControlProviderKind.make("github"),
  displayName: "acme/app",
  owner: "acme",
  name: "app",
};

const reference: PullRequestRef = {
  projectId,
  host: "github.com",
  repository: "acme/app",
  number: 7,
};

const git = (cwd: string, args: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const driver = yield* GitVcsDriver.GitVcsDriver;
    const result = yield* driver.execute({ operation: "test.git", cwd, args, timeoutMs: 10_000 });
    return result.stdout.trim();
  });

const makeRepositories = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-guide-" });
  const remote = `${root}/remote`;
  const workspace = `${root}/workspace`;
  yield* fs.makeDirectory(remote);
  yield* git(remote, ["init", "--quiet", "--initial-branch=main"]);
  yield* git(remote, ["config", "user.email", "test@example.com"]);
  yield* git(remote, ["config", "user.name", "Test"]);
  const commit = (path: string, message: string, contents = message) =>
    fs
      .writeFileString(`${remote}/${path}`, contents)
      .pipe(
        Effect.andThen(git(remote, ["add", path])),
        Effect.andThen(git(remote, ["commit", "--quiet", "-m", message])),
        Effect.andThen(git(remote, ["rev-parse", "HEAD"])),
      );
  yield* commit("base.txt", "base");
  yield* git(remote, ["checkout", "--quiet", "-b", "stack-base"]);
  const lowerSha = yield* commit("lower.txt", "lower layer");
  yield* git(remote, ["checkout", "--quiet", "-b", "feature"]);
  const headSha = yield* commit(
    "feature.txt",
    "the change",
    Array.from({ length: 10 }, (_, index) => `line ${index + 1}`).join("\n") + "\n",
  );
  yield* git(remote, ["checkout", "--quiet", "-b", "upper"]);
  const upperSha = yield* commit("upper.txt", "upper layer");
  yield* git(remote, ["checkout", "--quiet", "main"]);
  yield* commit("unrelated.txt", "main moved on");
  yield* git(root, ["clone", "--quiet", remote, workspace]);
  return { root, remote, workspace, headSha, lowerSha, upperSha };
});

const changeRequestDetail = (headSha: string): ProviderChangeRequestDetail => ({
  number: 7,
  title: "Add the feature",
  url: "https://github.com/acme/app/pull/7",
  author: { login: "octocat", name: null, avatarUrl: null },
  body: "Adds the feature.",
  baseBranch: "stack-base",
  headBranch: "feature",
  headSha,
  state: "open",
  isDraft: false,
  mergeability: "mergeable",
  additions: 10,
  deletions: 0,
  changedFiles: 1,
  createdAt: "2026-07-01T00:00:00Z",
  updatedAt: "2026-07-02T00:00:00Z",
  mergedAt: null,
  closedAt: null,
  reviewRequestLogins: [],
  reviewers: [],
  labels: [],
  checks: [],
  mergeCapabilities: { merge: true, squash: true, rebase: true },
  viewerPermissions: {
    actions: ["merge"],
    comment: true,
    resolve: true,
    verdicts: ["comment", "approve", "request-changes"],
    requestReviewers: true,
  },
});

const activity: PullRequestActivity = {
  comments: [],
  commentCount: 0,
  commentsTruncated: false,
  reviewThreads: [],
  commits: [],
};

const stack = (repositories: {
  readonly headSha: string;
  readonly lowerSha: string;
  readonly upperSha: string;
}): ProviderChangeRequestStack => ({
  id: "stack",
  number: 1,
  url: "https://example.com/stack/1",
  base: "main",
  layers: [
    {
      number: 6,
      title: "Lower",
      headSha: repositories.lowerSha,
      headBranch: "stack-base",
      state: "open",
    },
    {
      number: 7,
      title: "Add the feature",
      headSha: repositories.headSha,
      headBranch: "feature",
      state: "open",
    },
    {
      number: 8,
      title: "Upper",
      headSha: repositories.upperSha.slice(0, 12),
      headBranch: "upper",
      state: "open",
    },
    { number: 9, title: "Unpushed", headSha: "f".repeat(40), headBranch: "gone", state: "open" },
  ],
});

const makeServices = (input: {
  readonly root: string;
  readonly remote: string;
  readonly workspace: string;
  readonly headSha: string;
  readonly lowerSha: string;
  readonly upperSha: string;
  readonly generate: TextGeneration.TextGeneration["Service"]["generateReviewGuide"];
  readonly stored: Deferred.Deferred<void>;
  readonly activity?: PullRequestActivity;
  readonly detail?: Partial<ProviderChangeRequestDetail>;
  readonly identity?: RepositoryIdentity;
  readonly locator?: RepositoryIdentity["locator"];
  readonly worktreesDirectory?: string;
  readonly gitDriver?: GitVcsDriver.GitVcsDriver["Service"];
  readonly checksClaims?: boolean;
}) =>
  Effect.gen(function* () {
    const prHarness = yield* makePullRequestServiceHarness({
      projects: [
        {
          id: projectId,
          title: "App",
          workspaceRoot: input.workspace,
          defaultModelSelection: null,
          scripts: [],
          repositoryIdentity: {
            ...(input.identity ?? ACME_APP),
            locator: input.locator ?? { ...ACME_APP.locator, remoteUrl: input.remote },
          },
          createdAt: "2026-07-01T00:00:00.000Z",
          updatedAt: "2026-07-01T00:00:00.000Z",
        },
      ],
      providers: [
        fakePullRequestProvider(SourceControlProviderKind.make("github"), {
          getChangeRequest: () =>
            Effect.succeed({ ...changeRequestDetail(input.headSha), ...input.detail }),
          getChangeRequestActivity: () => Effect.succeed(input.activity ?? activity),
          getChangeRequestStack: () => Effect.succeed(stack(input)),
        }),
      ],
    });
    const textGeneration = TextGeneration.TextGeneration.of({
      ...TextGenerationOperations.fromRunner("Test", (request) =>
        Effect.fail(
          new TextGenerationError({
            operation: request.operation,
            detail: `Test runner does not handle ${request.operation}.`,
          }),
        ),
      ),
      generateReviewGuide: input.generate,
    });
    const baseLayer = PullRequestReviewGuideService.layer.pipe(
      Layer.provide(
        Layer.effect(
          PullRequestReviewGuides.PullRequestReviewGuideRepository,
          Effect.gen(function* () {
            const repository = yield* PullRequestReviewGuides.PullRequestReviewGuideRepository;
            return {
              get: repository.get,
              put: (key, guide) =>
                repository
                  .put(key, guide)
                  .pipe(Effect.tap(() => Deferred.succeed(input.stored, undefined))),
            } satisfies PullRequestReviewGuides.PullRequestReviewGuideRepository["Service"];
          }),
        ).pipe(Layer.provide(PullRequestReviewGuides.layer)),
      ),
      Layer.provideMerge(prHarness.layer),
      Layer.provide(Layer.succeed(ProjectService.ProjectService, prHarness.projectService)),
      Layer.provide(ProviderRegistry.layerEmpty),
      Layer.provide(Layer.succeed(TextGeneration.TextGeneration, textGeneration)),
      Layer.provide(
        ServerSettings.layerTest({
          reviewGuidesEnabled: true,
          reviewGuideClaimChecksEnabled: input.checksClaims ?? false,
          ...(input.worktreesDirectory === undefined
            ? {}
            : { worktreesDirectory: input.worktreesDirectory }),
        }),
      ),
      Layer.provide(ServerConfig.layerTest(input.root, { prefix: "t3-review-guide-config-" })),
    );
    return yield* Layer.build(
      input.gitDriver === undefined
        ? baseLayer
        : baseLayer.pipe(Layer.provide(Layer.succeed(GitVcsDriver.GitVcsDriver, input.gitDriver))),
    );
  });

const makeService = (input: Parameters<typeof makeServices>[0]) =>
  makeServices(input).pipe(
    Effect.map(Context.get(PullRequestReviewGuideService.PullRequestReviewGuideService)),
  );

const layerBase = Layer.mergeAll(
  GitVcsDriver.layer.pipe(
    Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "t3-review-guide-git-" })),
    Layer.provideMerge(VcsProcess.layer),
  ),
  SqlitePersistence.layerMemory,
).pipe(Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)));

// A run forks into the service's scope, so a test learns it settled when the run's `write` span
// ends; the run records its outcome synchronously right after.
const watchRuns = Effect.gen(function* () {
  const ended = yield* Queue.unbounded<void>();
  const shown = yield* Queue.unbounded<void>();
  const queueOf = new Map([
    ["PullRequestReviewGuideService.write", ended],
    ["PullRequestReviewGuideService.showAnswer", shown],
  ]);
  const tracer = Tracer.make({
    span: (options) => {
      const span = new Tracer.NativeSpan(options);
      const queue = queueOf.get(options.name);
      if (queue === undefined) return span;
      const end = span.end.bind(span);
      span.end = (endTime, exit) => {
        end(endTime, exit);
        Queue.offerUnsafe(queue, undefined);
      };
      return span;
    },
  });
  return {
    generate: (
      service: PullRequestReviewGuideService.PullRequestReviewGuideService["Service"],
      input: PullRequestRef,
    ) => service.generate(input).pipe(Effect.withTracer(tracer)),
    partsShown: (
      count: number,
      service: PullRequestReviewGuideService.PullRequestReviewGuideService["Service"],
      input: PullRequestRef,
    ) => Queue.takeN(shown, count).pipe(Effect.andThen(service.get(input))),
    settled: (
      service: PullRequestReviewGuideService.PullRequestReviewGuideService["Service"],
      input: PullRequestRef,
    ) => Queue.take(ended).pipe(Effect.andThen(service.get(input))),
  };
});

it.layer(layerBase, { excludeTestServices: true })("PullRequestReviewGuideService", (it) => {
  it.effect("refuses to write a guide for a head that is not a commit hash", () =>
    Effect.gen(function* () {
      const repositories = yield* makeRepositories;
      const workspace = `${repositories.root}/single-branch`;
      yield* git(repositories.root, [
        "clone",
        "--quiet",
        "--no-local",
        "--single-branch",
        "--branch",
        "main",
        `${repositories.root}/remote`,
        workspace,
      ]);
      yield* git(workspace, ["fetch", "--quiet", "origin", "feature"]);
      const stored = yield* Deferred.make<void>();
      const driver = yield* GitVcsDriver.GitVcsDriver;
      const fetchedRefs: Array<string> = [];
      let generated = 0;
      const observedDriver: GitVcsDriver.GitVcsDriver["Service"] = {
        ...driver,
        execute: (call) =>
          Effect.gen(function* () {
            const ref = call.args.at(-1);
            if (call.args[0] === "fetch" && ref !== undefined) {
              fetchedRefs.push(ref);
            }
            return yield* driver.execute(call);
          }),
      };
      const service = yield* makeService({
        ...repositories,
        headSha: `--upload-pack=touch ${repositories.root}/injected`,
        workspace,
        stored,
        identity: {
          ...ACME_APP,
          canonicalKey: "github.com/acme/refused-head",
          displayName: "acme/refused-head",
          name: "refused-head",
        },
        gitDriver: observedDriver,
        generate: () =>
          Effect.sync(() => {
            generated += 1;
            return { stops: [] };
          }),
      });
      const guideReference = { ...reference, repository: "acme/refused-head" };
      const runs = yield* watchRuns;
      yield* runs.generate(service, guideReference);
      const result = yield* runs.settled(service, guideReference);
      assert.isFalse(yield* Deferred.isDone(stored), "a guide was written");
      assert.strictEqual(result.run?._tag, "Failed");
      const detail = result.run?._tag === "Failed" ? result.run.detail : "";
      assert.include(detail, "not a commit hash");
      // Only the host's own head ref is tried.
      assert.notInclude(detail, "refs/merge-requests/");
      assert.strictEqual(generated, 0);
      assert.isFalse(fetchedRefs.some((ref) => ref.startsWith("-")));
      const fs = yield* FileSystem.FileSystem;
      assert.isFalse(yield* fs.exists(`${repositories.root}/injected`));
    }),
  );

  it.effect.each(["rewritten", "configured"] as const)(
    "measures only the PR change through the renamed remote matched by its %s URL",
    (locatorUrl) =>
      Effect.gen(function* () {
        const repositories = yield* makeRepositories;
        const fork = `${repositories.root}/fork`;
        yield* git(repositories.root, ["clone", "--quiet", repositories.remote, fork]);
        yield* git(fork, ["branch", "stack-base", "main~1"]);
        // The cached identity still names origin, which now belongs to the stale fork.
        yield* git(repositories.workspace, ["remote", "rename", "origin", "upstream"]);
        yield* git(repositories.workspace, ["remote", "add", "origin", fork]);
        yield* git(repositories.workspace, [
          "config",
          `url.${repositories.remote}.insteadOf`,
          "review-upstream:",
        ]);
        yield* git(repositories.workspace, ["remote", "set-url", "upstream", "review-upstream:"]);
        const changed = yield* Deferred.make<string>();
        const driver = yield* GitVcsDriver.GitVcsDriver;
        const stored = yield* Deferred.make<void>();
        const service = yield* makeService({
          ...repositories,
          ...(locatorUrl === "configured"
            ? { locator: { ...ACME_APP.locator, remoteUrl: "review-upstream:" } }
            : {}),
          stored,
          generate: (input) =>
            git(input.cwd, ["diff", "--name-only", `${input.baseCommit}...HEAD`]).pipe(
              Effect.provideService(GitVcsDriver.GitVcsDriver, driver),
              Effect.orDie,
              Effect.flatMap((names) => Deferred.succeed(changed, names)),
              Effect.as({ stops: [] }),
            ),
        });
        yield* service.generate(reference);
        assert.strictEqual(yield* Deferred.await(changed), "feature.txt");
        yield* Deferred.await(stored);
        const result = yield* service.get(reference);
        assert.strictEqual(result.guide?.headSha, repositories.headSha);
        assert.deepStrictEqual(result.guide?.stops[0]?.files, [{ path: "feature.txt" }]);
      }),
  );

  it.effect("checks the head out under the configured worktree location", () =>
    Effect.gen(function* () {
      const repositories = yield* makeRepositories;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      // Not created yet: the run makes it, as a thread worktree would.
      const worktreesDirectory = path.join(repositories.root, "external-drive", "worktrees");
      const checkout = yield* Deferred.make<string>();
      const stored = yield* Deferred.make<void>();
      const service = yield* makeService({
        ...repositories,
        stored,
        worktreesDirectory,
        generate: (input) => Deferred.succeed(checkout, input.cwd).pipe(Effect.as({ stops: [] })),
      });
      yield* service.generate(reference);
      const cwd = yield* Deferred.await(checkout);
      yield* Deferred.await(stored);
      assert.isTrue(
        cwd.startsWith(path.join(worktreesDirectory, "review-guide-")),
        `checkout ${cwd} is outside ${worktreesDirectory}`,
      );
      assert.deepStrictEqual(yield* fs.readDirectory(worktreesDirectory), []);
    }),
  );

  it.effect("keeps excerpts despite the checkout's diff driver and a failing hook", () =>
    Effect.gen(function* () {
      const repositories = yield* makeRepositories;
      const fs = yield* FileSystem.FileSystem;
      yield* fs.writeFileString(
        `${repositories.workspace}/.git/info/attributes`,
        "feature.txt diff=blank\n",
      );
      yield* git(repositories.workspace, ["config", "diff.blank.textconv", "true"]);
      const hook = `${repositories.workspace}/.git/hooks/post-checkout`;
      yield* fs.writeFileString(hook, "#!/bin/sh\nexit 1\n");
      yield* fs.chmod(hook, 0o755);
      yield* fs.writeFileString(`${repositories.root}/outside.txt`, "secret\n");
      const stored = yield* Deferred.make<void>();
      const service = yield* makeService({
        ...repositories,
        stored,
        generate: () =>
          Effect.succeed({
            stops: [
              {
                title: "The feature",
                summary: "The change.",
                attention: null,
                excerpts: [{ path: "feature.txt", side: "new", start: 1, end: 3, caption: "" }],
                files: [],
                notes: [],
                questions: [],
              },
            ],
            blastRadius: {
              nodes: ["feature", "reader"].map((id) => ({
                id,
                name: id,
                kind: "",
                role: "changed" as const,
                summary: "",
                path: null,
              })),
              links: ["feature.txt", "../outside.txt"].map((path) => ({
                from: "reader",
                to: "feature",
                label: path,
                citation: { path, start: 1, end: 1 },
              })),
            },
          }),
      });
      const runs = yield* watchRuns;
      yield* runs.generate(service, reference);
      const result = yield* runs.settled(service, reference);
      assert.notStrictEqual(result.run?._tag, "Failed", JSON.stringify(result.run));
      assert.deepStrictEqual(result.guide?.stops[0]?.excerpts, [
        { path: "feature.txt", side: "new", start: 1, end: 3, caption: "" },
      ]);
      assert.deepStrictEqual(
        result.guide?.blastRadius?.links.map((link) => link.citation?.path ?? null),
        ["feature.txt", null],
      );
    }),
  );

  const layerOf = (title: string, files: ReadonlyArray<{ readonly path: string }>) => ({
    title,
    summary: "Writes ten lines.",
    attention: null,
    excerpts: [],
    files,
    notes: [],
    questions: [],
  });
  type Answer = Effect.Effect<Partial<ReviewGuideGenerationResult>, TextGenerationError>;
  const finished: Answer = Effect.succeed({
    stops: [layerOf("Add the feature", [{ path: "feature.txt" }])],
  });
  const unfinished: Answer = Effect.succeed({ stops: [layerOf("Start the feature", [])] });
  const failed: Answer = Effect.fail(
    new TextGenerationError({
      operation: "generateReviewGuide",
      detail: "The agent did not answer.",
    }),
  );
  const maps: Record<Exclude<PullRequestReviewGuidePart, "layers">, Answer> = {
    "file-reviews": Effect.succeed({ fileReviews: [] }),
    "blast-radius": Effect.succeed({ blastRadius: null }),
    architecture: Effect.succeed({ architecture: null }),
    "visual-changes": Effect.succeed({
      visualChanges: { reason: "Only adds a text file.", places: [] },
    }),
  };

  it.effect.each<{
    readonly outcome: string;
    readonly answers: Partial<Record<PullRequestReviewGuidePart, ReadonlyArray<Answer>>>;
    readonly title: string;
    readonly incomplete: PullRequestReviewGuideIncomplete | undefined;
  }>([
    {
      outcome: "keeps a finished rerun of the layers",
      answers: { layers: [unfinished, finished] },
      title: "Add the feature",
      incomplete: undefined,
    },
    {
      outcome: "keeps the first layers when the rerun is unfinished too",
      answers: { layers: [unfinished, unfinished] },
      title: "Start the feature",
      incomplete: { sections: [], unplacedFiles: 1 },
    },
    {
      outcome: "keeps the first layers when the rerun fails",
      answers: { layers: [unfinished, failed] },
      title: "Start the feature",
      incomplete: { sections: [], unplacedFiles: 1 },
    },
    {
      outcome: "reruns nothing when every part is finished",
      answers: { layers: [finished] },
      title: "Add the feature",
      incomplete: undefined,
    },
    {
      outcome: "reruns only the map that failed",
      answers: { layers: [finished], "blast-radius": [failed, maps["blast-radius"]] },
      title: "Add the feature",
      incomplete: undefined,
    },
    {
      outcome: "keeps the layers when a map fails twice",
      answers: { layers: [finished], architecture: [failed, failed] },
      title: "Add the feature",
      incomplete: { sections: ["architecture"], unplacedFiles: 0 },
    },
  ])("$outcome", ({ answers, title, incomplete }) =>
    Effect.gen(function* () {
      const repositories = yield* makeRepositories;
      const stored = yield* Deferred.make<void>();
      const answersOf: Record<PullRequestReviewGuidePart, ReadonlyArray<Answer>> = {
        layers: [],
        "file-reviews": [maps["file-reviews"]],
        "blast-radius": [maps["blast-radius"]],
        architecture: [maps.architecture],
        "visual-changes": [maps["visual-changes"]],
        ...answers,
      };
      const calls: Array<PullRequestReviewGuidePart> = [];
      const service = yield* makeService({
        ...repositories,
        stored,
        generate: ({ part }) =>
          Effect.suspend(() => {
            const answer = answersOf[part][calls.filter((call) => call === part).length];
            calls.push(part);
            return answer ?? Effect.die("One run too many");
          }),
      });
      const runs = yield* watchRuns;
      yield* runs.generate(service, reference);
      const result = yield* runs.settled(service, reference);
      assert.isNull(result.run, JSON.stringify(result.run));
      assert.strictEqual(calls.length, Object.values(answersOf).flat().length);
      assert.strictEqual(result.guide?.stops[0]?.title, title);
      assert.deepStrictEqual(result.guide?.incomplete, incomplete);
    }),
  );

  it.effect("writes the parts at the same time and shows each one as it finishes", () =>
    Effect.gen(function* () {
      const unreviewed = { ...reference, number: 21 };
      const repositories = yield* makeRepositories;
      const stored = yield* Deferred.make<void>();
      const started = yield* Queue.unbounded<PullRequestReviewGuidePart>();
      const layersMayFinish = yield* Deferred.make<void>();
      const service = yield* makeService({
        ...repositories,
        stored,
        generate: ({ part }) =>
          Queue.offer(started, part).pipe(
            Effect.andThen(
              part === "layers"
                ? Deferred.await(layersMayFinish).pipe(Effect.andThen(finished))
                : maps[part],
            ),
          ),
      });
      const runs = yield* watchRuns;
      yield* runs.generate(service, unreviewed);
      assert.sameMembers(yield* Queue.takeN(started, 5), [
        "layers",
        "file-reviews",
        "blast-radius",
        "architecture",
        "visual-changes",
      ]);
      const { run } = yield* runs.partsShown(4, service, unreviewed);
      assert.sameMembers(run?._tag === "Running" ? [...(run.finishedParts ?? [])] : [], [
        "file-reviews",
        "blast-radius",
        "architecture",
        "visual-changes",
      ]);
      const draft = run?._tag === "Running" ? run.draft : undefined;
      assert.deepStrictEqual(draft?.stops, []);
      assert.deepStrictEqual(draft?.fileReviews, []);
      assert.isNull(draft?.architecture);
      assert.isUndefined(draft?.incomplete);
      yield* Deferred.succeed(layersMayFinish, undefined);
      const written = yield* runs.settled(service, unreviewed);
      assert.isNull(written.run);
      assert.strictEqual(written.guide?.stops[0]?.title, "Add the feature");
      assert.strictEqual(written.guide?.generatedAt, draft?.generatedAt);
    }),
  );

  it.effect("sends no draft while the last review is still there to read", () =>
    Effect.gen(function* () {
      const reviewed = { ...reference, number: 24 };
      const repositories = yield* makeRepositories;
      const stored = yield* Deferred.make<void>();
      const layersMayFinish = yield* Deferred.make<void>();
      let layers = finished;
      const service = yield* makeService({
        ...repositories,
        stored,
        generate: ({ part }) => (part === "layers" ? layers : maps[part]),
      });
      const runs = yield* watchRuns;
      yield* runs.generate(service, reviewed);
      yield* runs.partsShown(5, service, reviewed);
      yield* runs.settled(service, reviewed);
      layers = Deferred.await(layersMayFinish).pipe(Effect.andThen(finished));
      yield* runs.generate(service, reviewed);
      const { guide, run } = yield* runs.partsShown(4, service, reviewed);
      assert.strictEqual(guide?.stops[0]?.title, "Add the feature");
      assert.strictEqual(run?._tag === "Running" ? run.finishedParts?.length : 0, 4);
      assert.isUndefined(run?.draft);
      yield* Deferred.succeed(layersMayFinish, undefined);
      yield* runs.settled(service, reviewed);
    }),
  );

  it.effect("keeps the finished parts of a review whose layers failed", () =>
    Effect.gen(function* () {
      const unreviewed = { ...reference, number: 22 };
      const repositories = yield* makeRepositories;
      const stored = yield* Deferred.make<void>();
      const layersMayFail = yield* Deferred.make<void>();
      const service = yield* makeService({
        ...repositories,
        stored,
        generate: ({ part }) =>
          part === "layers"
            ? Deferred.await(layersMayFail).pipe(Effect.andThen(failed))
            : maps[part],
      });
      const runs = yield* watchRuns;
      yield* runs.generate(service, unreviewed);
      yield* runs.partsShown(4, service, unreviewed);
      yield* Deferred.succeed(layersMayFail, undefined);
      const { run } = yield* runs.settled(service, unreviewed);
      assert.strictEqual(run?._tag, "Failed");
      assert.deepStrictEqual(run?.draft?.stops, []);
      assert.deepStrictEqual(run?.draft?.fileReviews, []);
      assert.isNull(run?.draft?.blastRadius);
    }),
  );

  it.effect("corrects a finished part once its claims are checked", () =>
    Effect.gen(function* () {
      const unreviewed = { ...reference, number: 23 };
      const repositories = yield* makeRepositories;
      const stored = yield* Deferred.make<void>();
      const checkMayFinish = yield* Deferred.make<void>();
      const service = yield* makeService({
        ...repositories,
        stored,
        checksClaims: true,
        generate: ({ part, claimsToCheck }) =>
          claimsToCheck !== undefined
            ? Deferred.await(checkMayFinish).pipe(
                Effect.as({
                  checkedClaims: Object.keys(claimsToCheck).map((id) => ({
                    id,
                    verdict: "wrong" as const,
                    correction: "Writes ten lines.",
                    status: null,
                    signalApplies: true,
                  })),
                }),
              )
            : part === "layers"
              ? finished
              : part === "file-reviews"
                ? Effect.succeed({
                    fileReviews: [
                      {
                        path: "feature.txt",
                        purpose: "",
                        change: "Writes nine lines.",
                        signals: [{ kind: "maintainer", note: "named by the maintainer" }],
                        callers: [],
                        lines: [],
                      },
                    ],
                  })
                : maps[part],
      });
      const runs = yield* watchRuns;
      yield* runs.generate(service, unreviewed);
      const { run } = yield* runs.partsShown(5, service, unreviewed);
      const changeIn = (guide: PullRequestReviewGuide | null | undefined) =>
        guide?.fileReviews?.[0]?.change;
      assert.strictEqual(
        changeIn(run?._tag === "Running" ? run.draft : null),
        "Writes nine lines.",
      );
      yield* Deferred.succeed(checkMayFinish, undefined);
      const written = yield* runs.settled(service, unreviewed);
      assert.strictEqual(changeIn(written.guide), "Writes ten lines.");
    }),
  );

  const pictureOf = (rows: number, painted?: PullRequestPictureBox) => {
    const picture = new PNG({ width: 1000, height: rows });
    picture.data.fill(255);
    for (let y = painted?.y ?? 0; y < (painted ? painted.y + painted.height : 0); y++) {
      for (let x = painted!.x; x < painted!.x + painted!.width; x++) {
        picture.data[(y * picture.width + x) * 4] = 0;
      }
    }
    return PNG.sync.write(picture);
  };
  const visualChange = {
    title: "The status shows a colored badge",
    placeIds: ["members"],
    paths: ["feature.txt"],
    alsoOn: [],
  };

  const visualCheckHarness = Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const repositories = yield* makeRepositories;
    const services = yield* makeServices({
      ...repositories,
      stored: yield* Deferred.make<void>(),
      generate: ({ part }) => (part === "layers" ? finished : maps[part]),
    });
    const service = Context.get(
      services,
      PullRequestReviewGuideService.PullRequestReviewGuideService,
    );
    const pullRequests = Context.get(services, PullRequestService.PullRequestService);
    const config = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-pictures-" });
    const picture = (name: string, bytes: Uint8Array) =>
      fileSystem.writeFile(`${config}/${name}`, bytes).pipe(Effect.as(`${config}/${name}`));
    const save = (
      changes: VisualCheckSubmission["changes"],
      readableFolder: string | null = config,
    ) =>
      service.saveVisualCheck(
        reference,
        {
          headSha: repositories.headSha,
          compared: ["Members page"],
          notOpened: ["Billing page: needs a card"],
          changes,
        },
        readableFolder,
      );
    return { fileSystem, repositories, service, pullRequests, picture, save };
  });

  it.effect("marks the difference, crops both pictures around it and keeps them on a rerun", () =>
    Effect.gen(function* () {
      const { repositories, service, picture, save } = yield* visualCheckHarness;
      const badge = { x: 600, y: 700, width: 80, height: 20 };
      const { visualCheck, mostlyDifferent } = yield* save([
        {
          ...visualChange,
          before: { note: "plain text", path: yield* picture("before.png", pictureOf(1500)) },
          after: { note: "green badge", path: yield* picture("after.png", pictureOf(1500, badge)) },
        },
      ]);
      const [change] = visualCheck?.changes ?? [];
      const expected = {
        _tag: "Picture" as const,
        width: 480,
        height: 240,
        box: { x: 194, y: 104, width: 92, height: 32 },
      };
      assert.deepInclude(change?.before, { ...expected, note: "plain text" });
      assert.deepInclude(change?.after, { ...expected, note: "green badge" });
      assert.deepStrictEqual(mostlyDifferent, []);

      const runs = yield* watchRuns;
      yield* runs.generate(service, reference);
      const rerun = yield* runs.settled(service, reference);
      assert.strictEqual(rerun.guide?.headSha, repositories.headSha);
      assert.deepStrictEqual(rerun.visualCheck, visualCheck);
    }),
  );

  it.effect("marks an inserted row in a page that got longer", () =>
    Effect.gen(function* () {
      const { picture, save } = yield* visualCheckHarness;
      const footer = { x: 0, y: 580, width: 1000, height: 20 };
      const longer = PNG.sync.read(pictureOf(640, { ...footer, y: 620 }));
      longer.data.fill(100, 300 * 1000 * 4, 340 * 1000 * 4);
      const { visualCheck } = yield* save([
        {
          ...visualChange,
          before: { note: "no row", path: yield* picture("short.png", pictureOf(600, footer)) },
          after: { note: "a new row", path: yield* picture("long.png", PNG.sync.write(longer)) },
        },
      ]);
      const [change] = visualCheck?.changes ?? [];
      assert.deepInclude(change?.before, { box: null });
      assert.deepInclude(change?.after, { box: { x: 0, y: 94, width: 1000, height: 52 } });
    }),
  );

  it.effect("keeps terminal output as text and marks the changed lines", () =>
    Effect.gen(function* () {
      const { save } = yield* visualCheckHarness;
      const { visualCheck } = yield* save([
        {
          ...visualChange,
          before: { note: "no total", text: "NAME\nada\nlin\n" },
          after: { note: "a total", text: "NAME\nada\nlin\n\u001b[1mTOTAL 2\u001b[0m\n" },
        },
      ]);
      assert.deepStrictEqual(visualCheck?.changes[0]?.after, {
        _tag: "Text",
        note: "a total",
        lines: ["NAME", "ada", "lin", "TOTAL 2"],
        changedFrom: 3,
        changedTo: 4,
      });
    }),
  );

  it.effect("tells open pages about new pictures", () =>
    Effect.gen(function* () {
      const { pullRequests, save } = yield* visualCheckHarness;
      yield* pullRequests.invalidate({}, { notifyReaders: true });
      yield* save([
        {
          ...visualChange,
          before: { note: "no total", text: "ada" },
          after: { note: "a total", text: "ada\nTOTAL 1" },
        },
      ]);
      const latest = yield* Stream.runHead(pullRequests.subscribeRefreshEvents);
      assert.strictEqual(Option.getOrThrow(latest).scope?.reference?.number, reference.number);
    }),
  );

  it.effect("refuses pictures that prove nothing and keeps the last good set", () =>
    Effect.gen(function* () {
      const { fileSystem, repositories, service, picture, save } = yield* visualCheckHarness;
      const before = { note: "old", path: yield* picture("before.png", pictureOf(400)) };
      const badge = { x: 100, y: 100, width: 50, height: 20 };
      const after = { note: "new", path: yield* picture("after.png", pictureOf(400, badge)) };
      const good = yield* save([{ ...visualChange, before, after }]);
      const elsewhere = { x: 500, y: 300, width: 50, height: 50 };
      const text = yield* picture(
        "notes.png",
        new TextEncoder().encode("not a picture at all, sorry"),
      );
      const interlaced = pictureOf(400);
      interlaced[28] = 1;
      const progressive = { note: "x", path: yield* picture("interlaced.png", interlaced) };
      const refusals = yield* Effect.forEach(
        [
          save([{ ...visualChange, before, after: progressive }]),
          save([{ ...visualChange, before, after: before }]),
          save([
            {
              ...visualChange,
              before: { ...before, box: elsewhere },
              after: { ...after, box: elsewhere },
            },
          ]),
          save([{ ...visualChange, before, after: { note: "text", text: "text" } }]),
          save([{ ...visualChange, before: null, after: null }]),
          save([{ ...visualChange, before, after: { note: "broken", path: text } }]),
          save([{ ...visualChange, before, after }], repositories.workspace),
        ],
        (attempt) => attempt.pipe(Effect.flip, Effect.map(String)),
      );
      const several = yield* save([
        { ...visualChange, title: "First", before, after: before },
        { ...visualChange, title: "Second", before, after },
        { ...visualChange, title: "Third", before: null, after: null },
      ]).pipe(Effect.flip, Effect.map(String));
      assert.match(several, /"First".*look the same[^]*"Third".*before, after or both/u);
      assert.notInclude(several, "Second");
      for (const [index, words] of [
        "interlaced",
        "look the same",
        "mark parts that look the same",
        "each with text",
        "before, after or both",
        "not a PNG",
        "outside this thread's folder",
      ].entries()) {
        assert.include(refusals[index], words);
      }
      assert.deepStrictEqual((yield* service.get(reference)).visualCheck, good.visualCheck);
      assert.isTrue(yield* fileSystem.exists(before.path));
    }),
  );

  it.effect("writes a guide for a pull request on a fork whose canonical key is its upstream", () =>
    Effect.gen(function* () {
      const repositories = yield* makeRepositories;
      const parent = `${repositories.root}/parent`;
      yield* git(repositories.root, ["clone", "--quiet", "--bare", repositories.remote, parent]);
      yield* git(repositories.workspace, ["remote", "add", "upstream", parent]);
      const stored = yield* Deferred.make<void>();
      const service = yield* makeService({
        ...repositories,
        stored,
        identity: {
          ...ACME_APP,
          canonicalKey: "github.com/parent/app",
          displayName: "parent/app",
          owner: "parent",
          origin: { canonicalKey: "github.com/acme/app", remoteUrl: repositories.remote },
        },
        locator: { source: "git-remote", remoteName: "upstream", remoteUrl: parent },
        generate: () => Effect.succeed({ stops: [] }),
      });
      const runs = yield* watchRuns;
      yield* runs.generate(service, reference);
      const result = yield* runs.settled(service, reference);
      assert.notStrictEqual(result.run?._tag, "Failed", JSON.stringify(result.run));
      assert.strictEqual(result.guide?.headSha, repositories.headSha);
    }),
  );

  it.effect("includes settled overview threads after inline threads in settled review", () =>
    Effect.gen(function* () {
      const repositories = yield* makeRepositories;
      const settledReview = yield* Deferred.make<string>();
      const stored = yield* Deferred.make<void>();
      const makeComment = (id: string, login: string | null, body: string) => ({
        id,
        author: login === null ? null : { login, name: null, avatarUrl: null },
        body,
        createdAt: "2026-07-01T00:00:00Z",
        url: null,
      });
      const service = yield* makeService({
        ...repositories,
        stored,
        activity: {
          ...activity,
          reviewThreads: [
            {
              id: "inline-resolved",
              path: "src/a.ts",
              line: 3,
              side: "right",
              isResolved: true,
              isOutdated: false,
              comments: [makeComment("c1", "alice", "Keep inline check.")],
            },
          ],
          overviewThreads: [
            {
              id: "overview-resolved",
              path: null,
              line: null,
              side: "right",
              isResolved: true,
              isOutdated: false,
              comments: [makeComment("c2", "bob", "Drop the legacy fallback.")],
            },
            {
              id: "overview-unresolved",
              path: null,
              line: null,
              side: "right",
              isResolved: false,
              isOutdated: false,
              comments: [makeComment("c3", "carol", "Still open.")],
            },
            {
              id: "overview-outdated",
              path: null,
              line: null,
              side: "right",
              isResolved: false,
              isOutdated: true,
              comments: [makeComment("c4", "dave", "Old approach replaced.")],
            },
          ],
        },
        generate: (input) =>
          Deferred.succeed(settledReview, input.settledReview).pipe(Effect.as({ stops: [] })),
      });
      yield* service.generate(reference);
      assert.strictEqual(
        yield* Deferred.await(settledReview),
        [
          "- src/a.ts (resolved, alice): Keep inline check.",
          "- overview (resolved, bob): Drop the legacy fallback.",
          "- overview (outdated, dave): Old approach replaced.",
        ].join("\n"),
      );
      yield* Deferred.await(stored);
    }),
  );

  it.effect.each(["feature", "upper"] as const)(
    "measures a pull request landed by merging %s from before the merge",
    (branch) =>
      Effect.gen(function* () {
        const repositories = yield* makeRepositories;
        const { remote } = repositories;
        yield* git(remote, ["checkout", "--quiet", "stack-base"]);
        yield* git(remote, ["merge", "--quiet", "--no-ff", "-m", "Land it", branch]);
        const stored = yield* Deferred.make<void>();
        const service = yield* makeService({
          ...repositories,
          stored,
          detail: { state: "merged", mergedAt: "2026-07-03T00:00:00Z" },
          generate: () => Effect.succeed({ stops: [] }),
        });
        const runs = yield* watchRuns;
        yield* runs.generate(service, reference);
        const result = yield* runs.settled(service, reference);
        assert.notStrictEqual(result.run?._tag, "Failed", JSON.stringify(result.run));
        assert.deepStrictEqual(result.guide?.stops[0]?.files, [{ path: "feature.txt" }]);
      }),
  );
});
