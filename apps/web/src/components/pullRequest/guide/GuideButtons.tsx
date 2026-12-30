import { T, Var } from "gt-react";
import { ArrowRightIcon, MessageCircleQuestionIcon } from "lucide-react";

import { Button } from "../../ui/button";

export function AskAgentButton({ onClick }: { onClick: () => void }) {
  return (
    <Button size="xs" variant="outline" onClick={onClick}>
      <MessageCircleQuestionIcon aria-hidden />
      <T>Ask an agent</T>
    </Button>
  );
}

export function OpenLayerButton({
  stopIndex,
  onClick,
}: {
  stopIndex: number;
  onClick: () => void;
}) {
  return (
    <Button size="xs" variant="outline" onClick={onClick}>
      <ArrowRightIcon aria-hidden />
      <T>
        Open in layer <Var>{stopIndex + 1}</Var>
      </T>
    </Button>
  );
}
