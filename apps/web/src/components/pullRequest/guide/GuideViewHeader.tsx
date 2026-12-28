import type { GuideView } from "@t3tools/client-runtime/review-guide-map";
import { T, useGT, useMessages, Var } from "gt-react";
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";

import { RelativeTime } from "../../RelativeTime";
import { Button } from "../../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../../ui/collapsible";
import { Kbd } from "../../ui/kbd";
import { GUIDE_VIEW_LABELS } from "./GuideRail";

export function GuideViewHeader({
  view,
  stopCount,
  canStepBack,
  canStepOn,
  onStep,
  generatedAt,
  runAgain,
  railOpen,
  onRailOpenChange,
  rail,
}: {
  view: GuideView;
  stopCount: number;
  canStepBack: boolean;
  canStepOn: boolean;
  onStep: (delta: 1 | -1) => void;
  generatedAt: string;
  runAgain: ReactNode;
  railOpen: boolean;
  onRailOpenChange: (open: boolean) => void;
  rail: ReactNode;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const viewLabel =
    typeof view === "number" ? (
      <T>
        Stop <Var>{view + 1}</Var> of <Var>{stopCount}</Var>
      </T>
    ) : (
      resolve(GUIDE_VIEW_LABELS[view].label)
    );
  return (
    <Collapsible open={railOpen} onOpenChange={onRailOpenChange}>
      <header className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground tabular-nums @max-[56rem]/guide:hidden">
          {viewLabel}
        </p>
        <CollapsibleTrigger
          render={<Button size="xs" variant="ghost-muted" className="@min-[56rem]/guide:hidden" />}
        >
          <span className="tabular-nums">{viewLabel}</span>
          <ChevronDownIcon aria-hidden className={cn(railOpen && "rotate-180")} />
        </CollapsibleTrigger>
        <div className="flex items-center gap-1">
          <span className="mr-1 text-xs text-muted-foreground @max-[36rem]/guide:hidden">
            <RelativeTime timestamp={generatedAt} />
          </span>
          {runAgain}
          <Button
            size="icon-xs"
            variant="outline"
            aria-label={gt`Previous stop`}
            disabled={!canStepBack}
            onClick={() => onStep(-1)}
          >
            <ChevronUpIcon aria-hidden />
          </Button>
          <Button
            size="icon-xs"
            variant="outline"
            aria-label={gt`Next stop`}
            disabled={!canStepOn}
            onClick={() => onStep(1)}
          >
            <ChevronDownIcon aria-hidden />
          </Button>
          <span aria-hidden className="ml-1 flex items-center gap-0.5 @max-[30rem]/guide:hidden">
            <Kbd>J</Kbd>
            <Kbd>K</Kbd>
          </span>
        </div>
      </header>
      <CollapsiblePanel className="@min-[56rem]/guide:hidden">
        <div className="pt-3">{rail}</div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
