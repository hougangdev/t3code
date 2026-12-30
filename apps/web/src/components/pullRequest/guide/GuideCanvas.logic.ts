import type { GuideMapBox } from "@t3tools/client-runtime/review-guide-map";

export interface CanvasViewport {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

export interface CanvasSize {
  readonly width: number;
  readonly height: number;
}

export interface CanvasInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

const MIN_SCALE = 0.15;
const MAX_SCALE = 2.5;
const MAX_FIT_SCALE = 1.15;
const MIN_STARTING_SCALE = 0.7;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

function centeredOn(
  size: CanvasSize,
  box: GuideMapBox,
  insets: CanvasInsets,
  scale: number,
): CanvasViewport {
  const width = size.width - insets.left - insets.right;
  const height = size.height - insets.top - insets.bottom;
  return {
    x: insets.left + width / 2 - (box.x + box.width / 2) * scale,
    y: insets.top + height / 2 - (box.y + box.height / 2) * scale,
    scale,
  };
}

export function fitViewport(
  size: CanvasSize,
  bounds: GuideMapBox,
  insets: CanvasInsets,
): CanvasViewport {
  const width = Math.max(size.width - insets.left - insets.right, 1);
  const height = Math.max(size.height - insets.top - insets.bottom, 1);
  const scale = clamp(
    Math.min(width / Math.max(bounds.width, 1), height / Math.max(bounds.height, 1)),
    MIN_SCALE,
    MAX_FIT_SCALE,
  );
  return centeredOn(size, bounds, insets, scale);
}

export function startingViewport(
  size: CanvasSize,
  bounds: GuideMapBox,
  insets: CanvasInsets,
  focus: GuideMapBox | undefined,
): CanvasViewport {
  const fitted = fitViewport(size, bounds, insets);
  if (focus === undefined || fitted.scale >= MIN_STARTING_SCALE) return fitted;
  const scale = MIN_STARTING_SCALE;
  const { x, y } = centeredOn(size, focus, insets, scale);
  return {
    x: withoutEmptyEdge(
      x,
      bounds.x * scale,
      bounds.width * scale,
      insets.left,
      size.width - insets.right,
    ),
    y: withoutEmptyEdge(
      y,
      bounds.y * scale,
      bounds.height * scale,
      insets.top,
      size.height - insets.bottom,
    ),
    scale,
  };
}

function withoutEmptyEdge(
  offset: number,
  start: number,
  length: number,
  min: number,
  max: number,
): number {
  if (length <= max - min) return min + (max - min - length) / 2 - start;
  return clamp(offset, max - start - length, min - start);
}

export function zoomViewport(
  viewport: CanvasViewport,
  factor: number,
  at: { readonly x: number; readonly y: number },
): CanvasViewport {
  const scale = clamp(viewport.scale * factor, MIN_SCALE, MAX_SCALE);
  const ratio = scale / viewport.scale;
  return {
    x: at.x - (at.x - viewport.x) * ratio,
    y: at.y - (at.y - viewport.y) * ratio,
    scale,
  };
}

const DETAILS_WIDTH = 344;
const WIDE_CANVAS = 768;
const DETAILS_BOTTOM = 56;

export function insetsBesideDetails(size: CanvasSize, insets: CanvasInsets): CanvasInsets {
  return size.width >= WIDE_CANVAS
    ? { ...insets, right: DETAILS_WIDTH }
    : { ...insets, bottom: size.height / 2 + DETAILS_BOTTOM };
}

function boxAroundAll(boxes: ReadonlyArray<GuideMapBox>): GuideMapBox {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((box) => box.x + box.width)) - x,
    height: Math.max(...boxes.map((box) => box.y + box.height)) - y,
  };
}

function shiftInto(start: number, length: number, min: number, max: number): number {
  if (start < min) return min - start;
  if (start + length > max) return Math.max(max - (start + length), min - start);
  return 0;
}

export function revealBox(
  viewport: CanvasViewport,
  size: CanvasSize,
  card: GuideMapBox,
  connected: ReadonlyArray<GuideMapBox>,
  insets: CanvasInsets,
): CanvasViewport {
  const { x, y, scale } = viewport;
  const together = boxAroundAll([card, ...connected]);
  const box =
    together.width * scale <= size.width - insets.left - insets.right &&
    together.height * scale <= size.height - insets.top - insets.bottom
      ? together
      : card;
  return {
    x: x + shiftInto(x + box.x * scale, box.width * scale, insets.left, size.width - insets.right),
    y:
      y + shiftInto(y + box.y * scale, box.height * scale, insets.top, size.height - insets.bottom),
    scale,
  };
}
