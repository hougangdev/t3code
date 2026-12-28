import type { PullRequestReviewGuideArchitecture } from "@t3tools/contracts/pullRequestReviewGuide";
import { architectureMap, type ArchitectureView } from "@t3tools/client-runtime/review-guide-map";
import { msg, T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { ToggleGroup, ToggleGroupItem } from "../../ui/toggle-group";
import { GuideMap, type GuideMapActions } from "./GuideMap";
import { GUIDE_VIEW_LABELS } from "./GuideRail";

const ARCHITECTURE_VIEWS = [
  { value: "changes", label: msg("What changed") },
  { value: "before", label: msg({ context: "state before a pull request" })`Before` },
  { value: "after", label: msg({ context: "state after a pull request" })`After` },
] as const satisfies ReadonlyArray<{ value: ArchitectureView; label: unknown }>;

export function GuideArchitecture({
  architecture,
  ...actions
}: {
  architecture: PullRequestReviewGuideArchitecture | null;
} & GuideMapActions) {
  const gt = useGT();
  const resolve = useMessages();
  const [view, setView] = useState<ArchitectureView>("changes");

  return (
    <article className="flex min-w-0 flex-col gap-5">
      <div className="flex max-w-[60rem] flex-col gap-2">
        <h2 className="text-lg font-semibold text-foreground">
          {resolve(GUIDE_VIEW_LABELS.architecture.label)}
        </h2>
        <p className="text-sm text-muted-foreground">
          {architecture === null ? (
            <T>This change does not add, remove or rewire any part of the system.</T>
          ) : (
            <T>How the parts this change touches fit together. Pick one to see its connections.</T>
          )}
        </p>
      </div>
      {architecture === null ? null : (
        <>
          <ToggleGroup
            aria-label={gt`Architecture view`}
            value={[view]}
            onValueChange={([next]) => {
              if (next !== undefined) setView(next as ArchitectureView);
            }}
          >
            {ARCHITECTURE_VIEWS.map((option) => (
              <ToggleGroupItem key={option.value} value={option.value}>
                {resolve(option.label)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <GuideMap
            map={architectureMap(architecture, view)}
            label={gt`Architecture map`}
            {...actions}
          />
        </>
      )}
    </article>
  );
}
