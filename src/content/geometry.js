/**
 * Pure geometry helpers for the floating panel (unit-tested).
 * A geometry is {left, top, width, height} in CSS pixels, viewport-relative.
 */
export const MIN_WIDTH = 340;
export const MIN_HEIGHT = 400;
export const MARGIN = 8;
export const LAUNCHER_SIZE = 48;
export const DEFAULT_LAUNCHER_BOTTOM = 24;

const clamp = (value, lo, hi) => Math.min(Math.max(value, lo), Math.max(lo, hi));
const isNum = value => typeof value === 'number' && Number.isFinite(value);

export function isGeometry(g) {
  return Boolean(g) && isNum(g.left) && isNum(g.top) && isNum(g.width) && isNum(g.height);
}

/** Keep the whole panel on screen, shrinking it only if the viewport is too small. */
export function clampGeometry(g, vw, vh) {
  const maxW = Math.max(160, vw - MARGIN * 2);
  const maxH = Math.max(160, vh - MARGIN * 2);
  const width = Math.round(clamp(g.width, Math.min(MIN_WIDTH, maxW), maxW));
  const height = Math.round(clamp(g.height, Math.min(MIN_HEIGHT, maxH), maxH));
  const left = Math.round(clamp(g.left, MARGIN, vw - MARGIN - width));
  const top = Math.round(clamp(g.top, MARGIN, vh - MARGIN - height));
  return { left, top, width, height };
}

/** Bottom-right, just above the launcher button. */
export function defaultGeometry(vw, vh) {
  const width = Math.min(460, vw - 32);
  const height = Math.min(700, vh - 110);
  return clampGeometry({ left: vw - 20 - width, top: vh - 88 - height, width, height }, vw, vh);
}

export function moveGeometry(start, dx, dy, vw, vh) {
  return clampGeometry({ ...start, left: start.left + dx, top: start.top + dy }, vw, vh);
}

/**
 * Resize by dragging an edge or corner (`dir` is one of n s e w ne nw se sw).
 * The opposite edge stays put; the panel stops growing at the viewport edge
 * instead of sliding.
 */
export function resizeGeometry(start, dir, dx, dy, vw, vh) {
  let { left, top, width, height } = start;
  const right = left + width;
  const bottom = top + height;
  const minW = Math.min(MIN_WIDTH, vw - MARGIN * 2);
  const minH = Math.min(MIN_HEIGHT, vh - MARGIN * 2);
  if (dir.includes('e')) width = clamp(width + dx, minW, vw - MARGIN - left);
  if (dir.includes('s')) height = clamp(height + dy, minH, vh - MARGIN - top);
  if (dir.includes('w')) {
    left = clamp(left + dx, MARGIN, right - minW);
    width = right - left;
  }
  if (dir.includes('n')) {
    top = clamp(top + dy, MARGIN, bottom - minH);
    height = bottom - top;
  }
  return clampGeometry({ left, top, width, height }, vw, vh);
}

/** Launcher distance from the bottom edge, kept fully on screen. */
export function clampLauncherBottom(bottom, vh) {
  const value = isNum(bottom) ? bottom : DEFAULT_LAUNCHER_BOTTOM;
  return Math.round(clamp(value, MARGIN, vh - LAUNCHER_SIZE - MARGIN));
}
