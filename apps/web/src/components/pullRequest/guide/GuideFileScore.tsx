import { scoreImportance, type FileImportance } from "@t3tools/client-runtime/review-guide-files";
import { msg, useGT, useMessages } from "gt-react";

import { Badge } from "../../ui/badge";

export const IMPORTANCE_STYLES = {
  close: {
    label: msg("Read closely"),
    variant: "error",
    treeColor: "var(--destructive-foreground)",
    barColor: "bg-destructive",
  },
  read: {
    label: msg({ context: "files in a review worth reading" })`Read`,
    variant: "warning",
    treeColor: "var(--warning-foreground)",
    barColor: "bg-warning",
  },
  skim: {
    label: msg({ context: "files in a review that need only a quick look" })`Skim`,
    variant: "secondary",
    treeColor: "var(--muted-foreground)",
    barColor: "bg-muted",
  },
} as const satisfies Record<FileImportance, unknown>;

export function GuideFileScore({ score, size }: { score: number; size?: "sm" }) {
  const gt = useGT();
  const resolve = useMessages();
  const { label, variant } = IMPORTANCE_STYLES[scoreImportance(score)];
  return (
    <Badge variant={variant} size={size ?? "default"}>
      <span className="sr-only">{gt`${{ importance: resolve(label) }}, score `}</span>
      <span className="tabular-nums">{score}</span>
    </Badge>
  );
}
