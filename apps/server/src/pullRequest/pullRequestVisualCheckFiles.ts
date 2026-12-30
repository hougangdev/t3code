import * as NodeUtil from "node:util";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Digest from "effect/crypto/Digest";

import { PullRequestOperationError } from "@t3tools/contracts/pullRequest";
import {
  type PullRequestPictureBox,
  PullRequestVisualCheck,
  type PullRequestVisualCheckSide,
} from "@t3tools/contracts/pullRequestReviewGuide";
import type { ThreadPullRequestKey } from "@t3tools/contracts/threadPullRequest";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";

import {
  createAttachmentId,
  removeAttachmentFiles,
  resolveAttachmentPathById,
} from "../attachmentStore.ts";
import * as ServerConfig from "../config.ts";
import {
  comparePictures,
  compareText,
  cropAround,
  readPicture,
  showsSameThing,
} from "./visualCheckComparison.ts";

const ATTACHMENT_SEGMENT = "pull-request-visual-check";
const MAX_PICTURE_BYTES = 20 * 1024 * 1024;
const MAX_TEXT_LINES = 400;

interface SubmittedSide {
  readonly note: string;
  readonly path?: string | undefined;
  readonly text?: string | undefined;
  readonly box?: PullRequestPictureBox | undefined;
}

export interface VisualCheckSubmission extends Pick<
  PullRequestVisualCheck,
  "headSha" | "compared" | "notOpened"
> {
  readonly changes: ReadonlyArray<
    Pick<PullRequestVisualCheck["changes"][number], "title" | "placeIds" | "paths" | "alsoOn"> & {
      readonly before: SubmittedSide | null;
      readonly after: SubmittedSide | null;
    }
  >;
}

type PreparedSide =
  | Extract<PullRequestVisualCheckSide, { _tag: "Text" }>
  | (Omit<Extract<PullRequestVisualCheckSide, { _tag: "Picture" }>, "attachmentId"> & {
      readonly png: Uint8Array;
    });

const VisualCheckJson = Schema.fromJsonString(PullRequestVisualCheck);
const decodeVisualCheck = Schema.decodeEffect(VisualCheckJson);
const encodeVisualCheck = Schema.encodeEffect(VisualCheckJson);

const refuse = (detail: string, cause?: unknown) =>
  new PullRequestOperationError({ operation: "saveVisualCheck", detail, cause });

const linesOf = (text: string) =>
  NodeUtil.stripVTControlCharacters(text).replace(/\s+$/u, "").split(/\r?\n/u);

const attachmentIdsIn = (check: PullRequestVisualCheck | null) =>
  (check?.changes ?? []).flatMap(({ before, after }) =>
    [before, after].flatMap((side) => (side?._tag === "Picture" ? [side.attachmentId] : [])),
  );

export const makeVisualCheckFiles = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const paths = yield* Path.Path;
  const { attachmentsDir, stateDir } = yield* ServerConfig.ServerConfig;
  const services = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
  const digester = yield* Digest.Digest;
  const oneSaveAtATime = yield* Semaphore.make(1);

  const fileFor = ({ host, repository, number }: ThreadPullRequestKey) =>
    digester
      .digestHex(
        Digest.sha256,
        new TextEncoder().encode(JSON.stringify([host, repository, number])),
      )
      .pipe(
        Effect.map((name) => paths.join(stateDir, "pull-request-visual-checks", `${name}.json`)),
      );

  const get = Effect.fn("VisualCheckFiles.get")(function* (key: ThreadPullRequestKey) {
    return yield* Effect.gen(function* () {
      const file = yield* fileFor(key);
      if (!(yield* fileSystem.exists(file))) return null;
      return yield* fileSystem.readFileString(file).pipe(Effect.flatMap(decodeVisualCheck));
    }).pipe(
      Effect.catch((error) =>
        Effect.logWarning("Could not read the saved pictures of a pull request", {
          ...key,
          error,
        }).pipe(Effect.as(null)),
      ),
    );
  });

  const readSubmittedPicture = Effect.fn("VisualCheckFiles.readSubmittedPicture")(function* (
    title: string,
    path: string,
    readableFolder: string | null,
  ) {
    const unreadable = (cause: unknown) => refuse(`"${title}": could not read ${path}.`, cause);
    const file = yield* fileSystem.realPath(path).pipe(Effect.mapError(unreadable));
    if (readableFolder !== null) {
      const folder = yield* fileSystem.realPath(readableFolder).pipe(Effect.mapError(unreadable));
      if (!file.startsWith(folder + paths.sep)) {
        return yield* refuse(
          `"${title}": ${path} is outside this thread's folder ${folder}. Copy the picture into it; only full-access threads may pass other paths.`,
        );
      }
    }
    const { size, type } = yield* fileSystem.stat(file).pipe(Effect.mapError(unreadable));
    if (type !== "File" || Number(size) > MAX_PICTURE_BYTES) {
      return yield* refuse(`"${title}": ${path} must be a PNG file of at most 20 MB.`);
    }
    const bytes = yield* fileSystem.readFile(file).pipe(Effect.mapError(unreadable));
    return yield* Effect.try({
      try: () => readPicture(bytes),
      catch: (cause) =>
        refuse(
          `"${title}": could not use ${path}: ${cause instanceof Error ? cause.message : "it is damaged"}.`,
          cause,
        ),
    });
  });

  const prepareChange = Effect.fn("VisualCheckFiles.prepareChange")(function* (
    { title, before, after }: VisualCheckSubmission["changes"][number],
    readableFolder: string | null,
  ) {
    const looksTheSame = refuse(
      `"${title}": before and after look the same. Leave it out, or picture the state where the change shows.`,
    );
    const sides = [before, after].filter((side) => side !== null);
    const usesText = sides.some(({ text }) => text !== undefined);
    if (
      sides.length === 0 ||
      sides.some(({ path, text }) => (path === undefined) === (text === undefined)) ||
      (usesText && sides.some(({ path }) => path !== undefined))
    ) {
      return yield* refuse(
        `"${title}": give before, after or both, each with a path to a PNG or each with text.`,
      );
    }

    if (usesText) {
      const beforeLines = before === null ? [] : linesOf(before.text ?? "");
      const afterLines = after === null ? [] : linesOf(after.text ?? "");
      if (Math.max(beforeLines.length, afterLines.length) > MAX_TEXT_LINES) {
        return yield* refuse(`"${title}": give at most ${MAX_TEXT_LINES} lines of text.`);
      }
      const compared = compareText(beforeLines, afterLines);
      if (compared === null) return yield* looksTheSame;
      return {
        before: before && { _tag: "Text" as const, note: before.note, ...compared.before },
        after: after && { _tag: "Text" as const, note: after.note, ...compared.after },
        coversMost: false,
      };
    }

    const readSide = (side: SubmittedSide | null) =>
      side?.path === undefined
        ? Effect.succeed(null)
        : readSubmittedPicture(title, side.path, readableFolder);
    const beforePicture = yield* readSide(before);
    const afterPicture = yield* readSide(after);
    const compared =
      beforePicture === null || afterPicture === null
        ? null
        : comparePictures(beforePicture, afterPicture);
    if (compared?._tag === "Same") return yield* looksTheSame;
    if (
      beforePicture !== null &&
      afterPicture !== null &&
      before?.box !== undefined &&
      after?.box !== undefined &&
      showsSameThing(
        { picture: beforePicture, box: before.box },
        { picture: afterPicture, box: after.box },
      )
    ) {
      return yield* refuse(
        `"${title}": the boxes mark parts that look the same. Move them onto the difference, or leave them out.`,
      );
    }
    const found = compared?._tag === "Different" ? compared : { before: null, after: null };
    const beforeBox = before?.box ?? found.before;
    const afterBox = after?.box ?? found.after;
    const pictureSide = (
      side: SubmittedSide | null,
      picture: typeof beforePicture,
      box: PullRequestPictureBox | null,
      otherBox: PullRequestPictureBox | null,
    ): PreparedSide | null =>
      side && picture
        ? { _tag: "Picture", note: side.note, ...cropAround(picture, box, box ?? otherBox) }
        : null;
    const share = (picture: typeof beforePicture, box: PullRequestPictureBox | null) =>
      picture === null || box === null
        ? 0
        : (box.width * box.height) / (picture.width * picture.height);
    return {
      before: pictureSide(before, beforePicture, beforeBox, afterBox),
      after: pictureSide(after, afterPicture, afterBox, beforeBox),
      coversMost: Math.max(share(beforePicture, beforeBox), share(afterPicture, afterBox)) > 0.5,
    };
  });

  const removePictures = (attachmentIds: ReadonlyArray<string>) =>
    Effect.forEach(
      attachmentIds,
      (attachmentId) => {
        const file = resolveAttachmentPathById({ attachmentsDir, attachmentId });
        return file === null
          ? Effect.void
          : removeAttachmentFiles(fileSystem, file).pipe(Effect.ignore({ log: true }));
      },
      { discard: true },
    );

  const save = Effect.fn("VisualCheckFiles.save")(
    function* (
      key: ThreadPullRequestKey,
      submission: VisualCheckSubmission,
      readableFolder: string | null,
    ) {
      const written: Array<string> = [];
      const notSaved = (cause: unknown) => refuse("Could not save the pictures.", cause);
      const storeSide = Effect.fnUntraced(function* (side: PreparedSide | null) {
        if (side === null || side._tag === "Text") return side;
        const { png, ...picture } = side;
        const attachmentId = createAttachmentId(ATTACHMENT_SEGMENT)!;
        written.push(attachmentId);
        yield* fileSystem
          .writeFile(paths.join(attachmentsDir, `${attachmentId}.png`), png)
          .pipe(Effect.mapError(notSaved));
        return { ...picture, attachmentId };
      });
      return yield* Effect.gen(function* () {
        const mostlyDifferent: Array<string> = [];
        const changes = yield* Effect.forEach(submission.changes, (change) =>
          Effect.gen(function* () {
            const prepared = yield* prepareChange(change, readableFolder);
            if (prepared.coversMost) mostlyDifferent.push(change.title);
            yield* Effect.yieldNow;
            return {
              title: change.title,
              placeIds: change.placeIds,
              paths: change.paths,
              alsoOn: change.alsoOn,
              before: yield* storeSide(prepared.before),
              after: yield* storeSide(prepared.after),
            };
          }),
        );
        const now = yield* Clock.currentTimeMillis;
        const check: PullRequestVisualCheck = {
          headSha: submission.headSha,
          checkedAt: DateTime.formatIso(DateTime.makeUnsafe(now)),
          compared: submission.compared,
          notOpened: submission.notOpened,
          changes,
        };
        const previous = yield* get(key);
        const contents = yield* encodeVisualCheck(check).pipe(Effect.mapError(notSaved));
        const filePath = yield* fileFor(key).pipe(Effect.mapError(notSaved));
        yield* writeFileStringAtomically({ filePath, contents }).pipe(
          Effect.provide(services),
          Effect.mapError(notSaved),
        );
        written.length = 0;
        yield* removePictures(attachmentIdsIn(previous));
        return { check, mostlyDifferent };
      }).pipe(Effect.onError(() => removePictures(written)));
    },
    (effect) => oneSaveAtATime.withPermits(1)(effect),
  );

  return { get, save };
});
