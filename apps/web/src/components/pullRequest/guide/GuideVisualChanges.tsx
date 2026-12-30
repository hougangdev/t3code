import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  PullRequestReviewGuide,
  PullRequestReviewGuideVisualChanges,
  PullRequestVisualCheck,
  PullRequestVisualCheckSide,
} from "@t3tools/contracts/pullRequestReviewGuide";
import {
  firstStopShowing,
  type VisualChangesState,
} from "@t3tools/client-runtime/review-guide-map";
import { reviewedPaths } from "@t3tools/client-runtime/review-guide-tour";
import { part, plural, T, useGT } from "gt-react";
import { CameraIcon, TriangleAlertIcon } from "lucide-react";

import { useAssetUrlState } from "~/assets/assetUrls";
import { cn } from "~/lib/utils";

import { Alert, AlertAction, AlertDescription } from "../../ui/alert";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { AskAgentButton, OpenLayerButton } from "./GuideButtons";
import { type GuideCardQuestion, GuideStatusBadge } from "./GuideMap";
import { GuideProse } from "./GuideProse";

const WIDEST_SIDE_BY_SIDE_PICTURE = 560;
const LARGEST_PICTURE_SCALE = 1.5;

type VisualChange = PullRequestVisualCheck["changes"][number];
type Picture = Extract<PullRequestVisualCheckSide, { _tag: "Picture" }>;

export function GuideVisualChanges({
  environmentId,
  guide,
  state,
  onOpenStop,
  onAsk,
  onAskForPictures,
}: {
  environmentId: EnvironmentId;
  guide: PullRequestReviewGuide;
  state: VisualChangesState;
  onOpenStop: (stopIndex: number) => void;
  onAsk: ((question: GuideCardQuestion) => void) | null;
  onAskForPictures: (() => void) | null;
}) {
  const gt = useGT();
  if (state._tag !== "Checked" && state._tag !== "NotChecked") return null;
  const check = state._tag === "Checked" ? state.check : null;
  const changes = check?.changes ?? [];
  const comparedCount = check?.compared.length ?? 0;
  const { placesWithoutPicture } = state;
  const files = reviewedPaths(guide);
  const filesBehind = files.filter((file) =>
    changes.some(({ paths }) => paths.includes(file)),
  ).length;
  const picturesButton = (label: string) =>
    onAskForPictures === null ? null : (
      <Button size="xs" variant="outline" onClick={onAskForPictures}>
        <CameraIcon aria-hidden />
        {label}
      </Button>
    );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
      <article className="mx-auto flex max-w-[60rem] flex-col gap-8 p-4 @min-[56rem]/guide:p-6">
        <header className="flex flex-col items-start gap-2">
          <h2 className="text-base font-semibold text-foreground">
            {check === null
              ? gt`Not checked yet`
              : changes.length === 0
                ? gt`${plural(
                    { count: comparedCount },
                    {
                      one: part`No difference in the ${{ count: comparedCount }} place compared`,
                      other: part`No difference in the ${{ count: comparedCount }} places compared`,
                    },
                  )}`
                : gt`${plural(
                    { count: changes.length },
                    {
                      one: part`${{ count: changes.length }} change people can see`,
                      other: part`${{ count: changes.length }} changes people can see`,
                    },
                  )}`}
          </h2>
          <p className="text-sm text-muted-foreground">
            {check === null
              ? gt`No pictures were taken, so nobody has looked at the result. These are the places Lighthouse expects to look different.`
              : changes.length === 0
                ? gt`Places that were not opened may still look different.`
                : gt`Found by comparing before and after. Files behind these changes: ${{ filesBehind }} of ${{ total: files.length }}.`}
          </p>
          {check === null ? picturesButton(gt`Ask an agent for pictures`) : null}
          {state._tag === "Checked" && state.stale ? (
            <Alert variant="warning">
              <TriangleAlertIcon />
              <AlertDescription>
                <T>These pictures are from before the latest push.</T>
              </AlertDescription>
              <AlertAction>{picturesButton(gt`Ask for new pictures`)}</AlertAction>
            </Alert>
          ) : null}
        </header>

        {changes.map((change, index) => (
          <VisualChangeSection
            // oxlint-disable-next-line react/no-array-index-key -- changes keep their order for the life of a check
            key={index}
            environmentId={environmentId}
            change={change}
            stopIndex={firstStopShowing(guide.stops, change.paths)}
            onOpenStop={onOpenStop}
            onAsk={onAsk}
          />
        ))}

        {placesWithoutPicture.length === 0 ? null : (
          <section className="flex flex-col gap-2">
            {check === null ? null : (
              <>
                <h3 className="text-sm font-medium text-foreground">
                  <T>Expected to change, no picture</T>
                </h3>
                <p className="text-xs text-muted-foreground">
                  <T>
                    Lighthouse read these in the code. The check did not picture a difference there.
                  </T>
                </p>
              </>
            )}
            <ul className="flex flex-col divide-y divide-border/60 rounded-lg border border-border/60">
              {placesWithoutPicture.map((place) => (
                <PlaceRow
                  key={place.id}
                  place={place}
                  stopIndex={firstStopShowing(guide.stops, place.paths)}
                  onOpenStop={onOpenStop}
                />
              ))}
            </ul>
          </section>
        )}

        {check === null ? null : (
          <>
            <NameList title={gt`Not opened`} names={check.notOpened} />
            <NameList title={gt`Compared`} names={check.compared} />
          </>
        )}
      </article>
    </div>
  );
}

function VisualChangeSection({
  environmentId,
  change,
  stopIndex,
  onOpenStop,
  onAsk,
}: {
  environmentId: EnvironmentId;
  change: VisualChange;
  stopIndex: number | null;
  onOpenStop: (stopIndex: number) => void;
  onAsk: ((question: GuideCardQuestion) => void) | null;
}) {
  const gt = useGT();
  const { title, before, after, alsoOn } = change;
  const sideBySide = [before, after].every(
    (side) => side?._tag !== "Picture" || side.width <= WIDEST_SIDE_BY_SIDE_PICTURE,
  );
  return (
    <section className="flex flex-col gap-3">
      <h3 dir="auto" className="text-sm font-medium text-foreground">
        {title}
      </h3>
      <div className={cn("grid gap-3", sideBySide && "@min-[52rem]/guide:grid-cols-2")}>
        <ChangeSide
          environmentId={environmentId}
          title={title}
          side={before}
          label={gt({ context: "picture taken before a change" })`Before`}
          missing={gt`This did not exist before.`}
          barClassName="bg-muted text-muted-foreground"
          changedLineClassName="bg-destructive/12"
        />
        <ChangeSide
          environmentId={environmentId}
          title={title}
          side={after}
          label={gt({ context: "picture taken after a change" })`After`}
          missing={gt`This is no longer there.`}
          barClassName="bg-success/15 text-success-foreground"
          changedLineClassName="bg-success/12"
        />
      </div>
      {alsoOn.length === 0 ? null : (
        <p dir="auto" className="text-xs text-muted-foreground">
          {gt`Same change in: ${{ places: alsoOn.join(", ") }}`}
        </p>
      )}
      <div className="flex flex-wrap gap-1.5">
        {stopIndex === null ? null : (
          <OpenLayerButton stopIndex={stopIndex} onClick={() => onOpenStop(stopIndex)} />
        )}
        {onAsk === null ? null : (
          <AskAgentButton
            onClick={() =>
              onAsk({
                name: title,
                summary: [
                  `Before: ${before?.note ?? "did not exist"}`,
                  `After: ${after?.note ?? "removed"}`,
                  `Files: ${change.paths.join(", ")}`,
                ].join("\n"),
                citations: [],
              })
            }
          />
        )}
      </div>
    </section>
  );
}

function ChangeSide({
  environmentId,
  title,
  side,
  label,
  missing,
  barClassName,
  changedLineClassName,
}: {
  environmentId: EnvironmentId;
  title: string;
  side: PullRequestVisualCheckSide | null;
  label: string;
  missing: string;
  barClassName: string;
  changedLineClassName: string;
}) {
  return (
    <figure className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border/60">
      <figcaption
        className={cn("flex min-w-0 items-baseline gap-2 px-3 py-1.5 text-xs", barClassName)}
      >
        <span className="font-semibold">{label}</span>
        {side === null ? null : (
          <span dir="auto" className="min-w-0">
            {side.note}
          </span>
        )}
      </figcaption>
      {side === null ? (
        <p className="flex min-h-24 flex-1 items-center justify-center p-4 text-xs text-muted-foreground">
          {missing}
        </p>
      ) : side._tag === "Picture" ? (
        <SidePicture
          environmentId={environmentId}
          picture={side}
          alt={`${title}. ${label}: ${side.note}`}
        />
      ) : (
        <pre className="scrollbar-gutter-both flex-1 overflow-x-auto bg-background py-2 font-mono text-xs">
          <code className="block w-max min-w-full">
            {side.lines.map((line, index) => (
              <span
                // oxlint-disable-next-line react/no-array-index-key -- lines have no identity besides position
                key={index}
                className={cn(
                  "block px-3",
                  index >= side.changedFrom && index < side.changedTo && changedLineClassName,
                )}
              >
                {line === "" ? " " : line}
              </span>
            ))}
          </code>
        </pre>
      )}
    </figure>
  );
}

const percent = (length: number, of: number) => `${(length / of) * 100}%`;

function SidePicture({
  environmentId,
  picture,
  alt,
}: {
  environmentId: EnvironmentId;
  picture: Picture;
  alt: string;
}) {
  const { attachmentId, width, height, box } = picture;
  const url = useAssetUrlState(environmentId, { _tag: "attachment", attachmentId });
  if (url._tag === "Failure") {
    return (
      <p className="flex min-h-24 flex-1 items-center justify-center p-4 text-xs text-muted-foreground">
        <T>The picture could not be loaded.</T>
      </p>
    );
  }
  return (
    <div className="flex flex-1 items-center justify-center bg-background">
      <div
        className="relative w-full"
        style={{ aspectRatio: `${width} / ${height}`, maxWidth: width * LARGEST_PICTURE_SCALE }}
      >
        {url._tag === "Success" ? (
          <img
            src={url.url}
            alt={alt}
            loading="lazy"
            decoding="async"
            className="absolute inset-0 size-full"
          />
        ) : null}
        {box === null ? null : (
          <span
            aria-hidden
            data-testid="visual-change-box"
            className="pointer-events-none absolute rounded-sm border-2 border-destructive"
            style={{
              left: percent(box.x, width),
              top: percent(box.y, height),
              width: percent(box.width, width),
              height: percent(box.height, height),
            }}
          />
        )}
      </div>
    </div>
  );
}

function PlaceRow({
  place,
  stopIndex,
  onOpenStop,
}: {
  place: PullRequestReviewGuideVisualChanges["places"][number];
  stopIndex: number | null;
  onOpenStop: (stopIndex: number) => void;
}) {
  const { name, kind, status, summary, howToOpen } = place;
  return (
    <li className="flex flex-col items-start gap-1.5 p-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <span dir="auto" className="text-sm font-medium text-foreground">
          <GuideProse text={name} plain />
        </span>
        {kind.trim() === "" ? null : <Badge variant="secondary">{kind}</Badge>}
        <GuideStatusBadge status={status} />
      </div>
      <GuideProse text={summary} className="text-sm text-muted-foreground" />
      {howToOpen.trim() === "" ? null : (
        <div className="flex items-baseline gap-1.5 text-sm text-muted-foreground">
          <span className="shrink-0">
            <T>Where:</T>
          </span>
          <GuideProse text={howToOpen} />
        </div>
      )}
      {stopIndex === null ? null : (
        <OpenLayerButton stopIndex={stopIndex} onClick={() => onOpenStop(stopIndex)} />
      )}
    </li>
  );
}

function NameList({ title, names }: { title: string; names: ReadonlyArray<string> }) {
  if (names.length === 0) return null;
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-sm font-medium text-foreground">{title}</h3>
      <ul className="list-disc ps-5 text-xs text-muted-foreground">
        {names.map((name) => (
          <li key={name} dir="auto">
            {name}
          </li>
        ))}
      </ul>
    </section>
  );
}
