import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PullRequestRef } from "@t3tools/contracts/pullRequest";
import type { PullRequestReviewGuideResult } from "@t3tools/contracts/pullRequestReviewGuide";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { useAtomValue } from "@effect/atom-react";
import { useMessages, msg } from "gt-react";
import { useState } from "react";

import { pullRequestEnvironment } from "~/state/pullRequests";
import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";

import { toastManager } from "../../ui/toast";
import { readableFailure } from "../pullRequestDetail.logic";
import { guideRunKey, useGuideRunStore } from "./guideRunStore";

export function useStartReviewGuide() {
  const m = useMessages();
  const generate = useAtomCommand(pullRequestEnvironment.generateReviewGuide, {
    reportFailure: false,
  });
  return async ({
    environmentId,
    reference,
    title,
    data,
  }: {
    environmentId: EnvironmentId;
    reference: PullRequestRef;
    title: string | null;
    data: PullRequestReviewGuideResult | null;
  }) => {
    useGuideRunStore.getState().watch({
      environmentId,
      reference,
      title,
      previousGuideAt: data?.guide?.generatedAt ?? null,
      previousFailedAt: data?.run?._tag === "Failed" ? data.run.failedAt : null,
      since: Date.now(),
    });
    const result = await generate({ environmentId, input: reference });
    if (result._tag === "Success") return;
    useGuideRunStore.getState().settle(guideRunKey(environmentId, reference));
    toastManager.add({
      type: "error",
      title: m(msg("Could not start Lighthouse")),
      description: readableFailure(
        squashAtomCommandFailure(result),
        m(msg("Check the Lighthouse model in Settings → Source control & issues.")),
      ),
    });
  };
}

export function useReviewGuideWriter({
  environmentId,
  reference,
  title,
}: {
  environmentId: EnvironmentId;
  reference: PullRequestRef;
  title: string | null;
}) {
  const start = useStartReviewGuide();
  const query = useEnvironmentQuery(
    pullRequestEnvironment.reviewGuide({ environmentId, input: reference }),
  );
  const canWrite = useAtomValue(
    pullRequestEnvironment.generateReviewGuide.permissionAtom(environmentId),
  );
  const [starting, setStarting] = useState(false);
  const data = query.data;
  // A failed read keeps the last good answer, whose Running run can no longer be confirmed.
  const running = starting || (query.error === null && data?.run?._tag === "Running");

  // A run reported by the server is watched where its answer lands (state/pullRequests.ts).
  const write = async () => {
    if (running) return;
    setStarting(true);
    await start({ environmentId, reference, title, data });
    setStarting(false);
  };

  return { query, data, running, canWrite, write };
}
