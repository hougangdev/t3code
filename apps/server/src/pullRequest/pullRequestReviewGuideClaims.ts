import type { PullRequestReviewGuideChangeStatus } from "@t3tools/contracts/pullRequestReviewGuide";
import type {
  ReviewGuideClaims,
  ReviewGuideClaimVerdict,
  ReviewGuideGenerationResult,
} from "@t3tools/provider-core/server/textGeneration";

import { linksBetween, uniqueById } from "./pullRequestReviewGuideNormalize.ts";

type GuideAnswer = Partial<ReviewGuideGenerationResult>;
type FileReview = NonNullable<ReviewGuideGenerationResult["fileReviews"]>[number];

const MAX_CLAIMS_PER_AGENT = 24;

const fileId = (path: string) => `file:${path}`;
const signalId = (path: string, kind: string) => `signal:${kind}:${path}`;
const itemId = (id: string) => `part:${id}`;
const connectionId = (link: { readonly from: string; readonly to: string }, index: number) =>
  `connection:${index}:${link.from}>${link.to}`;

interface Connection {
  readonly from: string;
  readonly to: string;
  readonly label: string;
  readonly status?: PullRequestReviewGuideChangeStatus;
}

function connectionClaims(
  links: ReadonlyArray<Connection>,
  items: ReadonlyArray<{ readonly id: string; readonly name: string }>,
) {
  const nameOf = new Map(items.map(({ id, name }) => [id, name]));
  return links.map((link, index) => [
    connectionId(link, index),
    { ...link, from: nameOf.get(link.from) ?? link.from, to: nameOf.get(link.to) ?? link.to },
  ]);
}

export function claimsIn({
  fileReviews,
  blastRadius,
  architecture,
  visualChanges,
}: GuideAnswer): ReviewGuideClaims {
  return Object.fromEntries([
    ...(fileReviews ?? []).flatMap(({ path, change, signals }) => [
      [fileId(path), { path, change }],
      ...signals.map(({ kind, note }) => [signalId(path, kind), { path, signal: kind, note }]),
    ]),
    ...uniqueById(blastRadius?.nodes ?? []).map(({ id, ...node }) => [itemId(id), node]),
    ...connectionClaims(blastRadius?.links ?? [], blastRadius?.nodes ?? []),
    ...uniqueById(architecture?.components ?? [])
      .filter(({ status }) => status !== "unchanged")
      .map(({ id, systemId: _, ...component }) => [itemId(id), component]),
    ...connectionClaims(architecture?.links ?? [], architecture?.components ?? []),
    ...uniqueById(visualChanges?.places ?? []).map(({ id, ...place }) => [itemId(id), place]),
  ]);
}

export function splitClaims(claims: ReviewGuideClaims): ReadonlyArray<ReviewGuideClaims> {
  const entries = Object.entries(claims);
  const agents = Math.ceil(entries.length / MAX_CLAIMS_PER_AGENT);
  const size = Math.ceil(entries.length / agents);
  return Array.from({ length: agents }, (_, index) =>
    Object.fromEntries(entries.slice(index * size, (index + 1) * size)),
  );
}

export function withoutWrongClaims(
  answer: GuideAnswer,
  verdicts: ReadonlyArray<ReviewGuideClaimVerdict>,
): GuideAnswer {
  const wrong = new Map(
    verdicts.filter(({ verdict }) => verdict === "wrong").map((verdict) => [verdict.id, verdict]),
  );
  const signalsNotApplying = new Set(
    verdicts.filter(({ signalApplies }) => signalApplies === false).map(({ id }) => id),
  );
  const correctedStatus = (id: string, status: PullRequestReviewGuideChangeStatus | undefined) =>
    status === undefined ? undefined : (wrong.get(id)?.status ?? status);
  const correctedText = (
    id: string,
    text: string,
    status?: PullRequestReviewGuideChangeStatus,
  ): string | null => {
    const verdict = wrong.get(id);
    if (verdict === undefined) return text;
    return verdict.correction?.trim() || (correctedStatus(id, status) === status ? null : text);
  };
  const correctFile = (review: FileReview): FileReview => ({
    ...review,
    change: correctedText(fileId(review.path), review.change) ?? "",
    signals: review.signals.flatMap((signal) => {
      const id = signalId(review.path, signal.kind);
      if (signalsNotApplying.has(id)) return [];
      const note = correctedText(id, signal.note);
      return note === null ? [] : [{ ...signal, note }];
    }),
  });
  const withStatus = <Item extends { readonly status?: PullRequestReviewGuideChangeStatus }>(
    id: string,
    item: Item,
  ): Item => {
    const status = correctedStatus(id, item.status);
    return status === undefined ? item : { ...item, status };
  };
  const correctItems = <
    Item extends {
      readonly id: string;
      readonly summary: string;
      readonly status?: PullRequestReviewGuideChangeStatus;
    },
    Link extends Connection,
  >(
    items: ReadonlyArray<Item>,
    links: ReadonlyArray<Link>,
    isChanged: (item: Item) => boolean,
  ) => {
    const kept = items.flatMap((item) => {
      const id = itemId(item.id);
      const summary = correctedText(id, item.summary, item.status);
      return summary === null ? [] : [withStatus(id, { ...item, summary })];
    });
    const keptLinks = linksBetween(
      links.flatMap((link, index) => {
        const id = connectionId(link, index);
        const corrected = withStatus(id, link);
        return wrong.has(id) && corrected.status === link.status ? [] : [corrected];
      }),
      kept,
    );
    const linkedIn = (among: ReadonlyArray<Connection>) =>
      new Set(among.flatMap(({ from, to }) => [from, to]));
    const linkedBefore = linkedIn(linksBetween(links, items));
    const linkedAfter = linkedIn(keptLinks);
    return {
      items: kept.filter(
        (item) => isChanged(item) || !linkedBefore.has(item.id) || linkedAfter.has(item.id),
      ),
      links: keptLinks,
    };
  };
  const { fileReviews, blastRadius, architecture, visualChanges } = answer;
  const correctedBlastRadius =
    blastRadius &&
    correctItems(blastRadius.nodes, blastRadius.links, ({ role }) =>
      ["added", "changed", "removed"].includes(role),
    );
  const correctedArchitecture =
    architecture &&
    correctItems(
      architecture.components,
      architecture.links,
      ({ status }) => status !== "unchanged",
    );
  const correctedPlaces = visualChanges && correctItems(visualChanges.places, [], () => true).items;
  return {
    ...answer,
    ...(fileReviews && { fileReviews: fileReviews.map(correctFile) }),
    ...(correctedBlastRadius && {
      blastRadius: { nodes: correctedBlastRadius.items, links: correctedBlastRadius.links },
    }),
    ...(architecture &&
      correctedArchitecture && {
        architecture: {
          ...architecture,
          components: correctedArchitecture.items,
          links: correctedArchitecture.links,
        },
      }),
    ...(visualChanges &&
      correctedPlaces && {
        visualChanges: {
          reason:
            correctedPlaces.length === 0 && visualChanges.places.length > 0
              ? "The places first thought to change look the same as before."
              : visualChanges.reason,
          places: correctedPlaces,
        },
      }),
  };
}
