import type {
  PullRequestReviewGuide,
  PullRequestReviewGuideBlastRadius,
  PullRequestReviewGuideStop,
} from "@t3tools/contracts/pullRequestReviewGuide";
import type { GuideView } from "@t3tools/client-runtime/review-guide-map";
import { stopFilePaths } from "@t3tools/client-runtime/review-guide-tour";
import { part, plural, T, useGT, useMessages } from "gt-react";
import { ChevronRightIcon, EyeIcon, MessageCircleQuestionIcon } from "lucide-react";
import type { ReactNode } from "react";

import { GuideProse } from "./GuideProse";
import { GUIDE_VIEW_LABELS } from "./GuideRail";
import { ATTENTION_LABELS } from "./attentionLabels";

export function GuideOverview({
  guide,
  onOpenView,
  onAsk,
}: {
  guide: PullRequestReviewGuide;
  onOpenView: (view: GuideView) => void;
  onAsk: ((stop: number, question: string) => void) | null;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const { stops, architecture, blastRadius } = guide;
  const fileCount = new Set(stops.flatMap(stopFilePaths)).size;
  const countRole = (role: PullRequestReviewGuideBlastRadius["nodes"][number]["role"]) =>
    blastRadius?.nodes.filter((node) => node.role === role).length ?? 0;
  const newParts =
    architecture?.components.filter((component) => component.status === "added").length ?? 0;
  const changedParts =
    architecture?.components.filter((component) => component.status === "changed").length ?? 0;
  const stopsWithAttention = stops.flatMap((stop, index) =>
    stop.attention === null ? [] : [{ index, title: stop.title, attention: stop.attention }],
  );
  const questions = stops.flatMap((stop, index) =>
    stop.questions.map((question) => ({ index, question })),
  );

  const renderStop = (stop: PullRequestReviewGuideStop, index: number) => (
    <OverviewRow
      key={index}
      icon={
        <span className="flex h-lh w-3.5 shrink-0 items-center justify-center text-muted-foreground tabular-nums">
          {index + 1}
        </span>
      }
      onClick={() => onOpenView(index)}
    >
      <span dir="auto">{stop.title}</span>
      {stop.why === undefined ? null : (
        <span dir="auto" className="text-xs text-muted-foreground">
          <GuideProse text={stop.why} plain />
        </span>
      )}
    </OverviewRow>
  );

  return (
    <article className="flex min-w-0 max-w-[60rem] flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold text-foreground">
          <T>What changed</T>
        </h2>
        <div className="text-sm text-muted-foreground">
          <GuideProse text={guide.overview ?? ""} />
        </div>
      </div>

      <div className="grid gap-2 @min-[36rem]/guide:grid-cols-3">
        <OverviewCard
          title={gt`Reading order`}
          detail={gt`${plural(
            { count: stops.length },
            {
              one: part`${{ count: stops.length }} stop`,
              other: part`${{ count: stops.length }} stops`,
            },
          )}, ${plural(
            { fileCount },
            { one: part`${{ fileCount }} file`, other: part`${{ fileCount }} files` },
          )}`}
          onClick={() => onOpenView(0)}
        />
        {blastRadius === undefined ? null : (
          <OverviewCard
            title={resolve(GUIDE_VIEW_LABELS["blast-radius"].label)}
            detail={
              blastRadius === null
                ? gt`Nothing outside this change`
                : gt`${{ dependents: countRole("dependent") }} may be affected, ${{ dependencies: countRole("dependency") }} used`
            }
            onClick={() => onOpenView("blast-radius")}
          />
        )}
        {architecture === undefined ? null : (
          <OverviewCard
            title={resolve(GUIDE_VIEW_LABELS.architecture.label)}
            detail={
              architecture === null
                ? gt`No parts added or rewired`
                : gt`${{ newParts }} new, ${{ changedParts }} changed`
            }
            onClick={() => onOpenView("architecture")}
          />
        )}
      </div>

      {stopsWithAttention.length > 0 ? (
        <OverviewSection title={gt`Look closely`}>
          {stopsWithAttention.map(({ index, title, attention }) => (
            <OverviewRow
              key={index}
              icon={<EyeIcon aria-hidden className="size-3.5 h-lh shrink-0 text-warning" />}
              onClick={() => onOpenView(index)}
            >
              <span className="font-medium">{resolve(ATTENTION_LABELS[attention.kind])}</span>
              <span className="text-muted-foreground">
                <GuideProse text={attention.note} plain />
              </span>
              <span dir="auto" className="text-xs text-muted-foreground">
                {gt`Stop ${{ number: index + 1 }}: ${{ title }}`}
              </span>
            </OverviewRow>
          ))}
        </OverviewSection>
      ) : null}

      <OverviewSection title={gt`Reading order`}>{stops.map(renderStop)}</OverviewSection>

      {questions.length > 0 ? (
        <OverviewSection title={gt`Questions to consider`}>
          {questions.map(({ index, question }) => (
            <OverviewRow
              key={`${index}:${question}`}
              icon={
                <MessageCircleQuestionIcon
                  aria-hidden
                  className="size-3.5 h-lh shrink-0 text-muted-foreground"
                />
              }
              onClick={() => (onAsk === null ? onOpenView(index) : onAsk(index, question))}
            >
              {onAsk === null ? null : <span className="sr-only">{gt`Ask an agent: `}</span>}
              <span dir="auto">
                <GuideProse text={question} plain />
              </span>
            </OverviewRow>
          ))}
        </OverviewSection>
      ) : null}
    </article>
  );
}

function OverviewCard({
  title,
  detail,
  onClick,
}: {
  title: string;
  detail: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-border/60 px-3 py-2 text-left outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm font-medium text-foreground">{title}</span>
        <span className="text-xs text-muted-foreground tabular-nums">{detail}</span>
      </span>
      <ChevronRightIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
    </button>
  );
}

function OverviewSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      <div className="flex flex-col overflow-hidden rounded-lg border border-border/60">
        {children}
      </div>
    </section>
  );
}

function OverviewRow({
  icon,
  onClick,
  children,
}: {
  icon: ReactNode;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full min-w-0 items-start gap-2 border-border/60 px-3 py-2 text-left text-sm text-foreground outline-none not-first:border-t hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      {icon}
      <span className="flex min-w-0 flex-col gap-0.5">{children}</span>
    </button>
  );
}
