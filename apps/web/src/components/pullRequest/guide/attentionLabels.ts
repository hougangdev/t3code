import type { PullRequestReviewGuideAttention } from "@t3tools/contracts/pullRequestReviewGuide";
import { msg } from "gt-react";

export const ATTENTION_LABELS = {
  tradeoff: msg("A tradeoff to weigh"),
  contract: msg("A contract to check"),
  product: msg("A product call"),
  risk: msg("A risk to judge"),
  accessibility: msg("An accessibility call"),
} as const satisfies Record<PullRequestReviewGuideAttention["kind"], string>;
