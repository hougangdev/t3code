import type { GuideMapBox } from "@t3tools/client-runtime/review-guide-map";
import { useGT } from "gt-react";
import { MaximizeIcon, RotateCcwIcon, ZoomInIcon, ZoomOutIcon } from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";

import { observeResize } from "~/lib/observeResize";
import { isPressMove } from "~/lib/pressPointer";
import { cn } from "~/lib/utils";

import { Button } from "../../ui/button";
import {
  fitViewport,
  insetsBesideDetails,
  revealBox,
  startingViewport,
  zoomViewport,
  type CanvasInsets,
  type CanvasSize,
  type CanvasViewport,
} from "./GuideCanvas.logic";

const DRAG_THRESHOLD = 4;
const ZOOM_STEP = 1.25;
const WHEEL_ZOOM_RATE = 0.01;

interface CanvasDrag {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly x: number;
  readonly y: number;
  readonly viewport: CanvasViewport;
  moved: boolean;
}

type RevealCard = (card: GuideMapBox, connected: ReadonlyArray<GuideMapBox>) => void;

export function GuideCanvas({
  label,
  bounds,
  focus,
  insets,
  onBackgroundClick,
  renderOverlay,
  children,
}: {
  label: string;
  bounds: GuideMapBox;
  focus: GuideMapBox | undefined;
  insets: CanvasInsets;
  onBackgroundClick: () => void;
  renderOverlay: (reveal: RevealCard) => ReactNode;
  children: (reveal: RevealCard) => ReactNode;
}) {
  const gt = useGT();
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState<CanvasSize | null>(null);
  const [moved, setMoved] = useState<CanvasViewport | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<CanvasDrag | null>(null);
  const starting = size === null ? null : startingViewport(size, bounds, insets, focus);
  const viewport = moved ?? starting;
  const move = (change: (current: CanvasViewport) => CanvasViewport) => {
    if (starting !== null) setMoved((current) => change(current ?? starting));
  };
  const reveal: RevealCard = (card, connected) => {
    if (size === null) return;
    move((current) => revealBox(current, size, card, connected, insetsBesideDetails(size, insets)));
  };
  const content = children(reveal);

  const onWheel = useEffectEvent((event: WheelEvent) => {
    if (element === null) return;
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      const edge = element.getBoundingClientRect();
      const at = { x: event.clientX - edge.left, y: event.clientY - edge.top };
      const factor = Math.exp(-event.deltaY * WHEEL_ZOOM_RATE);
      move((current) => zoomViewport(current, factor, at));
      return;
    }
    const [deltaX, deltaY] =
      event.shiftKey && event.deltaX === 0 ? [event.deltaY, 0] : [event.deltaX, event.deltaY];
    move((current) => ({ ...current, x: current.x - deltaX, y: current.y - deltaY }));
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- React attaches wheel passively, and the canvas must stop the page from scrolling
  useEffect(() => {
    if (element === null) return;
    const listener = (event: WheelEvent) => onWheel(event);
    element.addEventListener("wheel", listener, { passive: false });
    return () => element.removeEventListener("wheel", listener);
  }, [element]);

  const zoomBy = (factor: number) => {
    if (size === null) return;
    const middle = { x: size.width / 2, y: size.height / 2 };
    move((current) => zoomViewport(current, factor, middle));
  };
  const endDrag = () => {
    setDragging(false);
    if (dragRef.current?.moved !== true) dragRef.current = null;
  };
  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || viewport === null) return;
    dragRef.current = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      x: event.clientX,
      y: event.clientY,
      viewport,
      moved: false,
    };
  };
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    const start = dragRef.current;
    if (start === null || !isPressMove(start, event)) return;
    if (event.buttons === 0) {
      endDrag();
      return;
    }
    const deltaX = event.clientX - start.x;
    const deltaY = event.clientY - start.y;
    if (!start.moved) {
      if (Math.hypot(deltaX, deltaY) < DRAG_THRESHOLD) return;
      start.moved = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDragging(true);
    }
    setMoved({ ...start.viewport, x: start.viewport.x + deltaX, y: start.viewport.y + deltaY });
  };
  return (
    <div
      role="group"
      aria-label={label}
      data-guide-canvas
      className="@container/canvas relative min-h-0 flex-1 overflow-clip"
    >
      <div
        ref={(node) => {
          setElement(node);
          if (node === null) return;
          return observeResize(node, ([entry]) => {
            if (entry !== undefined) {
              setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
            }
          });
        }}
        className={cn(
          "absolute inset-0 touch-none select-none",
          dragging ? "cursor-grabbing" : "cursor-grab",
        )}
        onPointerDown={startDrag}
        onPointerMove={drag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={(event) => {
          if (dragRef.current === null) return;
          dragRef.current = null;
          if (event.detail === 0) return;
          event.stopPropagation();
          event.preventDefault();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) onBackgroundClick();
        }}
      >
        {viewport === null || size === null ? null : (
          <div
            className="pointer-events-none absolute top-0 left-0 origin-top-left"
            style={{
              transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})`,
            }}
          >
            {content}
          </div>
        )}
      </div>
      {renderOverlay(reveal)}
      <div
        role="group"
        aria-label={gt`Zoom`}
        className="absolute bottom-3 left-3 flex gap-0.5 rounded-lg border border-border bg-popover p-1 shadow-xs"
      >
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt`Zoom out`}
          onClick={() => zoomBy(1 / ZOOM_STEP)}
        >
          <ZoomOutIcon aria-hidden />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt`Zoom in`}
          onClick={() => zoomBy(ZOOM_STEP)}
        >
          <ZoomInIcon aria-hidden />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt`Fit the whole map`}
          onClick={() => setMoved(size === null ? null : fitViewport(size, bounds, insets))}
        >
          <MaximizeIcon aria-hidden />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt`Reset the view`}
          onClick={() => setMoved(null)}
        >
          <RotateCcwIcon aria-hidden />
        </Button>
      </div>
    </div>
  );
}
