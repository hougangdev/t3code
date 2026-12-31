import {
  PullRequestReviewGuideComplexity,
  type PullRequestReviewGuide,
  type PullRequestReviewGuideArchitecture,
  type PullRequestReviewGuideBlastRadius,
  type PullRequestReviewGuideExcerpt,
  type PullRequestReviewGuideFileReview,
  type PullRequestReviewGuideIncomplete,
  type PullRequestReviewGuidePart,
  PullRequestReviewGuideSection,
  type PullRequestReviewGuideStop,
} from "@t3tools/contracts/pullRequestReviewGuide";
import type { ReviewGuideGenerationResult } from "@t3tools/provider-core/server/textGeneration";
import { classifyChangedFile, isTestChangedFile } from "@t3tools/shared/changedFileKind";
import { unquoteGitPatchPath } from "@t3tools/shared/gitPatchPath";

const MAX_EXCERPT_LINES = 90;
const MAX_CITATION_LINES = 12;
const MAX_CITATION_LINE_LENGTH = 400;
const MAX_REVIEW_LINES = 3;
const LARGE_FILE_ADDED_LINES = 150;
const MANY_CALLERS = 5;
const PACKAGE_FILE =
  /(?:^|\/)(?:package\.json|pnpm-workspace\.yaml|Cargo\.toml|go\.mod|pyproject\.toml|requirements[^/]*\.txt|Pipfile|Gemfile|composer\.json|pom\.xml|build\.gradle(?:\.kts)?|libs\.versions\.toml|Package\.swift|Podfile|mix\.exs|pubspec\.yaml|[^/]+\.(?:csproj|fsproj|gemspec|podspec))$/iu;
const LARGE_CHANGE_CODE_FILES = 10;
const LARGE_CHANGE_CODE_LINES = 500;
const MANY_UNPLACED_FILES = 5;
const MANY_UNPLACED_SHARE = 0.1;

interface LineRange {
  readonly start: number;
  readonly end: number;
}

interface FileHunks {
  readonly new: Array<LineRange>;
  readonly old: Array<LineRange>;
}

export interface ReviewGuideChange {
  readonly files: ReadonlyArray<string>;
  readonly hunks: ReadonlyMap<string, FileHunks>;
}

export const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

const hunkRange = (start: string, count: string | undefined): LineRange | null => {
  const lines = count === undefined ? 1 : Number(count);
  return lines === 0 ? null : { start: Number(start), end: Number(start) + lines - 1 };
};

/**
 * Git quotes a name holding a tab, quote or backslash, and ends an unquoted name holding a space
 * with a tab, so the first literal tab is never part of what the file is called.
 */
export function headerPath(line: string, prefix: string): string | null {
  const rest = line.slice(4);
  const tab = rest.indexOf("\t");
  const token = tab === -1 ? rest : rest.slice(0, tab);
  const path = token.startsWith('"') ? unquoteGitPatchPath(token) : token;
  return path.startsWith(prefix) ? path.slice(prefix.length) : null;
}

const HEADER_CANDIDATE = /(?:^|\n)((?:diff --git |--- |\+\+\+ |@@)[^\n]*?)(?=\r?\n|$)/g;

export function parseReviewGuideChange(nameOnly: string, patch: string): ReviewGuideChange {
  const hunks = new Map<string, FileHunks>();
  let oldPath: string | null = null;
  let current: FileHunks | null = null;
  // Inside a file's hunks a `--- ` or `+++ ` line is a removed or added source line, not a header.
  let inHunks = false;
  // Only header candidates matter, so skip splitting (and allocating) every other patch line.
  for (const match of patch.matchAll(HEADER_CANDIDATE)) {
    const line = match[1]!;
    if (line.startsWith("diff --git ")) {
      oldPath = null;
      current = null;
      inHunks = false;
    } else if (!inHunks && line.startsWith("--- ")) {
      oldPath = headerPath(line, "a/");
    } else if (!inHunks && line.startsWith("+++ ")) {
      const path = headerPath(line, "b/") ?? oldPath;
      if (path === null) continue;
      current = hunks.get(path) ?? { new: [], old: [] };
      hunks.set(path, current);
    } else if (current !== null) {
      const header = HUNK_HEADER.exec(line);
      if (header === null) continue;
      inHunks = true;
      const removed = hunkRange(header[1]!, header[2]);
      const added = hunkRange(header[3]!, header[4]);
      if (removed !== null) current.old.push(removed);
      if (added !== null) current.new.push(added);
    }
  }
  return { files: nameOnly.split("\0").filter((path) => path !== ""), hunks };
}

function clampExcerpt(
  excerpt: PullRequestReviewGuideExcerpt,
  change: ReviewGuideChange,
): ReadonlyArray<PullRequestReviewGuideExcerpt> {
  const start = Math.min(excerpt.start, excerpt.end);
  const end = Math.max(excerpt.start, excerpt.end);
  return (change.hunks.get(excerpt.path)?.[excerpt.side] ?? [])
    .filter((hunk) => hunk.start <= end && start <= hunk.end)
    .map((hunk, index) => {
      const { summary, complexity, ...lines } = excerpt;
      return {
        ...lines,
        caption: index === 0 ? excerpt.caption : "",
        start: Math.max(start, hunk.start),
        end: Math.min(end, hunk.end),
        ...(index === 0 && summary?.trim() ? { summary } : {}),
        ...(index === 0 && complexity !== undefined ? { complexity } : {}),
      };
    });
}

function combinedSummary(
  group: ReadonlyArray<PullRequestReviewGuideExcerpt>,
): Pick<PullRequestReviewGuideExcerpt, "summary" | "complexity"> {
  const summary = group.flatMap((excerpt) => excerpt.summary ?? []).join(" ");
  const complexity = PullRequestReviewGuideComplexity.literals.find((level) =>
    group.some((excerpt) => excerpt.complexity === level),
  );
  return {
    ...(summary === "" ? {} : { summary }),
    ...(complexity === undefined ? {} : { complexity }),
  };
}

function mergeExcerpts(
  excerpts: ReadonlyArray<PullRequestReviewGuideExcerpt>,
): Array<PullRequestReviewGuideExcerpt> {
  let merged: Array<PullRequestReviewGuideExcerpt> = [];
  for (const excerpt of excerpts) {
    const touches = (other: PullRequestReviewGuideExcerpt) => {
      const reach = excerpt.summary !== undefined && other.summary !== undefined ? 0 : 1;
      return (
        other.path === excerpt.path &&
        other.side === excerpt.side &&
        other.start <= excerpt.end + reach &&
        excerpt.start <= other.end + reach
      );
    };
    // An excerpt can bridge several earlier ones; fold them all into the first.
    const group = merged.filter(touches);
    const first = group[0];
    if (first === undefined) {
      merged.push(excerpt);
      continue;
    }
    const combined = {
      ...first,
      start: Math.min(excerpt.start, ...group.map((other) => other.start)),
      end: Math.max(excerpt.end, ...group.map((other) => other.end)),
      caption: group.find((other) => other.caption)?.caption ?? excerpt.caption,
      ...combinedSummary([...group, excerpt]),
    };
    merged = merged.flatMap((other) =>
      other === first ? [combined] : touches(other) ? [] : [other],
    );
  }
  return merged.map((excerpt) => ({
    ...excerpt,
    end: Math.min(excerpt.end, excerpt.start + MAX_EXCERPT_LINES - 1),
  }));
}

const nonEmpty = (value: string) => value.trim() !== "";

const PLACEHOLDER_WORD = /^(?:todo|tbd|placeholder|x+)[.!]*$/iu;

function isPlaceholder(text: string): boolean {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  return letters < 2 || PLACEHOLDER_WORD.test(text.trim());
}

export function uniqueById<Item extends { readonly id: string; readonly name: string }>(
  items: ReadonlyArray<Item>,
): Array<Item> {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (!nonEmpty(item.id) || !nonEmpty(item.name) || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

export function linksBetween<Link extends { readonly from: string; readonly to: string }>(
  links: ReadonlyArray<Link>,
  items: ReadonlyArray<{ readonly id: string }>,
): Array<Link> {
  const ids = new Set(items.map((item) => item.id));
  return links.filter((link) => link.from !== link.to && ids.has(link.from) && ids.has(link.to));
}

function linkStatus(
  link: PullRequestReviewGuideArchitecture["links"][number],
  components: PullRequestReviewGuideArchitecture["components"],
) {
  const ends = components.filter(({ id }) => id === link.from || id === link.to);
  const isAdded = ends.some(({ status }) => status === "added");
  const isRemoved = ends.some(({ status }) => status === "removed");
  if (isAdded === isRemoved) return link.status;
  return isAdded ? ("added" as const) : ("removed" as const);
}

type PathCheck = (path: string) => boolean;

export function repositoryPathCheck(
  headFiles: ReadonlyArray<string>,
  change: ReviewGuideChange,
): PathCheck {
  const known = new Set<string>();
  for (const file of [...headFiles, ...change.files]) {
    known.add(file);
    for (let end = file.lastIndexOf("/"); end > 0; end = file.lastIndexOf("/", end - 1)) {
      const folder = file.slice(0, end);
      if (known.has(folder)) break;
      known.add(folder);
    }
  }
  return (path) => known.has(path.replace(/\/+$/u, ""));
}

function changedPathsOutside(changedPaths: ReadonlyArray<string>, inChange: PathCheck): PathCheck {
  return (path) =>
    inChange(path) &&
    !changedPaths.some(
      (changed) => changed === path || (changed.endsWith("/") && path.startsWith(changed)),
    );
}

function normalizeArchitecture(
  architecture: PullRequestReviewGuideArchitecture,
  isInRepository: PathCheck,
  inChange: PathCheck,
): PullRequestReviewGuideArchitecture | null {
  const systems = uniqueById(architecture.systems);
  const systemIds = new Set(systems.map((system) => system.id));
  const inSystems = uniqueById(architecture.components).filter((component) =>
    systemIds.has(component.systemId),
  );
  const changeUnaccountedFor = changedPathsOutside(
    inSystems.flatMap(({ status, paths }) => (status === "unchanged" ? [] : paths)),
    inChange,
  );
  const components = inSystems.map((component) => ({
    ...component,
    paths: component.paths.filter(isInRepository),
    status:
      component.status === "unchanged" && component.paths.some(changeUnaccountedFor)
        ? ("changed" as const)
        : component.status,
  }));
  if (components.length === 0) return null;
  const systemIdsWithComponents = new Set(components.map((component) => component.systemId));
  return {
    systems: systems.filter((system) => systemIdsWithComponents.has(system.id)),
    components,
    links: linksBetween(architecture.links, components).map((link) => ({
      ...link,
      status: linkStatus(link, components),
    })),
  };
}

type CitedFiles = ReadonlyMap<string, ReadonlyArray<string>>;

type GeneratedBlastRadius = NonNullable<ReviewGuideGenerationResult["blastRadius"]>;

export function citedPaths(guide: Partial<ReviewGuideGenerationResult>): ReadonlyArray<string> {
  return [
    ...new Set(
      (guide.blastRadius?.links ?? []).flatMap(({ citation }) =>
        citation === null || !nonEmpty(citation.path) ? [] : [citation.path],
      ),
    ),
  ];
}

function readCitation(
  citation: GeneratedBlastRadius["links"][number]["citation"],
  citedFiles: CitedFiles,
): PullRequestReviewGuideBlastRadius["links"][number]["citation"] {
  if (citation === null) return null;
  const lines = citedFiles.get(citation.path);
  if (lines === undefined) return null;
  const start = Math.min(citation.start, citation.end);
  const end = Math.min(
    Math.max(citation.start, citation.end),
    start + MAX_CITATION_LINES - 1,
    lines.length,
  );
  if (start < 1) return null;
  const code = lines
    .slice(start - 1, end)
    .map((line) => line.slice(0, MAX_CITATION_LINE_LENGTH))
    .join("\n");
  return nonEmpty(code) ? { path: citation.path, start, end, code } : null;
}

function normalizeBlastRadius(
  blastRadius: GeneratedBlastRadius,
  citedFiles: CitedFiles,
  isInRepository: PathCheck,
  inChange: PathCheck,
): PullRequestReviewGuideBlastRadius | null {
  const named = uniqueById(blastRadius.nodes);
  const changeUnaccountedFor = changedPathsOutside(
    named.flatMap(({ role, path }) =>
      path !== null && ["added", "changed", "removed"].includes(role) ? [path] : [],
    ),
    inChange,
  );
  const nodes = named.map((node) => ({
    ...node,
    path: node.path !== null && isInRepository(node.path) ? node.path : null,
    role:
      node.role === "dependent" && node.path !== null && changeUnaccountedFor(node.path)
        ? ("changed" as const)
        : node.role,
  }));
  if (nodes.length === 0) return null;
  return {
    nodes,
    links: linksBetween(blastRadius.links, nodes).map((link) => ({
      ...link,
      citation: readCitation(link.citation, citedFiles),
    })),
  };
}

type GeneratedFileReview = NonNullable<ReviewGuideGenerationResult["fileReviews"]>[number];

function lineCount(ranges: ReadonlyArray<LineRange> = []): number {
  return ranges.reduce((total, { start, end }) => total + end - start + 1, 0);
}

function normalizeFileReviews(
  reviews: ReadonlyArray<GeneratedFileReview>,
  change: ReviewGuideChange,
  isInRepository: PathCheck,
): Array<PullRequestReviewGuideFileReview> {
  const reviewOf = new Map(reviews.map((review) => [review.path, review]));
  const addedLines = (path: string) => lineCount(change.hunks.get(path)?.new);
  const largestFirst = change.files.toSorted((a, b) => addedLines(b) - addedLines(a));
  return largestFirst.flatMap((path) => {
    const fileKind = classifyChangedFile(path);
    if (fileKind !== "code" && fileKind !== "docs") return [];
    const review = reviewOf.get(path);
    const hunks = change.hunks.get(path);
    const onlyAddsLines = hunks !== undefined && hunks.old.length === 0;
    const signals = new Map(
      review?.signals
        .filter(
          ({ kind }) =>
            kind !== "large" &&
            (kind !== "dependency" || PACKAGE_FILE.test(path)) &&
            (kind !== "public-api" || !onlyAddsLines),
        )
        .map((signal) => [signal.kind, signal]),
    );
    const callers = new Set(
      review?.callers.filter(
        (caller) => caller !== path && isInRepository(caller) && !isTestChangedFile(caller),
      ),
    ).size;
    if (callers >= MANY_CALLERS) {
      signals.set("shared", { kind: "shared", note: `${callers}+` });
    }
    if (fileKind === "code" && addedLines(path) > LARGE_FILE_ADDED_LINES) {
      signals.set("large", { kind: "large", note: "" });
    }
    if (signals.size === 0) return [];
    const question = review?.question?.trim();
    return [
      {
        path,
        purpose: review?.purpose ?? "",
        change: review?.change ?? "",
        signals: [...signals.values()],
        lines: (review?.lines ?? [])
          .filter(
            ({ line, label }, index, lines) =>
              nonEmpty(label) &&
              lines.findIndex((other) => other.line === line) === index &&
              hunks?.new.some((hunk) => hunk.start <= line && line <= hunk.end) === true,
          )
          .slice(0, MAX_REVIEW_LINES),
        ...(question ? { question } : {}),
      },
    ];
  });
}

function earlierStopNumbers(
  buildsOn: ReadonlyArray<number>,
  stopNumber: number,
  keptNumbers: ReadonlyMap<number, number>,
): Array<number> {
  const numbers = buildsOn.flatMap((original) => keptNumbers.get(original) ?? []);
  return [...new Set(numbers)].filter((number) => number < stopNumber).sort((a, b) => a - b);
}

type NormalizedReviewGuide = Omit<
  PullRequestReviewGuide,
  "headSha" | "generatedAt" | "modelSelection"
>;

function isLargeChange(change: ReviewGuideChange): boolean {
  const codeFiles = change.files.filter((path) => classifyChangedFile(path) === "code");
  const changedLines = codeFiles.reduce((total, path) => {
    const hunks = change.hunks.get(path);
    return total + lineCount(hunks?.new) + lineCount(hunks?.old);
  }, 0);
  return codeFiles.length >= LARGE_CHANGE_CODE_FILES && changedLines >= LARGE_CHANGE_CODE_LINES;
}

function hasUnfinishedText({ title, summary, why }: ReviewGuideGenerationResult["stops"][number]) {
  return (
    isPlaceholder(title) ||
    isPlaceholder(summary) ||
    (why !== undefined && nonEmpty(why) && isPlaceholder(why))
  );
}

function findIncomplete(
  generated: Partial<ReviewGuideGenerationResult>,
  { architecture, blastRadius, visualChanges }: NormalizedReviewGuide,
  change: ReviewGuideChange,
  unplacedFiles: number,
): PullRequestReviewGuideIncomplete | null {
  if (change.files.length === 0) return null;
  const { overview, stops = [], fileReviews } = generated;
  const large = isLargeChange(change);
  const unfinished: Record<PullRequestReviewGuideSection, boolean> = {
    overview: overview !== undefined && isPlaceholder(overview),
    layers: stops.length === 0 || stops.some(hasUnfinishedText),
    "file-reviews":
      fileReviews === undefined ||
      (large && fileReviews.every(({ purpose }) => isPlaceholder(purpose))),
    "blast-radius": blastRadius === undefined || (large && blastRadius === null),
    architecture: architecture === undefined || (large && architecture === null),
    "visual-changes":
      visualChanges === undefined ||
      (generated.visualChanges?.places.length === 0 && isPlaceholder(visualChanges.reason)),
  };
  const manyUnplaced =
    unplacedFiles === change.files.length ||
    (unplacedFiles >= MANY_UNPLACED_FILES &&
      unplacedFiles >= change.files.length * MANY_UNPLACED_SHARE);
  const sections = PullRequestReviewGuideSection.literals.filter((section) => unfinished[section]);
  return sections.length === 0 && !manyUnplaced
    ? null
    : { sections, unplacedFiles: manyUnplaced ? unplacedFiles : 0 };
}

export function incompleteIn(
  parts: ReadonlyArray<PullRequestReviewGuidePart>,
  incomplete: PullRequestReviewGuideIncomplete | undefined,
): PullRequestReviewGuideIncomplete | null {
  if (incomplete === undefined) return null;
  const sections = incomplete.sections.filter((section) =>
    parts.includes(section === "overview" ? "layers" : section),
  );
  const unplacedFiles = parts.includes("layers") ? incomplete.unplacedFiles : 0;
  return sections.length === 0 && unplacedFiles === 0 ? null : { sections, unplacedFiles };
}

export const unfinishedIn = (
  part: PullRequestReviewGuidePart,
  answer: Partial<ReviewGuideGenerationResult>,
  change: ReviewGuideChange,
) => incompleteIn([part], normalizeReviewGuide(answer, change).incomplete);

export function moreCompleteAnswer(
  part: PullRequestReviewGuidePart,
  first: Partial<ReviewGuideGenerationResult>,
  second: Partial<ReviewGuideGenerationResult>,
  change: ReviewGuideChange,
): Partial<ReviewGuideGenerationResult> {
  const missing = (answer: Partial<ReviewGuideGenerationResult>) => {
    const unfinished = unfinishedIn(part, answer, change);
    const unplacedFiles = unfinished?.unplacedFiles ?? 0;
    return {
      parts: (unfinished?.sections.length ?? 0) + (unplacedFiles > 0 ? 1 : 0),
      unplacedFiles,
    };
  };
  const inFirst = missing(first);
  const inSecond = missing(second);
  if (inFirst.parts !== inSecond.parts) return inSecond.parts < inFirst.parts ? second : first;
  return inSecond.unplacedFiles < inFirst.unplacedFiles ? second : first;
}

function filesPlacedByStops(
  stops: ReviewGuideGenerationResult["stops"],
  change: ReviewGuideChange,
): (file: PullRequestReviewGuideStop["files"][number]) => PullRequestReviewGuideStop["files"] {
  const changed = new Set(change.files);
  const isFolder = (path: string) => path.endsWith("/");
  const listed = stops.flatMap((stop) => stop.files.map(({ path }) => path));
  const named = new Set([
    ...listed.filter((path) => !isFolder(path)),
    ...stops.flatMap((stop) => stop.excerpts.map(({ path }) => path)),
  ]);
  const folders = listed.filter(isFolder).sort((left, right) => right.length - left.length);
  const filesIn = Map.groupBy(
    change.files.filter((path) => !named.has(path)),
    (path) => folders.find((folder) => path.startsWith(folder)),
  );
  return (file) =>
    isFolder(file.path)
      ? (filesIn.get(file.path) ?? []).map((path) => ({ path }))
      : changed.has(file.path)
        ? [file]
        : [];
}

export function normalizeReviewGuide(
  guide: Partial<ReviewGuideGenerationResult>,
  change: ReviewGuideChange,
  citedFiles: CitedFiles = new Map(),
  isInRepository: PathCheck = nonEmpty,
): NormalizedReviewGuide {
  const changed = new Set(change.files);
  const inChange = (path: string) => changed.has(path);

  const generatedStops = guide.stops ?? [];
  const filesPlacedBy = filesPlacedByStops(generatedStops, change);
  const keptNumbers = new Map<number, number>();
  generatedStops.forEach((stop, index) => {
    if (nonEmpty(stop.title)) keptNumbers.set(index + 1, keptNumbers.size + 1);
  });
  const shaped: Array<PullRequestReviewGuideStop> = generatedStops
    .filter((stop) => nonEmpty(stop.title))
    .map(({ why, buildsOn, ...stop }, index) => {
      const excerpts = mergeExcerpts(
        stop.excerpts.flatMap((excerpt) =>
          inChange(excerpt.path) ? clampExcerpt(excerpt, change) : [],
        ),
      );
      return {
        ...stop,
        attention: null,
        excerpts,
        files: stop.files
          .flatMap(filesPlacedBy)
          .map(({ path, note }) => (note?.trim() ? { path, note } : { path })),
        notes: stop.notes.filter(
          (note) =>
            nonEmpty(note.title) &&
            excerpts.some(
              (excerpt) =>
                excerpt.path === note.path &&
                excerpt.start <= note.line &&
                note.line <= excerpt.end,
            ),
        ),
        questions: stop.questions.filter(nonEmpty),
        ...(why === undefined || isPlaceholder(why) ? {} : { why }),
        ...(buildsOn === undefined
          ? {}
          : { buildsOn: earlierStopNumbers(buildsOn, index + 1, keptNumbers) }),
      };
    });

  const placed = new Set(shaped.flatMap((stop) => stop.excerpts.map((excerpt) => excerpt.path)));
  const stops = shaped.map((stop) => {
    const files = new Map<string, (typeof stop.files)[number]>();
    for (const file of stop.files) {
      const kept = files.get(file.path);
      if (kept !== undefined) {
        // A repeat keeps the first row's place but can supply its missing note.
        if (kept.note === undefined && file.note !== undefined) files.set(file.path, file);
      } else if (!placed.has(file.path)) {
        placed.add(file.path);
        files.set(file.path, file);
      }
    }
    return { ...stop, files: [...files.values()] };
  });
  const unplaced = change.files.filter((path) => !placed.has(path));
  if (guide.stops !== undefined && unplaced.length > 0) {
    stops.push({
      title: "Other files",
      summary: "Changed files the tour does not otherwise cover.",
      attention: null,
      excerpts: [],
      files: unplaced.map((path) => ({ path })),
      notes: [],
      questions: [],
    });
  }

  const { overview, architecture, blastRadius, fileReviews, visualChanges } = guide;
  const normalized: NormalizedReviewGuide = {
    stops,
    ...(overview?.trim() ? { overview } : {}),
    ...(architecture === undefined
      ? {}
      : {
          architecture:
            architecture && normalizeArchitecture(architecture, isInRepository, inChange),
        }),
    ...(blastRadius === undefined
      ? {}
      : {
          blastRadius:
            blastRadius && normalizeBlastRadius(blastRadius, citedFiles, isInRepository, inChange),
        }),
    ...(fileReviews === undefined
      ? {}
      : { fileReviews: normalizeFileReviews(fileReviews, change, isInRepository) }),
    ...(visualChanges === undefined
      ? {}
      : {
          visualChanges: {
            reason: visualChanges.reason.trim(),
            places: uniqueById(visualChanges.places)
              .filter(({ status }) => status !== "unchanged")
              .map((place) => ({ ...place, paths: place.paths.filter(inChange) })),
          },
        }),
  };
  const incomplete = findIncomplete(guide, normalized, change, unplaced.length);
  return incomplete === null ? normalized : { ...normalized, incomplete };
}
