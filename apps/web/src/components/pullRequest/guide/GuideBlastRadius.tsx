import type { PullRequestReviewGuideBlastRadius } from "@t3tools/contracts/pullRequestReviewGuide";
import { blastRadiusMap } from "@t3tools/client-runtime/review-guide-map";
import { T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { Button } from "../../ui/button";
import { GuideMap, type GuideMapActions } from "./GuideMap";
import { GUIDE_VIEW_LABELS } from "./GuideRail";

export function GuideBlastRadius({
  blastRadius,
  ...actions
}: {
  blastRadius: PullRequestReviewGuideBlastRadius | null;
} & GuideMapActions) {
  const gt = useGT();
  const resolve = useMessages();
  const [showAll, setShowAll] = useState(false);

  return (
    <article className="flex min-w-0 flex-col gap-5">
      <div className="flex max-w-[60rem] flex-col gap-2">
        <h2 className="text-lg font-semibold text-foreground">
          {resolve(GUIDE_VIEW_LABELS["blast-radius"].label)}
        </h2>
        <p className="text-sm text-muted-foreground">
          {blastRadius === null ? (
            <T>The agent found nothing outside this change that it could affect.</T>
          ) : (
            <T>
              What the changed code uses, and what uses it and may be affected. Pick one to see
              where they meet.
            </T>
          )}
        </p>
      </div>
      {blastRadius === null ? null : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
            <ul className="flex flex-wrap gap-4">
              <li className="flex items-center gap-1.5">
                <span aria-hidden className="w-6 border-t border-current" />
                <T>Line cited in the code</T>
              </li>
              <li className="flex items-center gap-1.5">
                <span aria-hidden className="w-6 border-t border-dashed border-current" />
                <T>Inferred by the agent</T>
              </li>
            </ul>
            <Button size="xs" variant="outline" onClick={() => setShowAll(!showAll)}>
              {showAll ? gt`Show one at a time` : gt`Expand all`}
            </Button>
          </div>
          <GuideMap
            map={blastRadiusMap(blastRadius, resolve)}
            label={gt`Blast radius map`}
            showAll={showAll}
            {...actions}
          />
        </>
      )}
    </article>
  );
}
