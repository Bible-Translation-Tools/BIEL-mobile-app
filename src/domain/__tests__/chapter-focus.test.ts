import { describe, expect, it } from 'vitest';

import {
  ChapterFocus,
  getDragFocus,
  getFlingDistance,
  getFocusBands,
  planRelease,
} from '@/domain/chapter-focus';

const VIEWPORT = 700;
const spans = {
  prev: { top: 16, height: 1500 },
  active: { top: 1540, height: 2000 },
  next: { top: 3564, height: 1800 },
};
const bands = getFocusBands(spans, VIEWPORT);
const { peekAbove, peekBelow } = ChapterFocus;

describe('getFocusBands', () => {
  it('rests the active chapter between a peek of the chapter above and a peek of the one below', () => {
    expect(bands.active).toEqual({
      top: 1540 - peekAbove,
      bottom: 1540 + 2000 + peekBelow - VIEWPORT,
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

  it('stops a hard fling at the end of the chapter', () => {
    expect(release({ velocity: 6 })).toEqual({ kind: 'settle', offset: bands.active.bottom });
  });

  it('stops a hard upward fling at the top of the chapter', () => {
    expect(release({ velocity: -6 })).toEqual({ kind: 'settle', offset: bands.active.top });
  });

  it('springs a slow drag past the end back to the end', () => {
    const plan = release({
      offset: bands.active.bottom + 110,
      dragStartOffset: bands.active.bottom,
      velocity: 0.1,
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
