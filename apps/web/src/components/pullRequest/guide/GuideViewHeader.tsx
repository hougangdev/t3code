import type { GuideView } from "@t3tools/client-runtime/review-guide-map";
import { T, useGT, useMessages, Var } from "gt-react";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  Columns2Icon,
  PanelLeftIcon,
  PanelRightIcon,
  Rows3Icon,
} from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";

import { RelativeTime } from "../../RelativeTime";
import { Button } from "../../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../../ui/collapsible";
import { Kbd } from "../../ui/kbd";
import { Toggle, ToggleGroup } from "../../ui/toggle-group";
import { GUIDE_VIEW_LABELS } from "./GuideRail";
import { useGuideRunStore } from "./guideRunStore";

export function GuideViewHeader({
  view,
  stopCount,
  canStepBack,
  canStepOn,
  onStep,
  generatedAt,
  runAgain,
  menuOpen,
  onMenuOpenChange,
  rail,
  railShown,
  onShowRail,
  contextOpen,
  onContextOpenChange,
}: {
  view: GuideView;
  stopCount: number;
  canStepBack: boolean;
  canStepOn: boolean;
  onStep: (delta: 1 | -1) => void;
  generatedAt: string;
  runAgain: ReactNode;
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  rail: ReactNode;
  railShown: boolean;
  onShowRail: () => void;
  contextOpen: boolean;
  onContextOpenChange: (open: boolean) => void;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const diffLayout = useGuideRunStore((state) => state.diffLayout);
  const setDiffLayout = useGuideRunStore((state) => state.setDiffLayout);
  const viewLabel =
    typeof view === "number" ? (
      <T>
        Layer <Var>{view + 1}</Var> of <Var>{stopCount}</Var>
      </T>
    ) : (
      resolve(GUIDE_VIEW_LABELS[view].label)
    );
  return (
    <div className="border-b border-border/60 bg-background">
      <Collapsible open={menuOpen} onOpenChange={onMenuOpenChange}>
        <header className="flex items-center gap-2 px-3 py-2">
          {railShown ? null : (
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Show layers and files`}
              className="@max-[56rem]/guide:hidden"
              onClick={onShowRail}
            >
              <PanelLeftIcon aria-hidden />
            </Button>
          )}
          <p className="text-xs text-muted-foreground tabular-nums @max-[56rem]/guide:hidden">
            {viewLabel}
          </p>
          <CollapsibleTrigger
            render={
              <Button size="xs" variant="ghost-muted" className="@min-[56rem]/guide:hidden" />
            }
          >
            <span className="tabular-nums">{viewLabel}</span>
            <ChevronDownIcon aria-hidden className={cn(menuOpen && "rotate-180")} />
          </CollapsibleTrigger>
          <div className="ml-auto flex items-center gap-1">
            <span className="mr-1 text-xs text-muted-foreground @max-[36rem]/guide:hidden">
              <RelativeTime timestamp={generatedAt} />
            </span>
            {runAgain}
            {typeof view === "number" ? (
              <ToggleGroup
                aria-label={gt`Diff layout`}
                className="mx-1 @max-[56rem]/guide:hidden"
                value={[diffLayout]}
                onValueChange={([next]) => {
                  if (next === "stacked" || next === "split") setDiffLayout(next);
                }}
              >
                <Toggle aria-label={gt`Stacked diff view`} value="stacked">
                  <Rows3Icon className="size-3.5" />
                </Toggle>
                <Toggle aria-label={gt`Split diff view`} value="split">
                  <Columns2Icon className="size-3.5" />
                </Toggle>
              </ToggleGroup>
            ) : null}
            <Button
              size="icon-xs"
              variant="outline"
              aria-label={gt`Previous layer`}
              disabled={!canStepBack}
              onClick={() => onStep(-1)}
            >
              <ChevronUpIcon aria-hidden />
            </Button>
            <Button
              size="icon-xs"
              variant="outline"
              aria-label={gt`Next layer`}
              disabled={!canStepOn}
              onClick={() => onStep(1)}
            >
              <ChevronDownIcon aria-hidden />
            </Button>
            <span aria-hidden className="ml-1 flex items-center gap-0.5 @max-[30rem]/guide:hidden">
              <Kbd>J</Kbd>
              <Kbd>K</Kbd>
            </span>
            {typeof view === "number" ? (
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={contextOpen ? gt`Hide layer context` : gt`Show layer context`}
                aria-pressed={contextOpen}
                onClick={() => onContextOpenChange(!contextOpen)}
              >
                <PanelRightIcon aria-hidden />
              </Button>
            ) : null}
          </div>
        </header>
        <CollapsiblePanel className="@min-[56rem]/guide:hidden">
          <div className="max-h-[50vh] overflow-y-auto border-t border-border/60 p-3">{rail}</div>
        </CollapsiblePanel>
      </Collapsible>
    </div>
  );
}
