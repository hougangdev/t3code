import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as Semaphore from "effect/Semaphore";
import * as SecureRandom from "effect/crypto/SecureRandom";

import type { RepositoryIdentity } from "@t3tools/contracts/environment";
import type { TextGenerationError } from "@t3tools/contracts/git";
import {
  PullRequestOperationError,
  type PullRequestDetail,
  type PullRequestRef,
  type PullRequestStack,
} from "@t3tools/contracts/pullRequest";
import {
  type PullRequestReviewGuide,
  PullRequestReviewGuidePart,
  type PullRequestReviewGuideResult,
  type PullRequestReviewGuideRun,
} from "@t3tools/contracts/pullRequestReviewGuide";
import type { ThreadPullRequestKey } from "@t3tools/contracts/threadPullRequest";
import type {
  ReviewGuideGenerationResult,
  ReviewGuideStackLayer,
} from "@t3tools/provider-core/server/textGeneration";
import { withoutRemoteUrlCredentials } from "@t3tools/shared/cloneUrl";
import { withLowEffort } from "@t3tools/shared/model";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { sourceControlDefinitions } from "../sourceControl/sourceControlDefinitions.ts";

import * as ServerConfig from "../config.ts";
import * as PullRequestReviewGuides from "../persistence/PullRequestReviewGuides.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as TextGeneration from "../textGeneration/TextGeneration.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import { resolveWorktreesDirectory } from "../worktreesDirectory.ts";
import { PATCH_RENDER_PREFIX_ARGS } from "../vcs/GitVcsDriverCore.ts";
import * as PullRequestService from "./PullRequestService.ts";
import { ownPullRequestRepositories, pullRequestSyncKey } from "./pullRequestSyncKey.ts";
import { reviewGuideInputFromPullRequest } from "./pullRequestReviewGuideInput.ts";
import { claimsIn, splitClaims, withoutWrongClaims } from "./pullRequestReviewGuideClaims.ts";
import { makeVisualCheckFiles, type VisualCheckSubmission } from "./pullRequestVisualCheckFiles.ts";
import {
  citedPaths,
  incompleteIn,
  moreCompleteAnswer,
  normalizeReviewGuide,
  parseReviewGuideChange,
  repositoryPathCheck,
  unfinishedIn,
} from "./pullRequestReviewGuideNormalize.ts";

const COMMIT_HASH_PATTERN = /^[0-9a-f]{7,64}$/;
const MAX_CITED_FILE_BYTES = 2 * 1024 * 1024;
const CONCURRENT_WRITING_AGENTS = 8;
const CONCURRENT_CHECKING_AGENTS = 4;

interface OwnedRun {
  readonly isOwned: Effect.Effect<boolean>;
  readonly startedAt: string;
  readonly showsDrafts: boolean;
  readonly showProgress: (
    finishedParts: ReadonlyArray<PullRequestReviewGuidePart>,
    draft: PullRequestReviewGuide | null,
  ) => Effect.Effect<void>;
}

/** Follows first parents from `baseTip` past every commit in `revList`, the ones containing the head. */
const commitBeforeLanding = (revList: string, baseTip: string) => {
  const firstParents = new Map<string, string | undefined>();
  for (const line of revList.split("\n")) {
    const [commit, firstParent] = line.split(" ");
    if (commit) firstParents.set(commit, firstParent);
  }
  let commit = baseTip;
  for (let parent = firstParents.get(commit); parent; parent = firstParents.get(commit)) {
    commit = parent;
  }
  return commit;
};

export class PullRequestReviewGuideService extends Context.Service<
  PullRequestReviewGuideService,
  {
    readonly get: (
      input: PullRequestRef,
    ) => Effect.Effect<PullRequestReviewGuideResult, PullRequestService.PullRequestError>;
    readonly generate: (
      input: PullRequestRef,
    ) => Effect.Effect<
      PullRequestReviewGuideResult & { readonly started: boolean },
      PullRequestService.PullRequestError
    >;
    readonly saveVisualCheck: (
      input: PullRequestRef,
      submission: VisualCheckSubmission,
      readableFolder: string | null,
    ) => Effect.Effect<
      PullRequestReviewGuideResult & { readonly mostlyDifferent: ReadonlyArray<string> },
      PullRequestService.PullRequestError
    >;
  }
>()("t3/pullRequest/PullRequestReviewGuideService") {}

const keyString = (key: ThreadPullRequestKey) => `${key.host}/${key.repository}#${key.number}`;

const nowIso = Clock.currentTimeMillis.pipe(
  Effect.map((millis) => DateTime.formatIso(DateTime.makeUnsafe(millis))),
);

const make = Effect.gen(function* () {
  const pullRequests = yield* PullRequestService.PullRequestService;
  const guides = yield* PullRequestReviewGuides.PullRequestReviewGuideRepository;
  const projects = yield* ProjectService.ProjectService;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const providerRegistry = yield* ProviderRegistry.ProviderRegistry;
  const textGeneration = yield* TextGeneration.TextGeneration;
  const git = yield* GitVcsDriver.GitVcsDriver;
  const fileSystem = yield* FileSystem.FileSystem;
  const paths = yield* Path.Path;
  const config = yield* ServerConfig.ServerConfig;
  const serviceScope = yield* Effect.scope;
  const random = yield* SecureRandom.SecureRandom;
  const visualChecks = yield* makeVisualCheckFiles;
  const runs = yield* Ref.make<ReadonlyMap<string, PullRequestReviewGuideRun>>(new Map());
  const writingAgentSlots = yield* Semaphore.make(CONCURRENT_WRITING_AGENTS);
  const checkingAgentSlots = yield* Semaphore.make(CONCURRENT_CHECKING_AGENTS);
  // Serialize claims and guide writes so a newer claim cannot steal ownership between checking and storing.
  const ownership = yield* Semaphore.make(1);

  const keyFor = Effect.fn("PullRequestReviewGuideService.keyFor")(function* (
    input: PullRequestRef,
  ) {
    const project = Option.getOrUndefined(
      yield* projects.getShell(input.projectId).pipe(Effect.orElseSucceed(() => Option.none())),
    );
    const key = pullRequestSyncKey(input, project?.repositoryIdentity ?? undefined);
    if (key === null || project === undefined) {
      return yield* new PullRequestOperationError({
        operation: "reviewGuide",
        detail: "Could not identify this pull request's host.",
      });
    }
    return { key, workspaceRoot: project.workspaceRoot, identity: project.repositoryIdentity };
  });

  const requireOwnRepository = Effect.fn("PullRequestReviewGuideService.requireOwnRepository")(
    function* (key: ThreadPullRequestKey, identity: RepositoryIdentity | null | undefined) {
      const own = ownPullRequestRepositories(identity).find(
        (candidate) =>
          candidate.key.host === key.host && candidate.key.repository === key.repository,
      );
      if (own === undefined) {
        return yield* new PullRequestOperationError({
          operation: "generateReviewGuide",
          detail:
            "Guides are written from this project's checkout, and this pull request is in another repository. Write it from a project that is a checkout of that repository.",
        });
      }
      return own.locator;
    },
  );

  const readStored = (key: ThreadPullRequestKey) =>
    guides.get(key).pipe(
      Effect.mapError(
        (cause) =>
          new PullRequestOperationError({
            operation: "reviewGuide",
            detail: "Could not read the stored review guide.",
            cause,
          }),
      ),
      Effect.map(Option.getOrNull),
    );

  const get: PullRequestReviewGuideService["Service"]["get"] = Effect.fn(
    "PullRequestReviewGuideService.get",
  )(function* (input) {
    const { key } = yield* keyFor(input);
    const [guide, visualCheck, detail, current] = yield* Effect.all(
      [readStored(key), visualChecks.get(key), pullRequests.detail(input), Ref.get(runs)],
      { concurrency: "unbounded" },
    );
    return {
      guide,
      visualCheck,
      run: current.get(keyString(key)) ?? null,
      currentHeadSha: detail.headSha ?? null,
    };
  });

  const checkoutHead = Effect.fn("PullRequestReviewGuideService.checkoutHead")(function* (
    workspaceRoot: string,
    locator: RepositoryIdentity["locator"],
    detail: PullRequestDetail,
    headSha: string,
    stack: PullRequestStack | null,
    runId: string,
    worktreesDirectory: string,
  ) {
    const checkoutParent = resolveWorktreesDirectory(
      worktreesDirectory,
      config.worktreesDir,
      paths,
      yield* HostProcess.HomeDirectory,
    );
    if (checkoutParent === null) {
      return yield* new PullRequestOperationError({
        operation: "generateReviewGuide",
        detail:
          "The worktree location must be an absolute folder on this machine, not a drive root. Change it in Settings → Worktrees.",
      });
    }
    // Identity names can be stale; the identity keeps a remote's URL before or after insteadOf.
    const names = yield* git
      .execute({
        operation: "PullRequestReviewGuideService.listRemotes",
        cwd: workspaceRoot,
        args: ["remote"],
      })
      .pipe(Effect.map((result) => result.stdout.split("\n").filter((name) => name.length > 0)));
    const remote = yield* Effect.findFirst(
      [locator.remoteName, ...names.filter((name) => name !== locator.remoteName)],
      (name) =>
        Effect.forEach(
          [
            ["remote", "get-url", "--", name],
            ["config", "--get-all", `remote.${name}.url`],
          ],
          (args) =>
            git
              .execute({
                operation: "PullRequestReviewGuideService.remoteUrl",
                cwd: workspaceRoot,
                args,
              })
              .pipe(
                Effect.map(
                  (result) =>
                    withoutRemoteUrlCredentials(result.stdout.split("\n")[0]?.trim() ?? "") ===
                    locator.remoteUrl,
                ),
                Effect.orElseSucceed(() => false),
              ),
          { concurrency: "unbounded" },
        ).pipe(Effect.map((matches) => matches.includes(true))),
    ).pipe(Effect.map(Option.getOrUndefined));
    if (remote === undefined) {
      return yield* new PullRequestOperationError({
        operation: "generateReviewGuide",
        detail: "This project's checkout no longer has a remote for the pull request's repository.",
      });
    }
    const fetch = (args: ReadonlyArray<string>) =>
      git.execute({
        operation: "PullRequestReviewGuideService.fetch",
        cwd: workspaceRoot,
        args: ["fetch", "--quiet", "--no-tags", "--", remote, ...args],
        timeoutMs: 5 * 60_000,
      });
    // Reject invalid branch names and refspec operators before fetching host-provided names.
    yield* git
      .execute({
        operation: "PullRequestReviewGuideService.checkBaseBranch",
        cwd: workspaceRoot,
        args: ["check-ref-format", "--branch", detail.baseBranch],
      })
      .pipe(
        Effect.filterOrFail(
          () => !detail.baseBranch.startsWith("+") && !detail.baseBranch.includes(":"),
          () =>
            new PullRequestOperationError({
              operation: "generateReviewGuide",
              detail: "The pull request's base branch name is not one git can fetch.",
            }),
        ),
      );
    // FETCH_HEAD is workspace-global; isolate this run's base from concurrent fetches.
    const baseRef = `refs/t3/review-guide/${runId}/base`;
    // Registered before the fetch: git can write the ref before an interrupt reaches the fetch.
    yield* Effect.addFinalizer(() =>
      git
        .execute({
          operation: "PullRequestReviewGuideService.dropBaseRef",
          cwd: workspaceRoot,
          args: ["update-ref", "-d", baseRef],
        })
        .pipe(Effect.ignore({ log: true })),
    );
    yield* fetch([`+refs/heads/${detail.baseBranch}:${baseRef}`]);
    const baseTip = yield* git.resolveCommit({ cwd: workspaceRoot, revision: baseRef });
    const fetchHead = Effect.fn("PullRequestReviewGuideService.fetchHead")(function* (
      number: number,
      reportedSha: string,
      branch: string,
    ) {
      const sha = reportedSha.toLowerCase();
      if (!COMMIT_HASH_PATTERN.test(sha)) {
        return yield* new PullRequestOperationError({
          operation: "generateReviewGuide",
          detail: `The host reported a head for #${number} that is not a commit hash.`,
        });
      }
      // rev-parse prefers same-named branches/tags over short hashes.
      const resolveHead = git.resolveCommit({ cwd: workspaceRoot, revision: sha }).pipe(
        Effect.filterOrFail(
          ({ commitSha }) => commitSha.startsWith(sha),
          ({ commitSha }) =>
            new PullRequestOperationError({
              operation: "generateReviewGuide",
              detail: `${sha} names ${commitSha} here, a branch or tag rather than the commit.`,
            }),
        ),
      );
      const fetchAndResolve = (ref: string) => fetch([ref]).pipe(Effect.andThen(resolveHead));
      const headRef = sourceControlDefinitions.get(detail.provider).changeRequestHeadRef?.(number);
      const branchRef = `refs/heads/${branch}`;
      const checkBranch = git.execute({
        operation: "PullRequestReviewGuideService.checkHeadBranch",
        cwd: workspaceRoot,
        args: ["check-ref-format", branchRef],
      });
      const sources = [
        { source: "local objects", head: resolveHead },
        ...(sha.length === 40 || sha.length === 64
          ? [{ source: "the commit", head: fetchAndResolve(sha) }]
          : []),
        {
          source: `branch ${branch}`,
          head: checkBranch.pipe(Effect.andThen(fetchAndResolve(branchRef))),
        },
        ...(headRef === undefined ? [] : [{ source: headRef, head: fetchAndResolve(headRef) }]),
      ];
      const failures: Array<string> = [];
      for (const { source, head } of sources) {
        const result = yield* Effect.result(head);
        if (Result.isSuccess(result)) return result.success;
        failures.push(`${source}: ${result.failure.detail}`);
      }
      return yield* new PullRequestOperationError({
        operation: "generateReviewGuide",
        detail: `Could not find head ${sha} of #${number}. ${failures.join(" ")}`,
      });
    });
    const resolvedHead = yield* fetchHead(detail.number, headSha, detail.headBranch);
    const layers: ReadonlyArray<ReviewGuideStackLayer> = yield* Effect.forEach(
      stack?.layers ?? [],
      (layer) => {
        const described = { number: layer.number, title: layer.title ?? null, state: layer.state };
        if (layer.number === detail.number) return Effect.succeed({ ...described, headSha });
        const sha = layer.headSha;
        if (sha === undefined) return Effect.succeed({ ...described, headSha: null });
        return fetchHead(layer.number, sha, layer.headBranch).pipe(
          Effect.map(({ commitSha }) => ({ ...described, headSha: commitSha })),
          Effect.catch((error) =>
            Effect.logInfo("Review guide could not read a stack layer's head", {
              layer: layer.number,
              detail: error.detail,
            }).pipe(Effect.as({ ...described, headSha: null })),
          ),
        );
      },
      { concurrency: 4 },
    );
    const directory = yield* fileSystem.makeDirectory(checkoutParent, { recursive: true }).pipe(
      Effect.andThen(
        fileSystem.makeTempDirectoryScoped({
          directory: checkoutParent,
          prefix: "review-guide-",
        }),
      ),
      Effect.mapError(
        (cause) =>
          new PullRequestOperationError({
            operation: "generateReviewGuide",
            detail: `Could not use the worktree location ${checkoutParent}. Check that its drive is available and writable, or change it in Settings → Worktrees.`,
            cause,
          }),
      ),
    );
    const path = `${directory}/checkout`;
    yield* git.execute({
      operation: "PullRequestReviewGuideService.addWorktree",
      cwd: workspaceRoot,
      // Scratch checkout for reading the change: repository hooks (installs, LFS) only slow or fail it.
      args: [
        "-c",
        "core.hooksPath=/dev/null",
        "worktree",
        "add",
        "--detach",
        "--quiet",
        path,
        resolvedHead.commitSha,
      ],
      timeoutMs: 5 * 60_000,
    });
    yield* Effect.addFinalizer(() =>
      git
        .removeWorktree({ cwd: workspaceRoot, path, force: true })
        .pipe(Effect.ignore({ log: true })),
    );
    const mergeBaseWith = (revision: string) =>
      git
        .execute({
          operation: "PullRequestReviewGuideService.mergeBase",
          cwd: path,
          args: ["merge-base", revision, "HEAD"],
        })
        .pipe(Effect.map((result) => result.stdout.trim()));
    const mergeBase = yield* mergeBaseWith(baseTip.commitSha);
    // A head landed by a merge commit is in the base branch, so its merge base is itself. Measure
    // from the base branch's last commit without it; a shallow clone may not have that history.
    const baseCommit =
      detail.state === "merged" && mergeBase === resolvedHead.commitSha
        ? yield* git
            .execute({
              operation: "PullRequestReviewGuideService.isShallowRepository",
              cwd: path,
              args: ["rev-parse", "--is-shallow-repository"],
            })
            .pipe(
              Effect.filterOrFail((result) => result.stdout.trim() === "false"),
              Effect.andThen(
                git.execute({
                  operation: "PullRequestReviewGuideService.commitsSinceHead",
                  cwd: path,
                  args: ["rev-list", "--parents", "--ancestry-path", `HEAD..${baseTip.commitSha}`],
                  maxOutputBytes: 64 * 1024 * 1024,
                }),
              ),
              Effect.flatMap(({ stdout }) =>
                mergeBaseWith(commitBeforeLanding(stdout, baseTip.commitSha)),
              ),
              Effect.orElseSucceed(() => mergeBase),
            )
        : mergeBase;
    return { path, baseCommit, stack: layers };
  });

  const readChange = Effect.fn("PullRequestReviewGuideService.readChange")(function* (
    cwd: string,
    baseCommit: string,
  ) {
    const diff = (args: ReadonlyArray<string>) =>
      git
        .execute({
          operation: "PullRequestReviewGuideService.readChange",
          cwd,
          // Override user diff settings that hide submodule updates or change the headers the parser reads.
          args: [
            "-c",
            "core.quotePath=false",
            "diff",
            "--ignore-submodules=none",
            "--submodule=short",
            ...PATCH_RENDER_PREFIX_ARGS,
            ...args,
            `${baseCommit}...HEAD`,
          ],
          timeoutMs: 60_000,
          maxOutputBytes: 64 * 1024 * 1024,
        })
        .pipe(Effect.map((result) => result.stdout));
    const [nameOnly, patch] = yield* Effect.all(
      [
        diff(["--name-only", "-z"]),
        diff([
          "--unified=0",
          "--inter-hunk-context=0",
          "--no-color",
          "--no-ext-diff",
          "--no-textconv",
        ]),
      ],
      { concurrency: "unbounded" },
    );
    return parseReviewGuideChange(nameOnly, patch);
  });

  const listHeadFiles = (cwd: string) =>
    git
      .execute({
        operation: "PullRequestReviewGuideService.listHeadFiles",
        cwd,
        args: ["ls-tree", "-r", "-z", "--name-only", "HEAD"],
        timeoutMs: 60_000,
        maxOutputBytes: 64 * 1024 * 1024,
      })
      .pipe(Effect.map(({ stdout }) => stdout.split("\0").filter((path) => path !== "")));

  const readCitedFiles = Effect.fn("PullRequestReviewGuideService.readCitedFiles")(function* (
    cwd: string,
    paths: ReadonlyArray<string>,
  ) {
    const files = yield* Effect.forEach(
      paths,
      (path) =>
        git
          .execute({
            operation: "PullRequestReviewGuideService.readCitedFile",
            cwd,
            args: ["show", "--no-textconv", `HEAD:${path}`],
            timeoutMs: 30_000,
            maxOutputBytes: MAX_CITED_FILE_BYTES,
          })
          .pipe(
            Effect.map(({ stdout }) => [[path, stdout.split(/\r?\n/)] as const]),
            Effect.orElseSucceed(() => []),
          ),
      { concurrency: 4 },
    );
    return new Map(files.flat());
  });

  const write = Effect.fn("PullRequestReviewGuideService.write")(function* (
    input: PullRequestRef,
    key: ThreadPullRequestKey,
    workspaceRoot: string,
    locator: RepositoryIdentity["locator"],
    detail: PullRequestDetail,
    headSha: string,
    runId: string,
    run: OwnedRun,
  ) {
    const [activity, settings, providers, stack] = yield* Effect.all(
      [
        pullRequests.activity(input),
        serverSettings.getSettings,
        providerRegistry.getProviders,
        pullRequests.stack(input).pipe(Effect.orElseSucceed(() => null)),
      ],
      { concurrency: "unbounded" },
    );
    const projectSettings = resolveProjectSettings(settings, input.projectId).settings;
    const modelSelection = ServerSettings.resolveReviewGuideModelSelection(
      projectSettings,
      providers,
      input.projectId,
    );
    const guide = yield* checkoutHead(
      workspaceRoot,
      locator,
      detail,
      headSha,
      stack,
      runId,
      settings.worktreesDirectory,
    ).pipe(
      Effect.flatMap((checkout) =>
        Effect.gen(function* () {
          const [change, headFiles] = yield* Effect.all(
            [readChange(checkout.path, checkout.baseCommit), listHeadFiles(checkout.path)],
            { concurrency: "unbounded" },
          );
          const agentInput = {
            ...reviewGuideInputFromPullRequest(detail, activity, checkout.baseCommit),
            cwd: checkout.path,
            projectCwd: workspaceRoot,
            modelSelection,
            projectId: input.projectId,
            instructions: projectSettings.reviewGuideInstructions,
            stack: checkout.stack,
          };
          const generatePart = (part: PullRequestReviewGuidePart) =>
            writingAgentSlots.withPermits(1)(
              textGeneration.generateReviewGuide({ ...agentInput, part }),
            );
          const orKeep = (
            part: PullRequestReviewGuidePart,
            kept: Partial<ReviewGuideGenerationResult>,
          ) =>
            Effect.catch((error: TextGenerationError) =>
              Effect.logWarning("Part of a review guide failed", {
                key: keyString(key),
                part,
                detail: error.detail,
              }).pipe(Effect.as(kept)),
            );
          const writePart = Effect.fnUntraced(function* (part: PullRequestReviewGuidePart) {
            const first = yield* part === "layers"
              ? generatePart(part)
              : generatePart(part).pipe(orKeep(part, {}));
            const unfinished = unfinishedIn(part, first, change);
            if (unfinished === null || !(yield* run.isOwned)) return first;
            yield* Effect.logWarning("Part of a review guide is unfinished, generating it again", {
              key: keyString(key),
              part,
              ...unfinished,
            });
            const second = yield* generatePart(part).pipe(orKeep(part, first));
            return moreCompleteAnswer(part, first, second, change);
          });
          const checkClaims = Effect.fnUntraced(function* (
            part: PullRequestReviewGuidePart,
            answer: Partial<ReviewGuideGenerationResult>,
            claims: ReturnType<typeof splitClaims>,
          ) {
            const verdicts = yield* Effect.forEach(
              claims,
              (claimsToCheck) =>
                checkingAgentSlots
                  .withPermits(1)(
                    textGeneration.generateReviewGuide({
                      ...agentInput,
                      part,
                      claimsToCheck,
                      modelSelection: withLowEffort(modelSelection),
                    }),
                  )
                  .pipe(orKeep(part, {})),
              { concurrency: "unbounded" },
            );
            return withoutWrongClaims(
              answer,
              verdicts.flatMap(({ checkedClaims }) => checkedClaims ?? []),
            );
          });
          const isInRepository = repositoryPathCheck(headFiles, change);
          const citedFiles = new Map<string, ReadonlyArray<string>>();
          const guideFrom = Effect.fnUntraced(function* (
            generated: Partial<ReviewGuideGenerationResult>,
          ) {
            const unread = citedPaths(generated).filter((path) => !citedFiles.has(path));
            for (const [path, lines] of yield* readCitedFiles(checkout.path, unread)) {
              citedFiles.set(path, lines);
            }
            return {
              headSha,
              generatedAt: run.startedAt,
              modelSelection,
              ...normalizeReviewGuide(generated, change, citedFiles, isInRepository),
            } satisfies PullRequestReviewGuide;
          });
          const oneAtATime = yield* Semaphore.make(1);
          let generated: Partial<ReviewGuideGenerationResult> = {};
          let finishedParts: ReadonlyArray<PullRequestReviewGuidePart> = [];
          const draftGuide = Effect.gen(function* () {
            const { incomplete, ...draft } = yield* guideFrom(generated);
            const unfinished = incompleteIn(finishedParts, incomplete);
            return unfinished === null ? draft : { ...draft, incomplete: unfinished };
          });
          const showAnswer = Effect.fn("PullRequestReviewGuideService.showAnswer")(function* (
            part: PullRequestReviewGuidePart,
            answer: Partial<ReviewGuideGenerationResult>,
          ) {
            generated = { ...generated, ...answer };
            finishedParts = [...new Set([...finishedParts, part])];
            yield* run.showProgress(finishedParts, run.showsDrafts ? yield* draftGuide : null);
          }, oneAtATime.withPermits(1));
          yield* Effect.forEach(
            PullRequestReviewGuidePart.literals,
            Effect.fnUntraced(function* (part) {
              const answer = yield* writePart(part);
              yield* showAnswer(part, answer);
              if (!settings.reviewGuideClaimChecksEnabled) return;
              const claims = splitClaims(claimsIn(answer));
              if (claims.length === 0 || !(yield* run.isOwned)) return;
              yield* showAnswer(part, yield* checkClaims(part, answer, claims));
            }),
            { concurrency: "unbounded" },
          );
          return yield* guideFrom(generated);
        }),
      ),
      Effect.scoped,
    );
    yield* ownership.withPermits(1)(
      Effect.gen(function* () {
        if (yield* run.isOwned) yield* guides.put(key, guide);
      }),
    );
  });

  const failureDetail = (cause: Cause.Cause<unknown>): string => {
    const error = Cause.squash(cause);
    if (error instanceof Error && "detail" in error && typeof error.detail === "string") {
      return error.detail;
    }
    return "The review guide could not be written.";
  };

  const generate: PullRequestReviewGuideService["Service"]["generate"] = Effect.fn(
    "PullRequestReviewGuideService.generate",
  )(function* (input) {
    const settings = yield* serverSettings.getSettings.pipe(
      Effect.mapError(
        (cause) =>
          new PullRequestOperationError({
            operation: "generateReviewGuide",
            detail: "Could not read the server settings.",
            cause,
          }),
      ),
    );
    if (!settings.reviewGuidesEnabled) {
      return yield* new PullRequestOperationError({
        operation: "generateReviewGuide",
        detail: "Lighthouse is off. Turn it on in Settings → Source control & issues.",
      });
    }
    const { key, workspaceRoot, identity } = yield* keyFor(input);
    const locator = yield* requireOwnRepository(key, identity);
    const runKey = keyString(key);
    yield* pullRequests.invalidate({ reference: input });
    const [detail, stored, visualCheck] = yield* Effect.all(
      [pullRequests.detail(input), readStored(key), visualChecks.get(key)],
      { concurrency: "unbounded" },
    );
    const currentHeadSha = detail.headSha ?? null;
    if (currentHeadSha === null) {
      return yield* new PullRequestOperationError({
        operation: "generateReviewGuide",
        detail: "This host did not report the pull request's head commit.",
      });
    }
    const running: PullRequestReviewGuideRun = {
      _tag: "Running",
      headSha: currentHeadSha,
      startedAt: yield* nowIso,
    };
    // Claim atomically and re-read the head so stale clicks cannot replace a newer head's run.
    const claimed = yield* ownership.withPermits(1)(
      pullRequests.detail(input).pipe(
        Effect.flatMap((latest) =>
          (latest.headSha ?? null) !== currentHeadSha
            ? Effect.fail(
                new PullRequestOperationError({
                  operation: "generateReviewGuide",
                  detail: "The pull request changed while the guide was starting. Try again.",
                }),
              )
            : Ref.modify(runs, (current) => {
                const existing = current.get(runKey);
                if (existing?._tag === "Running" && existing.headSha === currentHeadSha) {
                  return [existing, current] as const;
                }
                return [running, new Map(current).set(runKey, running)] as const;
              }),
        ),
      ),
    );
    if (claimed !== running) {
      return { guide: stored, visualCheck, run: claimed, currentHeadSha, started: false };
    }

    const isOwned = (
      run: PullRequestReviewGuideRun | undefined,
    ): run is Extract<PullRequestReviewGuideRun, { _tag: "Running" }> =>
      run?._tag === "Running" &&
      run.headSha === running.headSha &&
      run.startedAt === running.startedAt;
    const finish = (failed: Extract<PullRequestReviewGuideRun, { _tag: "Failed" }> | null) =>
      Ref.update(runs, (current) => {
        const run = current.get(runKey);
        if (!isOwned(run)) return current;
        const updated = new Map(current);
        if (failed === null) updated.delete(runKey);
        else {
          updated.set(runKey, {
            ...failed,
            ...(run.draft === undefined ? {} : { draft: run.draft }),
          });
        }
        return updated;
      });
    const showProgress: OwnedRun["showProgress"] = (finishedParts, draft) =>
      Ref.update(runs, (current) => {
        const run = current.get(runKey);
        return isOwned(run)
          ? new Map(current).set(runKey, {
              ...run,
              finishedParts,
              ...(draft === null ? {} : { draft }),
            })
          : current;
      });
    // Servers sharing this repository's refs (linked worktrees) must not name the same base ref.
    const runId = yield* random.uuidV4();
    yield* write(input, key, workspaceRoot, locator, detail, currentHeadSha, runId, {
      isOwned: Ref.get(runs).pipe(Effect.map((current) => isOwned(current.get(runKey)))),
      startedAt: running.startedAt,
      showsDrafts: stored === null,
      showProgress,
    }).pipe(
      Effect.andThen(finish(null)),
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? finish(null)
          : Effect.logWarning("Review guide generation failed", {
              key: runKey,
              cause: Cause.pretty(cause),
            }).pipe(
              Effect.andThen(nowIso),
              Effect.flatMap((failedAt) =>
                finish({
                  _tag: "Failed",
                  headSha: currentHeadSha,
                  failedAt,
                  detail: failureDetail(cause),
                }),
              ),
            ),
      ),
      Effect.forkIn(serviceScope),
    );
    return { guide: stored, visualCheck, run: running, currentHeadSha, started: true };
  });

  const saveVisualCheck: PullRequestReviewGuideService["Service"]["saveVisualCheck"] = Effect.fn(
    "PullRequestReviewGuideService.saveVisualCheck",
  )(function* (input, submission, readableFolder) {
    const { key } = yield* keyFor(input);
    const { mostlyDifferent } = yield* visualChecks.save(key, submission, readableFolder);
    yield* pullRequests.invalidate({ reference: input }, { notifyReaders: true });
    return { ...(yield* get(input)), mostlyDifferent };
  });

  return PullRequestReviewGuideService.of({ get, generate, saveVisualCheck });
});

export const layer = Layer.effect(PullRequestReviewGuideService, make);
