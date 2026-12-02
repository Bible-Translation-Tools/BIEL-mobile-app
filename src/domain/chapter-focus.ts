/** A mounted chapter's position in the scroll content, in dp. */
export type ChapterSpan = { top: number; height: number };

/** The scroll offsets a chapter rests between: its top with a peek of the chapter above, down to its end with a peek of the chapter below. */
export type RestBand = { top: number; bottom: number };

export type FocusSpans = { prev?: ChapterSpan; active: ChapterSpan; next?: ChapterSpan };

export type FocusBands = { prev?: RestBand; active: RestBand; next?: RestBand };

export type FocusDirection = 'prev' | 'next';

export type ReleasePlan =
  | { kind: 'momentum' }
  | { kind: 'settle'; offset: number }
  | { kind: 'commit'; direction: FocusDirection; offset: number };

export const ChapterFocus = {
  peekAbove: 72,
  peekBelow: 128,
  /** How close to a rest edge a drag must start to count as starting from rest. */
  restSlop: 12,
  /** dp/ms. A release faster than this from a rest edge moves to the next chapter. */
  commitVelocity: 0.5,
  /** Past the midpoint between two rest edges, a drag hands focus to the neighbor. */
  flipHysteresis: 24,
};

function restBand(span: ChapterSpan, viewportHeight: number, hasPrev: boolean, hasNext: boolean) {
  const top = hasPrev ? span.top - ChapterFocus.peekAbove : -Infinity;
  const bottom = hasNext
    ? Math.max(top, span.top + span.height + ChapterFocus.peekBelow - viewportHeight)
    : Infinity;
  return { top, bottom };
}

export function getFocusBands(spans: FocusSpans, viewportHeight: number): FocusBands {
  return {
    prev: spans.prev && restBand(spans.prev, viewportHeight, false, true),
    active: restBand(spans.active, viewportHeight, spans.prev != null, spans.next != null),
    next: spans.next && restBand(spans.next, viewportHeight, true, false),
  };
}

/** The neighbor a drag at `offset` has pulled focus to, if any. */
export function getDragFocus(offset: number, bands: FocusBands): FocusDirection | null {
  const { prev, active, next } = bands;
  if (next && offset > (active.bottom + next.top) / 2 + ChapterFocus.flipHysteresis) return 'next';
  if (prev && offset < (prev.bottom + active.top) / 2 - ChapterFocus.flipHysteresis) return 'prev';
  return null;
}

const ANDROID_DECELERATION_RATE = Math.log(0.78) / Math.log(0.9);
const ANDROID_INFLEXION = 0.35;
const ANDROID_FRICTION = 0.015;
// OverScroller's physical coefficient (gravity × inches-per-meter × ppi × 0.84), with ppi in dp.
const ANDROID_PHYSICAL_COEFF = 9.80665 * 39.37 * 160 * 0.84;
const ANDROID_MAX_SPEED = 8;
const IOS_DECELERATION_RATE = 0.998;

/** How far a fling released at `speed` (dp/ms) travels before it stops, per platform physics. */
export function getFlingDistance(speed: number, platform: 'android' | 'ios'): number {
  if (speed <= 0) return 0;
  if (platform === 'ios') return (speed * IOS_DECELERATION_RATE) / (1 - IOS_DECELERATION_RATE);

  const velocity = Math.min(speed, ANDROID_MAX_SPEED) * 1000;
  const deceleration = Math.log(
    (ANDROID_INFLEXION * velocity) / (ANDROID_FRICTION * ANDROID_PHYSICAL_COEFF),
  );
  return (
    ANDROID_FRICTION *
    ANDROID_PHYSICAL_COEFF *
    Math.exp((ANDROID_DECELERATION_RATE / (ANDROID_DECELERATION_RATE - 1)) * deceleration)
  );
}

type ReleaseInput = {
  offset: number;
  /** dp/ms, positive toward the next chapter. */
  velocity: number;
  bands: FocusBands;
  /** Where the drag started, or null when focus already moved during the drag. */
  dragStartOffset: number | null;
  platform: 'android' | 'ios';
};

/** What the list does when the finger lifts: keep the fling, ease to a rest edge, or move on a chapter. */
export function planRelease({
  offset,
  velocity,
  bands,
  dragStartOffset,
  platform,
}: ReleaseInput): ReleasePlan {
  const { prev, active, next } = bands;
  const startedAt = (edge: number) =>
    dragStartOffset != null && Math.abs(dragStartOffset - edge) <= ChapterFocus.restSlop;

  if (
    next &&
    startedAt(active.bottom) &&
    offset > active.bottom &&
    velocity > ChapterFocus.commitVelocity
  ) {
    return { kind: 'commit', direction: 'next', offset: next.top };
  }
  if (
    prev &&
    startedAt(active.top) &&
    offset < active.top &&
    velocity < -ChapterFocus.commitVelocity
  ) {
    return { kind: 'commit', direction: 'prev', offset: prev.bottom };
  }

  const rest = Math.min(Math.max(offset, active.top), active.bottom);
  if (rest !== offset) return { kind: 'settle', offset: rest };

  const stop = offset + Math.sign(velocity) * getFlingDistance(Math.abs(velocity), platform);
  if (stop > active.bottom) return { kind: 'settle', offset: active.bottom };
  if (stop < active.top) return { kind: 'settle', offset: active.top };
  return { kind: 'momentum' };
}
