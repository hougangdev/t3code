import { expect, it } from "vite-plus/test";

import { fitViewport, revealBox, startingViewport, zoomViewport } from "./GuideCanvas.logic";

const size = { width: 1000, height: 600 };
const insets = { top: 100, right: 0, bottom: 0, left: 0 };

it("centres a small map below the panel without blowing it up", () => {
  expect(fitViewport(size, { x: 0, y: 0, width: 200, height: 100 }, insets)).toEqual({
    x: 385,
    y: 292.5,
    scale: 1.15,
  });
});

it("opens a map too large to read whole at the changed part", () => {
  const bounds = { x: 0, y: 0, width: 10_000, height: 1000 };
  const changed = { x: 8000, y: 400, width: 200, height: 100 };
  const start = startingViewport(size, bounds, insets, changed);
  expect(start.scale).toBe(0.55);
  expect(start.x + (changed.x + changed.width / 2) * start.scale).toBeCloseTo(500);
});

it("keeps the point under the pointer in place while zooming", () => {
  const before = { x: 50, y: 20, scale: 1 };
  const after = zoomViewport(before, 2, { x: 250, y: 120 });
  expect(after).toEqual({ x: -150, y: -80, scale: 2 });
});

it("moves only as far as needed to bring a part into view", () => {
  const viewport = { x: 0, y: 0, scale: 1 };
  const inView = { x: 300, y: 200, width: 100, height: 100 };
  expect(revealBox(viewport, size, inView, insets)).toEqual(viewport);
  const below = { x: 300, y: 700, width: 100, height: 100 };
  expect(revealBox(viewport, size, below, insets)).toEqual({ x: 0, y: -200, scale: 1 });
});
