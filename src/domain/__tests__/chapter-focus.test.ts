import { describe, expect, it } from 'vitest';

import {
  addScrollSample,
  ChapterFocus,
  getDragFocus,
  getFlingDistance,
  getFocusAround,
  getFocusBands,
  getScrollVelocity,
  planRelease,
  type ScrollSample,
} from '@/domain/chapter-focus';

const VIEWPORT = 700;
const spans = {
  prev: { top: 16, height: 1500 },
  active: { top: 1540, height: 2000 },
  next: { top: 3564, height: 1800 },
};
const bands = getFocusBands(spans, VIEWPORT);
const { peekAboveFraction, peekBelowFraction } = ChapterFocus;

describe('getFocusBands', () => {
  it('rests the active chapter between a peek of the chapter above and a peek of the one below', () => {
    expect(bands.active).toEqual({
      top: 1540 - VIEWPORT * peekAboveFraction,
      bottom: 1540 + 2000 - VIEWPORT * (1 - peekBelowFraction),
    });
  });

  it('leaves an edge open when there is no chapter beyond it', () => {
    const only = getFocusBands({ active: spans.active }, VIEWPORT).active;
    expect(only).toEqual({ top: -Infinity, bottom: Infinity });
  });

  it('rests a chapter shorter than the viewport at its top', () => {
    const short = getFocusBands(
      { prev: spans.prev, active: { top: 1540, height: 200 }, next: { top: 1764, height: 900 } },
      VIEWPORT,
    ).active;
    expect(short.bottom).toBe(short.top);
  });
});

describe('getFocusAround', () => {
  const layout = {
    chapters: [
      { chapter: 2, span: spans.prev },
      { chapter: 3, span: spans.active },
      { chapter: 4, span: spans.next },
    ],
    viewportHeight: VIEWPORT,
  };

  it('gives the bands around a chapter and the chapters on each side', () => {
    expect(getFocusAround(layout, 3)).toEqual({ bands, neighbors: { prev: 2, next: 4 } });
  });

  it('waits until the chapters on each side are laid out', () => {
    const pending = { ...layout, chapters: [...layout.chapters.slice(0, 2), { chapter: 4 }] };
    expect(getFocusAround(pending, 3)).toBeNull();
  });

  it('leaves the far edge open for the last mounted chapter', () => {
    expect(getFocusAround(layout, 4)).toEqual({
      bands: getFocusBands({ prev: spans.active, active: spans.next }, VIEWPORT, {
        prev: true,
        next: false,
      }),
      neighbors: { prev: 3, next: undefined },
    });
  });

  it('has nothing for a chapter that is not mounted', () => {
    expect(getFocusAround(layout, 9)).toBeNull();
  });

  describe('around a chapter shorter than the viewport, like Psalm 117', () => {
    const psalms = {
      chapters: [
        { chapter: 115, span: { top: 16, height: 1200 } },
        { chapter: 116, span: { top: 1240, height: 1500 } },
        { chapter: 117, span: { top: 2764, height: 250 } },
        { chapter: 118, span: { top: 3038, height: 2500 } },
        { chapter: 119, span: { top: 5562, height: 9000 } },
      ],
      viewportHeight: VIEWPORT,
    };
    const short = getFocusAround(psalms, 117)!.bands.active;

    it('gives a neighbor the band it rests in once it has focus', () => {
      expect(getFocusAround(psalms, 118)!.bands.prev).toEqual(short);
      expect(getFocusAround(psalms, 116)!.bands.next).toEqual(short);
    });

    it('moves on to it at an offset the list can reach', () => {
      const from118 = getFocusAround(psalms, 118)!.bands;
      const plan = planRelease({
        offset: from118.active.top - 40,
        velocity: -2,
        bands: from118,
        dragStartOffset: from118.active.top,
        platform: 'android',
      });
      expect(plan).toEqual({ kind: 'commit', direction: 'prev', offset: short.top });
      expect(short.top).toBe(2764 - VIEWPORT * peekAboveFraction);
      expect(getDragFocus(short.top + 1, from118)).toBe('prev');
    });
  });
});

describe('getDragFocus', () => {
  const nextMidpoint = (bands.active.bottom + bands.next!.top) / 2;
  const prevMidpoint = (bands.prev!.bottom + bands.active.top) / 2;

  it('keeps focus for a short drag past the end', () => {
    expect(getDragFocus(bands.active.bottom + 110, bands)).toBeNull();
  });

  it('hands focus to the next chapter past the midpoint', () => {
    expect(getDragFocus(nextMidpoint + ChapterFocus.flipHysteresis + 1, bands)).toBe('next');
  });

  it('hands focus to the previous chapter past the midpoint above', () => {
    expect(getDragFocus(prevMidpoint - ChapterFocus.flipHysteresis - 1, bands)).toBe('prev');
  });

  it('does not flip straight back after handing focus over', () => {
    const offset = nextMidpoint + ChapterFocus.flipHysteresis + 1;
    const after = getFocusBands({ prev: spans.active, active: spans.next }, VIEWPORT);
    expect(getDragFocus(offset, after)).toBeNull();
  });
});

describe('getFlingDistance', () => {
  it('grows with speed', () => {
    expect(getFlingDistance(1, 'android')).toBeLessThan(getFlingDistance(4, 'android'));
  });

  it('is zero without speed', () => {
    expect(getFlingDistance(0, 'android')).toBe(0);
  });
});

describe('getScrollVelocity', () => {
  const track = (samples: ScrollSample[]) =>
    samples.reduce<ScrollSample[]>((kept, sample) => addScrollSample(kept, sample), []);

  it('measures the recent scroll speed in dp/ms', () => {
    const samples = track([0, 16, 32, 48].map((time) => ({ time, offset: 1000 + 5 * time })));
    expect(getScrollVelocity(samples)).toBe(5);
  });

  it('measures speed toward the previous chapter as negative', () => {
    const samples = track([0, 16, 32].map((time) => ({ time, offset: 1000 - 3 * time })));
    expect(getScrollVelocity(samples)).toBe(-3);
  });

  it('only counts the last velocity window', () => {
    const slow = [0, 16, 32].map((time) => ({ time, offset: time }));
    const fast = [200, 216, 232, 248].map((time) => ({ time, offset: 200 + 6 * (time - 200) }));
    expect(getScrollVelocity(track([...slow, ...fast]))).toBe(6);
  });

  it('is zero when the finger rested before lifting', () => {
    const moving = [0, 16, 32].map((time) => ({ time, offset: 4 * time }));
    const lift = { time: 32 + ChapterFocus.velocityWindow + 1, offset: 128 };
    expect(getScrollVelocity(track([...moving, lift]))).toBe(0);
  });
});

describe('planRelease', () => {
  const release = (overrides: Partial<Parameters<typeof planRelease>[0]>) =>
    planRelease({
      offset: 2000,
      velocity: 0,
      bands,
      dragStartOffset: 1800,
      platform: 'android',
      ...overrides,
    });

  it('lets a gentle fling inside the chapter run', () => {
    expect(release({ velocity: 0.3 })).toEqual({ kind: 'momentum' });
  });

  const brakeDistance = (speed: number) => (speed * ChapterFocus.brakeTime) / 3;

  it('keeps a hard fling at full speed while the end of the chapter is far off', () => {
    expect(release({ velocity: 6 })).toEqual({ kind: 'momentum' });
    expect(release({ velocity: -6 })).toEqual({ kind: 'momentum' });
  });

  it('brakes a hard fling onto the end of the chapter once it is a brake away', () => {
    const offset = bands.active.bottom - brakeDistance(6);
    expect(release({ offset, velocity: 6 })).toEqual({
      kind: 'settle',
      offset: bands.active.bottom,
    });
    expect(release({ offset: offset - 1, velocity: 6 })).toEqual({ kind: 'momentum' });
  });

  it('brakes a hard upward fling onto the top of the chapter once it is a brake away', () => {
    const offset = bands.active.top + brakeDistance(6);
    expect(release({ offset, velocity: -6 })).toEqual({ kind: 'settle', offset: bands.active.top });
  });

  it('springs a short pull past the end back to the end', () => {
    const plan = release({
      offset: bands.active.bottom + ChapterFocus.commitDistance - 1,
      dragStartOffset: bands.active.bottom,
      velocity: 0.1,
    });
    expect(plan).toEqual({ kind: 'settle', offset: bands.active.bottom });
  });

  it('moves on to the next chapter after a slow pull from the end past the commit distance', () => {
    const plan = release({
      offset: bands.active.bottom + ChapterFocus.commitDistance,
      dragStartOffset: bands.active.bottom,
      velocity: 0,
    });
    expect(plan).toEqual({ kind: 'commit', direction: 'next', offset: bands.next!.top });
  });

  it('moves back to the previous chapter after a slow pull from the top past the commit distance', () => {
    const plan = release({
      offset: bands.active.top - ChapterFocus.commitDistance,
      dragStartOffset: bands.active.top,
      velocity: 0,
    });
    expect(plan).toEqual({ kind: 'commit', direction: 'prev', offset: bands.prev!.bottom });
  });

  it('springs back a long pull that was easing back when the finger lifted', () => {
    const plan = release({
      offset: bands.active.bottom + ChapterFocus.commitDistance + 40,
      dragStartOffset: bands.active.bottom,
      velocity: -0.2,
    });
    expect(plan).toEqual({ kind: 'settle', offset: bands.active.bottom });
  });

  it('springs back a long pull that started mid-chapter', () => {
    const plan = release({
      offset: bands.active.bottom + ChapterFocus.commitDistance + 40,
      dragStartOffset: 2000,
      velocity: 0,
    });
    expect(plan).toEqual({ kind: 'settle', offset: bands.active.bottom });
  });

  it('moves on to the next chapter top when flung from rest at the end', () => {
    const plan = release({
      offset: bands.active.bottom + 60,
      dragStartOffset: bands.active.bottom,
      velocity: 3,
    });
    expect(plan).toEqual({ kind: 'commit', direction: 'next', offset: bands.next!.top });
  });

  it('moves back to the previous chapter end when flung from rest at the top', () => {
    const plan = release({
      offset: bands.active.top - 60,
      dragStartOffset: bands.active.top,
      velocity: -3,
    });
    expect(plan).toEqual({ kind: 'commit', direction: 'prev', offset: bands.prev!.bottom });
  });

  it('keeps the fling of a flick from rest that lifted on the edge, within a pixel of it', () => {
    const plan = release({
      offset: bands.active.bottom + 0.3,
      dragStartOffset: bands.active.bottom + 0.3,
      velocity: 0,
    });
    expect(plan).toEqual({ kind: 'momentum' });
  });

  it('does not move on when the fling started mid-chapter', () => {
    const plan = release({ offset: bands.active.bottom + 60, dragStartOffset: 2000, velocity: 3 });
    expect(plan).toEqual({ kind: 'settle', offset: bands.active.bottom });
  });

  it('settles a chapter that took focus mid-drag at its top', () => {
    const after = getFocusBands({ prev: spans.active, active: spans.next }, VIEWPORT);
    const plan = planRelease({
      offset: after.active.top - 200,
      velocity: 2,
      bands: after,
      dragStartOffset: null,
      platform: 'android',
    });
    expect(plan).toEqual({ kind: 'settle', offset: after.active.top });
  });
});
