// Rules for the full-screen photo viewer (components/PhotoViewer.tsx), kept
// apart from the DOM so they can be tested.

/** How far, as a share of the screen's width, a sideways drag must go to turn the photo. */
export const SWIPE_SHARE = 0.18;
/** A short drag still turns the photo when it is this fast (px per ms): a flick. */
export const FLICK_SPEED = 0.5;

/**
 * Which way a finished drag turns the photo: +1 = next, -1 = previous, 0 = stay.
 * Only a mostly sideways drag counts, so a vertical brush never flips photos.
 */
export function swipeStep(dx: number, dy: number, ms: number, width: number): -1 | 0 | 1 {
  if (Math.abs(dx) <= Math.abs(dy)) return 0;
  const far = Math.abs(dx) >= width * SWIPE_SHARE;
  const fast = ms > 0 && Math.abs(dx) / ms >= FLICK_SPEED && Math.abs(dx) >= 30;
  if (!far && !fast) return 0;
  // Dragging LEFT brings the next photo in from the right, as on an iPhone.
  return dx < 0 ? 1 : -1;
}

/** The photo after a step, stopping at the ends rather than wrapping round. */
export function stepIndex(index: number, step: number, count: number): number {
  return Math.min(Math.max(index + step, 0), Math.max(count - 1, 0));
}

/**
 * How far the photo follows the finger. Past either end it follows at a
 * third, so the strip shows there is nothing more without feeling stuck.
 */
export function dragOffset(dx: number, index: number, count: number): number {
  const pastStart = index === 0 && dx > 0;
  const pastEnd = index === count - 1 && dx < 0;
  return pastStart || pastEnd ? dx / 3 : dx;
}
