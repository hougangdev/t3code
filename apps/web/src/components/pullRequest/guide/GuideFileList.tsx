import type { PullRequestReviewGuideFileReview } from "@t3tools/contracts/pullRequestReviewGuide";
import {
  rankedFileGroups,
  type RankedFile,
  type RankedFileGroupKind,
} from "@t3tools/client-runtime/review-guide-files";
import { msg, part, plural, useGT, useMessages } from "gt-react";
import { CheckIcon, ChevronRightIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useRenderedAppearance } from "~/hooks/useTheme";
import { basenameOfPath } from "~/pierre-icons";

import { PierreEntryIcon } from "../../chat/PierreEntryIcon";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../../ui/collapsible";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { GuideFileScore, IMPORTANCE_STYLES } from "./GuideFileScore";

const MAX_FILES_WITHOUT_FOLDERS = 25;
const MIN_FILES_IN_FOLDER = 3;
const MAX_TESTS_SHOWN = 5;

const GROUP_LABELS = {
  close: IMPORTANCE_STYLES.close.label,
  read: IMPORTANCE_STYLES.read.label,
  skim: IMPORTANCE_STYLES.skim.label,
  tests: msg({ context: "test files in a pull request" })`Tests`,
  generated: msg("Generated and lock files"),
  unranked: null,
} as const satisfies Record<RankedFileGroupKind, unknown>;

const directoryOf = (path: string) => path.slice(0, -basenameOfPath(path).length);

function byDirectory(files: ReadonlyArray<RankedFile>) {
  const directories = new Map<string, RankedFile[]>();
  for (const file of files) {
    const directory = directoryOf(file.path);
    const group = directories.get(directory);
    if (group === undefined) directories.set(directory, [file]);
    else group.push(file);
  }
  return [...directories];
}

export function GuideFileList({
  paths,
  reviews,
  layerOf,
  isFileViewed,
  onSelectFile,
}: {
  paths: ReadonlyArray<string>;
  reviews: ReadonlyArray<PullRequestReviewGuideFileReview> | undefined;
  layerOf: ((path: string) => number | null) | null;
  isFileViewed: (path: string) => boolean;
  onSelectFile: (path: string) => void;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const row = (file: RankedFile) => (
    <FileRow
      key={file.path}
      file={file}
      layer={layerOf?.(file.path) ?? null}
      viewed={isFileViewed(file.path)}
      onSelect={() => onSelectFile(file.path)}
    />
  );
  return (
    <div className="flex flex-col gap-3">
      {rankedFileGroups(paths, reviews).map(({ kind, files }) => {
        const count = files.length;
        const viewed = files.filter(({ path }) => isFileViewed(path)).length;
        const label = GROUP_LABELS[kind];
        if (kind === "generated" || (kind === "tests" && count > MAX_TESTS_SHOWN)) {
          return (
            <Folder key={kind} label={resolve(GROUP_LABELS[kind])} count={count}>
              {files.map(row)}
            </Folder>
          );
        }
        return (
          <section
            key={kind}
            aria-label={label === null ? undefined : resolve(label)}
            className="flex flex-col gap-0.5"
          >
            <h3 className="flex justify-between gap-2 px-2 pb-0.5 text-xs text-muted-foreground tabular-nums">
              {label === null ? (
                gt`${plural({ count }, { one: part`${{ count }} file`, other: part`${{ count }} files` })}`
              ) : (
                <>
                  <span>{resolve(label)}</span>
                  <span>{viewed > 0 ? gt`${{ viewed }} of ${{ count }} viewed` : count}</span>
                </>
              )}
            </h3>
            <ul className="flex flex-col gap-0.5">
              {kind === "skim" && paths.length > MAX_FILES_WITHOUT_FOLDERS
                ? byDirectory(files).map(([directory, inDirectory]) =>
                    inDirectory.length < MIN_FILES_IN_FOLDER || directory === "" ? (
                      inDirectory.map(row)
                    ) : (
                      <li key={directory}>
                        <Folder label={directory} count={inDirectory.length}>
                          {inDirectory.map(row)}
                        </Folder>
                      </li>
                    ),
                  )
                : files.map(row)}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function Folder({ label, count, children }: { label: string; count: number; children: ReactNode }) {
  return (
    <Collapsible>
      <CollapsibleTrigger className="group flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-muted-foreground outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
        <ChevronRightIcon
          aria-hidden
          className="size-3.5 shrink-0 group-data-panel-open:rotate-90"
        />
        <span dir="auto" className="min-w-0 flex-1 truncate">
          {label}
        </span>
        <span className="tabular-nums">{count}</span>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <ul className="flex flex-col gap-0.5">{children}</ul>
      </CollapsiblePanel>
    </Collapsible>
  );
}

function FileRow({
  file: { path, score },
  layer,
  viewed,
  onSelect,
}: {
  file: RankedFile;
  layer: number | null;
  viewed: boolean;
  onSelect: () => void;
}) {
  const gt = useGT();
  const theme = useRenderedAppearance();
  const directory = directoryOf(path);
  return (
    <li>
      <SharedTooltipTrigger
        label={path}
        side="right"
        variant="path"
        render={
          <button
            type="button"
            onClick={onSelect}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          />
        }
      >
        {viewed ? (
          <CheckIcon
            aria-label={gt({ context: "file marked as viewed" })`Viewed`}
            className="size-3.5 shrink-0 text-success"
          />
        ) : (
          <PierreEntryIcon pathValue={path} kind="file" theme={theme} className="size-3.5" />
        )}
        <span className="flex min-w-0 flex-1 flex-col">
          <span dir="ltr" className="truncate font-medium text-foreground">
            {basenameOfPath(path)}
          </span>
          {layer === null && directory === "" ? null : (
            <span className="truncate text-2xs text-muted-foreground">
              {layer === null ? null : gt`Layer ${{ number: layer + 1 }}`}
              {layer === null || directory === "" ? null : " · "}
              <span dir="ltr">{directory}</span>
            </span>
          )}
        </span>
        {score === null ? null : <GuideFileScore score={score} />}
      </SharedTooltipTrigger>
    </li>
  );
}
