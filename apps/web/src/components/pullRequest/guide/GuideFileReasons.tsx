import type {
  PullRequestReviewGuideFileReview,
  PullRequestReviewGuideSignalKind,
} from "@t3tools/contracts/pullRequestReviewGuide";
import { SIGNAL_POINTS } from "@t3tools/client-runtime/review-guide-files";
import { msg, T, useGT, useMessages } from "gt-react";

import { AskAgentButton } from "./GuideButtons";
import { GuideProse } from "./GuideProse";

const SIGNAL_LABELS = {
  logic: msg("Easy to get wrong"),
  auth: msg("Sign-in or security"),
  schema: msg("Data format"),
  maintainer: msg("Your instructions"),
  destructive: msg("Deletes or overwrites"),
  deployment: msg("Build or deploy"),
  "public-api": msg("Used by other code"),
  shared: msg("Used by many files"),
  untested: msg("No test changed"),
  dependency: msg("Dependency"),
  large: msg("Over 150 lines added"),
} as const satisfies Record<PullRequestReviewGuideSignalKind, unknown>;

export function GuideFileReasons({
  review,
  onShowLine,
  onAsk,
}: {
  review: PullRequestReviewGuideFileReview;
  onShowLine: (line: number) => void;
  onAsk: ((question: string) => void) | null;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const { purpose, change, signals, lines, question } = review;
  return (
    <div className="flex min-w-0 flex-col items-start gap-2 text-sm">
      {purpose.trim() === "" && change.trim() === "" ? null : (
        <p dir="auto" className="text-muted-foreground">
          <span className="text-foreground">
            <GuideProse text={purpose} plain />
          </span>{" "}
          <GuideProse text={change} plain />
        </p>
      )}
      <ul
        aria-label={gt`Why this score`}
        className="flex max-w-full flex-col gap-0.5 text-muted-foreground"
      >
        {signals.map(({ kind, note }) => (
          <li key={kind}>
            <span className="font-medium text-foreground">{resolve(SIGNAL_LABELS[kind])}</span>{" "}
            {note.trim() === "" ? null : (
              <>
                <span dir="auto">
                  <GuideProse text={note} plain />
                </span>{" "}
              </>
            )}
            <span className="text-xs tabular-nums">+{SIGNAL_POINTS[kind]}</span>
          </li>
        ))}
      </ul>
      {lines.length === 0 ? null : (
        <ul aria-label={gt`Lines to start from`} className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
          {lines.map(({ line, label }) => (
            <li key={line} className="flex">
              <button
                type="button"
                onClick={() => onShowLine(line)}
                className="rounded-sm text-left text-muted-foreground outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <span className="font-mono text-info-foreground tabular-nums">
                  {gt`Line ${{ line }}`}
                </span>{" "}
                <span dir="auto">{label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {question === undefined ? null : (
        <div className="flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <p dir="auto" className="min-w-0">
            <span className="text-muted-foreground">
              <T>Ask while reading</T>
            </span>{" "}
            <GuideProse text={question} plain />
          </p>
          {onAsk === null ? null : <AskAgentButton onClick={() => onAsk(question)} />}
        </div>
      )}
    </div>
  );
}
