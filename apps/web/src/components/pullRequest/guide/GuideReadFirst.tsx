import type { PullRequestReviewGuide } from "@t3tools/contracts/pullRequestReviewGuide";
import { rankedFileGroups } from "@t3tools/client-runtime/review-guide-files";
import { firstStopShowing } from "@t3tools/client-runtime/review-guide-map";
import { stopFilePaths } from "@t3tools/client-runtime/review-guide-tour";
import { part, plural, T, useGT, Var } from "gt-react";
import { ArrowRightIcon, CheckIcon, ChevronRightIcon } from "lucide-react";

import { Button } from "../../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../../ui/collapsible";
import { GuideFileReasons } from "./GuideFileReasons";
import { GuideFileScore } from "./GuideFileScore";
import { GuideProse } from "./GuideProse";

export function GuideReadFirst({
  guide,
  isFileViewed,
  onOpenFile,
  onAsk,
}: {
  guide: PullRequestReviewGuide;
  isFileViewed: (path: string) => boolean;
  onOpenFile: (stopIndex: number, path: string, line: number | null) => void;
  onAsk: ((stopIndex: number, question: string) => void) | null;
}) {
  const gt = useGT();
  const { stops, fileReviews } = guide;
  if (fileReviews === undefined) return null;
  const paths = [...new Set(stops.flatMap(stopFilePaths))];
  const groups = rankedFileGroups(paths, fileReviews);
  const readFirst = groups.flatMap(({ kind, files }) =>
    kind === "close" || kind === "read" ? files : [],
  );
  const countIn = (group: (typeof groups)[number]["kind"]) =>
    groups.find(({ kind }) => kind === group)?.files.length ?? 0;
  const skim = countIn("skim");
  const tests = countIn("tests");
  const generated = countIn("generated");
  return (
    <section aria-label={gt`Read first`} className="flex flex-col gap-1.5">
      <h3 className="text-xs font-medium text-muted-foreground">
        <T>Read first</T>
      </h3>
      {readFirst.length === 0 ? null : (
        <ul key={guide.generatedAt} className="flex flex-col rounded-lg border border-border/60">
          {readFirst.map(({ path, score, review }, index) => {
            const stopIndex = firstStopShowing(stops, [path]);
            if (score === null || review === null || stopIndex === null) return null;
            return (
              <li key={path} className="border-border/60 not-first:border-t">
                <Collapsible defaultOpen={index === 0}>
                  <CollapsibleTrigger className="group flex w-full min-w-0 items-start gap-2.5 rounded-lg px-3 py-2 text-left outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
                    <GuideFileScore score={score} />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span dir="ltr" className="font-mono text-xs wrap-anywhere">
                        {path}
                      </span>
                      <span
                        dir="auto"
                        className="text-xs text-muted-foreground group-data-panel-open:hidden"
                      >
                        <GuideProse text={review.change} plain />
                      </span>
                    </span>
                    {isFileViewed(path) ? (
                      <CheckIcon
                        aria-label={gt({ context: "file marked as viewed" })`Viewed`}
                        className="size-3.5 shrink-0 text-success"
                      />
                    ) : null}
                    <ChevronRightIcon
                      aria-hidden
                      className="size-3.5 shrink-0 text-muted-foreground group-data-panel-open:rotate-90"
                    />
                  </CollapsibleTrigger>
                  <CollapsiblePanel>
                    <div className="flex flex-col items-start gap-3 px-3 pt-0.5 pb-3">
                      <GuideFileReasons
                        review={review}
                        onShowLine={(line) => onOpenFile(stopIndex, path, line)}
                        onAsk={onAsk === null ? null : (question) => onAsk(stopIndex, question)}
                      />
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => onOpenFile(stopIndex, path, null)}
                      >
                        <ArrowRightIcon aria-hidden />
                        <T>
                          Open in layer <Var>{stopIndex + 1}</Var>
                        </T>
                      </Button>
                    </div>
                  </CollapsiblePanel>
                </Collapsible>
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-muted-foreground tabular-nums">
        {readFirst.length === 0 ? (
          <>
            <T>No file scores high enough to read first.</T>{" "}
          </>
        ) : null}
        {[
          ...(skim > 0 ? [gt`${{ skim }} to skim`] : []),
          ...(tests > 0
            ? [
                gt`${plural({ tests }, { one: part`${{ tests }} test`, other: part`${{ tests }} tests` })}`,
              ]
            : []),
          ...(generated > 0 ? [gt`${{ generated }} generated`] : []),
        ].join(" · ")}
      </p>
    </section>
  );
}
