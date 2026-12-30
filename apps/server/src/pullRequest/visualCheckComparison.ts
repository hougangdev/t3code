import type { PullRequestPictureBox } from "@t3tools/contracts/pullRequestReviewGuide";
import { PNG } from "pngjs";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_HEADER_BYTES = 33;
const PNG_INTERLACE_BYTE = 28;
const MAX_PICTURE_PIXELS = 24_000_000;
const SAME_COLOR_TOLERANCE = 16;
const BOX_PADDING = 6;
const MIN_CROP_WIDTH = 480;
const MIN_CROP_HEIGHT = 240;
const MIN_CROP_MARGIN = 48;
const TEXT_CONTEXT_LINES = 5;

interface Band {
  readonly start: number;
  readonly beforeEnd: number;
  readonly afterEnd: number;
}

function changedBand(
  beforeLength: number,
  afterLength: number,
  same: (beforeIndex: number, afterIndex: number) => boolean,
): Band | null {
  const shorter = Math.min(beforeLength, afterLength);
  let start = 0;
  while (start < shorter && same(start, start)) start++;
  if (start === beforeLength && start === afterLength) return null;
  let sameAtEnd = 0;
  while (
    sameAtEnd < shorter - start &&
    same(beforeLength - 1 - sameAtEnd, afterLength - 1 - sameAtEnd)
  ) {
    sameAtEnd++;
  }
  return { start, beforeEnd: beforeLength - sameAtEnd, afterEnd: afterLength - sameAtEnd };
}

export function compareText(before: ReadonlyArray<string>, after: ReadonlyArray<string>) {
  const band = changedBand(
    before.length,
    after.length,
    (beforeIndex, afterIndex) => before[beforeIndex] === after[afterIndex],
  );
  if (band === null) return null;
  const from = Math.max(0, band.start - TEXT_CONTEXT_LINES);
  const excerpt = (lines: ReadonlyArray<string>, end: number) => ({
    lines: lines.slice(from, end + TEXT_CONTEXT_LINES),
    changedFrom: band.start - from,
    changedTo: end - from,
  });
  return { before: excerpt(before, band.beforeEnd), after: excerpt(after, band.afterEnd) };
}

export function readPicture(bytes: Uint8Array): PNG {
  const file = Buffer.from(bytes);
  if (file.length < PNG_HEADER_BYTES || !file.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error("it is not a PNG");
  }
  const pixels = file.readUInt32BE(16) * file.readUInt32BE(20);
  if (pixels > MAX_PICTURE_PIXELS) {
    throw new Error(`it has more than ${MAX_PICTURE_PIXELS / 1_000_000} million pixels`);
  }
  if (file[PNG_INTERLACE_BYTE] !== 0) throw new Error("it is an interlaced PNG");
  return PNG.sync.read(file);
}

const encoded = (picture: PNG) => PNG.sync.write(picture, { filterType: 1 });

const pixelAt = (picture: PNG, x: number, y: number) => (y * picture.width + x) * 4;

function samePixel(before: PNG, beforeAt: number, after: PNG, afterAt: number) {
  for (let channel = 0; channel < 4; channel++) {
    const difference = before.data[beforeAt + channel]! - after.data[afterAt + channel]!;
    if (Math.abs(difference) > SAME_COLOR_TOLERANCE) return false;
  }
  return true;
}

function sameRow(before: PNG, beforeY: number, after: PNG, afterY: number) {
  for (let x = 0; x < before.width; x++) {
    if (!samePixel(before, pixelAt(before, x, beforeY), after, pixelAt(after, x, afterY))) {
      return false;
    }
  }
  return true;
}

export function comparePictures(
  before: PNG,
  after: PNG,
): {
  readonly before: PullRequestPictureBox | null;
  readonly after: PullRequestPictureBox | null;
} | null {
  if (before.width !== after.width) return { before: null, after: null };
  const band = changedBand(before.height, after.height, (beforeY, afterY) =>
    sameRow(before, beforeY, after, afterY),
  );
  if (band === null) return null;
  let left = 0;
  let right = before.width;
  if (band.beforeEnd === band.afterEnd) {
    left = before.width;
    right = 0;
    for (let y = band.start; y < band.beforeEnd; y++) {
      for (let x = 0; x < before.width; x++) {
        const at = pixelAt(before, x, y);
        if (samePixel(before, at, after, at)) continue;
        left = Math.min(left, x);
        right = Math.max(right, x + 1);
      }
    }
  }
  const boxTo = (end: number): PullRequestPictureBox | null =>
    end === band.start
      ? null
      : { x: left, y: band.start, width: right - left, height: end - band.start };
  return { before: boxTo(band.beforeEnd), after: boxTo(band.afterEnd) };
}

function clampBox(box: PullRequestPictureBox, picture: PNG): PullRequestPictureBox {
  const x = Math.min(box.x, picture.width - 1);
  const y = Math.min(box.y, picture.height - 1);
  return {
    x,
    y,
    width: Math.min(box.width, picture.width - x),
    height: Math.min(box.height, picture.height - y),
  };
}

function cropped(picture: PNG, area: PullRequestPictureBox): PNG {
  const crop = new PNG({ width: area.width, height: area.height });
  PNG.bitblt(picture, crop, area.x, area.y, area.width, area.height, 0, 0);
  return crop;
}

export function showsSameThing(
  before: { readonly picture: PNG; readonly box: PullRequestPictureBox },
  after: { readonly picture: PNG; readonly box: PullRequestPictureBox },
) {
  const [beforeCrop, afterCrop] = [before, after].map(({ picture, box }) =>
    cropped(picture, clampBox(box, picture)),
  ) as [PNG, PNG];
  return comparePictures(beforeCrop, afterCrop) === null;
}

const span = (start: number, length: number, wanted: number, limit: number) => {
  const size = Math.min(limit, Math.max(length, wanted));
  const from = Math.round(start + length / 2 - size / 2);
  return { from: Math.max(0, Math.min(from, limit - size)), size };
};

export function cropAround(
  picture: PNG,
  marked: PullRequestPictureBox | null,
  anchor: PullRequestPictureBox | null,
) {
  if (anchor === null) {
    return {
      png: encoded(picture),
      width: picture.width,
      height: picture.height,
      box: null,
    };
  }
  const target = clampBox(anchor, picture);
  const margin = Math.max(MIN_CROP_MARGIN, Math.round(picture.width * 0.04));
  const across = span(
    target.x,
    target.width,
    Math.max(MIN_CROP_WIDTH, target.width + margin * 2),
    picture.width,
  );
  const down = span(
    target.y,
    target.height,
    Math.max(MIN_CROP_HEIGHT, target.height + margin * 2),
    picture.height,
  );
  const crop = cropped(picture, {
    x: across.from,
    y: down.from,
    width: across.size,
    height: down.size,
  });
  const box = marked && clampBox(marked, picture);
  const left = box === null ? 0 : Math.max(0, box.x - across.from - BOX_PADDING);
  const top = box === null ? 0 : Math.max(0, box.y - down.from - BOX_PADDING);
  return {
    png: encoded(crop),
    width: crop.width,
    height: crop.height,
    box: box && {
      x: left,
      y: top,
      width: Math.min(crop.width, box.x - across.from + box.width + BOX_PADDING) - left,
      height: Math.min(crop.height, box.y - down.from + box.height + BOX_PADDING) - top,
    },
  };
}
