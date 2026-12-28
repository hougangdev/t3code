import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { reviewGuideState } from "@t3tools/client-runtime/review-guide-tour";
import { msg, useMessages } from "gt-react";

import { useEnvironmentSettings } from "~/hooks/useSettings";
import { pullRequestSurface, useRightPanelStore, withPullRequestUrlHost } from "~/rightPanelStore";
import { pullRequestEnvironment } from "~/state/pullRequests";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";

import { toastManager } from "../../ui/toast";
import type { threadPullRequestPanelTarget } from "../pullRequestDetail.logic";
import { useStartReviewGuide } from "./useReviewGuideWriter";

export function useLighthouseCommand({
  environmentId,
  threadRef,
  pullRequest,
}: {
  environmentId: EnvironmentId;
  threadRef: ScopedThreadRef | null;
  pullRequest: ReturnType<typeof threadPullRequestPanelTarget>;
}): (() => Promise<void>) | undefined {
  const m = useMessages();
  const enabled = useEnvironmentSettings(environmentId, (settings) => settings.reviewGuidesEnabled);
  const canWrite = useAtomValue(
    pullRequestEnvironment.generateReviewGuide.permissionAtom(environmentId),
  );
  const readGuide = useAtomQueryRunner(pullRequestEnvironment.reviewGuide, {
    refresh: true,
    reportFailure: false,
  });
  const start = useStartReviewGuide();
  if (!enabled || !canWrite) return undefined;

  return async () => {
    if (threadRef === null || pullRequest === null) {
      toastManager.add({
        type: "info",
        title: m(msg("No pull request on this thread")),
        description: m(
          msg("Open one from Pull requests and choose Run Lighthouse, or link one to this thread."),
        ),
      });
      return;
    }
    const target = withPullRequestUrlHost(pullRequest);
    useRightPanelStore.getState().openPullRequest(threadRef, { ...target, detailTab: "guide" });
    const { projectId, host, repository, number } = pullRequestSurface(target);
    const reference = {
      projectId: projectId as ProjectId,
      ...(host ? { host } : {}),
      repository,
      number,
    };
    const read = await readGuide({ environmentId, input: reference });
    if (read._tag === "Failure") return;
    const { guide, running, stale } = reviewGuideState(read.value);
    if (running || (guide !== null && !stale)) return;
    await start({ environmentId, reference, title: null, data: read.value });
  };
}
