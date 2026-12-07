/** A mounted chapter's position in the scroll content, in dp. */
export type ChapterSpan = { top: number; height: number };

/** The scroll offsets a chapter rests between: its top with a peek of the chapter above, down to its end with a peek of the chapter below. */
export type RestBand = { top: number; bottom: number };

export type FocusSpans = { prev?: ChapterSpan; active: ChapterSpan; next?: ChapterSpan };

export type FocusBands = { prev?: RestBand; active: RestBand; next?: RestBand };

export type FocusDirection = 'prev' | 'next';

/** The mounted chapters in scroll order, each with its span once laid out, and the list height left visible. */
export type FocusLayout = {
  chapters: { chapter: number; span?: ChapterSpan }[];
  viewportHeight: number;
};

/** The rest bands around the active chapter, and the mounted chapters on each side of it. */
export type FocusAround = { bands: FocusBands; neighbors: { prev?: number; next?: number } };

/** A scroll offset and when the list reached it, in ms. */
export type ScrollSample = { time: number; offset: number };

export type ReleasePlan =
  | { kind: 'momentum' }
  | { kind: 'settle'; offset: number }
  | { kind: 'commit'; direction: FocusDirection; offset: number };

export const ChapterFocus = {
  /** Share of the visible list the previous chapter peeks into above the active chapter's heading. */
  peekAboveFraction: 0.2,
  /** Share of the visible list the next chapter peeks into, so a chapter's last verse rests mid-screen. */
  peekBelowFraction: 0.3,
  /** How close to a rest edge a drag must start to count as starting from rest. */
  restSlop: 12,
  /** dp/ms. A release faster than this from a rest edge moves to the next chapter. */
  commitVelocity: 0.5,
  /** dp. A drag from a rest edge pulled this far past it moves to the neighbor on release, at any speed. */
  commitDistance: 96,
  /**
   * ms. A fling heading past an edge keeps its native speed until braking onto the edge would take
   * this long, then eases onto it, as YouVersion does. The ease starts at the fling's speed.
   */
  brakeTime: 180,
  /** Past the midpoint between two rest edges, a drag hands focus to the neighbor. */
  flipHysteresis: 24,
  /** ms. Scroll velocity is measured over this much of the recent scroll: about four frames at 60Hz. */
  velocityWindow: 64,
};

function restBand(span: ChapterSpan, viewportHeight: number, hasPrev: boolean, hasNext: boolean) {
  'worklet';
  const top = hasPrev ? span.top - viewportHeight * ChapterFocus.peekAboveFraction : -Infinity;
  const bottom = hasNext
    ? Math.max(top, span.top + span.height - viewportHeight * (1 - ChapterFocus.peekBelowFraction))
    : Infinity;
  return { top, bottom };
}

/**
 * `outer` says whether each neighbor has a chapter of its own beyond it, so a neighbor's band is
 * the one it rests in once it has focus.
 */
export function getFocusBands(
  spans: FocusSpans,
  viewportHeight: number,
  outer: { prev: boolean; next: boolean } = { prev: false, next: false },
): FocusBands {
  'worklet';
  return {
    prev: spans.prev && restBand(spans.prev, viewportHeight, outer.prev, true),
    active: restBand(spans.active, viewportHeight, spans.prev != null, spans.next != null),
    next: spans.next && restBand(spans.next, viewportHeight, true, outer.next),
  };
}

/** Rest bands for `chapter` and its mounted neighbors, once all of them are laid out. */
export function getFocusAround(layout: FocusLayout, chapter: number): FocusAround | null {
  'worklet';
  const { chapters, viewportHeight } = layout;
  const index = chapters.findIndex((item) => item.chapter === chapter);
  if (index === -1) return null;
  const prev = index > 0 ? chapters[index - 1] : undefined;
  const active = chapters[index];
  const next = chapters[index + 1];
  if (!active.span || (prev && !prev.span) || (next && !next.span)) return null;
  return {
    bands: getFocusBands(
      { prev: prev?.span, active: active.span, next: next?.span },
      viewportHeight,
      { prev: index > 1, next: index < chapters.length - 2 },
    ),
    neighbors: { prev: prev?.chapter, next: next?.chapter },
  };
}

/** The neighbor a drag at `offset` has pulled focus to, if any. */
export function getDragFocus(offset: number, bands: FocusBands): FocusDirection | null {
  'worklet';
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
  'worklet';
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

/** Adds `sample` and drops the samples that fell out of the velocity window. */
export function addScrollSample(samples: ScrollSample[], sample: ScrollSample): ScrollSample[] {
  'worklet';
  const kept = samples.filter((item) => sample.time - item.time <= ChapterFocus.velocityWindow);
  kept.push(sample);
  return kept;
}

/**
 * Scroll velocity in dp/ms over the samples, positive toward the next chapter. Measured from the
 * offsets because the velocity a platform reports at release can be zero after a fast flick.
 */
export function getScrollVelocity(samples: ScrollSample[]): number {
  'worklet';
  if (samples.length < 2) return 0;
  const first = samples[0];
  const last = samples[samples.length - 1];
  const elapsed = last.time - first.time;
  return elapsed > 0 ? (last.offset - first.offset) / elapsed : 0;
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

/**
 * What the list does when the finger lifts, and again on each frame of the fling that follows:
 * keep the fling, ease to a rest edge, or move on a chapter.
 */
export function planRelease({
  offset,
  velocity,
  bands,
  dragStartOffset,
  platform,
}: ReleaseInput): ReleasePlan {
  'worklet';
  const { prev, active, next } = bands;
  const startedAt = (edge: number) =>
    dragStartOffset != null && Math.abs(dragStartOffset - edge) <= ChapterFocus.restSlop;

  const pulledPast = (distance: number, speed: number) =>
    speed > ChapterFocus.commitVelocity || (speed >= 0 && distance >= ChapterFocus.commitDistance);

  if (
    next &&
    startedAt(active.bottom) &&
    offset > active.bottom &&
    pulledPast(offset - active.bottom, velocity)
  ) {
    return { kind: 'commit', direction: 'next', offset: next.top };
  }
  if (
    prev &&
    startedAt(active.top) &&
    offset < active.top &&
    pulledPast(active.top - offset, -velocity)
  ) {
    return { kind: 'commit', direction: 'prev', offset: prev.bottom };
  }

  // Offsets land on whole pixels, so a list at rest on an edge can sit up to a pixel past it.
  const rest = Math.min(Math.max(offset, active.top), active.bottom);
  if (Math.abs(rest - offset) >= 1) return { kind: 'settle', offset: rest };

  // An ease-out-cubic over `brakeTime` that starts at `speed` covers speed × brakeTime / 3.
  const speed = Math.abs(velocity);
  const brakeDistance = (speed * ChapterFocus.brakeTime) / 3;
  const stop = rest + Math.sign(velocity) * getFlingDistance(speed, platform);
  if (stop > active.bottom && active.bottom - rest <= brakeDistance) {
    return { kind: 'settle', offset: active.bottom };
  }
  if (stop < active.top && rest - active.top <= brakeDistance) {
    return { kind: 'settle', offset: active.top };
  }
  return { kind: 'momentum' };
}
