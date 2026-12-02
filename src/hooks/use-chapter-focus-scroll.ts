import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  Platform,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import {
  getDragFocus,
  getFocusBands,
  planRelease,
  type ChapterSpan,
  type FocusBands,
} from '@/domain/chapter-focus';
import type { ChapterWindow } from '@/hooks/use-reader-scroll';
import type { ChapterContent } from '@/types/reading';

type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;

const SETTLE_MIN_MS = 180;
const SETTLE_MAX_MS = 2000;
const SPRING_BACK_MS = 320;

function windowEntries(chapterWindow: ChapterWindow | null): ChapterContent[] {
  if (!chapterWindow) return [];
  const { prev, active, next } = chapterWindow;
  return [prev, active, next].filter((item): item is ChapterContent => item != null);
}

/** Scroll velocity in dp/ms, positive toward the next chapter. Android reports the finger's. */
function scrollVelocity(event: ScrollEvent): number {
  const velocity = event.nativeEvent.velocity?.y ?? 0;
  return Platform.OS === 'android' ? -velocity : velocity;
}

type Options = {
  chapterWindow: ChapterWindow | null;
  setActiveChapter: (chapter: number) => void;
  /** Height covered at the bottom of the list (the open audio panel). */
  bottomInsetRef: RefObject<number>;
};

/**
 * Keeps the list resting inside the active chapter: a fling stops at its edge with a peek of the
 * neighbor, a long drag hands focus to the neighbor, and a fling from the edge moves on to it.
 * The mounted chapters only change while the list is at rest, so offsets and layouts measured
 * during a gesture stay in the same coordinates.
 */
export function useChapterFocusScroll({
  chapterWindow,
  setActiveChapter,
  bottomInsetRef,
}: Options) {
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const liveOffset = useSharedValue(0);
  const settleOffset = useSharedValue(0);
  const isSettling = useSharedValue(false);
  const spansRef = useRef(new Map<number, ChapterSpan>());
  const scrollYRef = useRef(0);
  const viewportHeightRef = useRef(0);
  const dragRef = useRef<{ startOffset: number; startChapter: number } | null>(null);
  const settlingRef = useRef(false);
  const revealedRef = useRef(false);
  const [isInteracting, setIsInteracting] = useState(false);
  const [mountedWindow, setMountedWindow] = useState(chapterWindow);

  if (!isInteracting && mountedWindow !== chapterWindow) setMountedWindow(chapterWindow);

  const mountedChapters = windowEntries(mountedWindow);
  const activeChapter = chapterWindow?.active.chapter;

  const hasWindow = chapterWindow != null;
  useEffect(() => {
    if (!hasWindow) revealedRef.current = false;
  }, [hasWindow]);

  useEffect(() => {
    const mounted = new Set(windowEntries(mountedWindow).map((item) => item.chapter));
    for (const chapter of spansRef.current.keys()) {
      if (!mounted.has(chapter)) spansRef.current.delete(chapter);
    }
  }, [mountedWindow]);

  useAnimatedReaction(
    () => settleOffset.get(),
    (offset) => {
      if (isSettling.get()) scrollTo(scrollRef, 0, offset, false);
    },
  );

  /** Rest bands for `chapter` and its mounted neighbors, once all of them are laid out. */
  function bandsAround(chapter: number | undefined): FocusBands | null {
    const index = mountedChapters.findIndex((item) => item.chapter === chapter);
    if (index === -1) return null;
    const around = mountedChapters.slice(Math.max(0, index - 1), index + 2);
    if (!around.every((item) => spansRef.current.has(item.chapter))) return null;
    const spanAt = (at: number) => {
      const item = mountedChapters[at];
      return item && spansRef.current.get(item.chapter);
    };
    return getFocusBands(
      { prev: spanAt(index - 1), active: spanAt(index)!, next: spanAt(index + 1) },
      viewportHeightRef.current - bottomInsetRef.current,
    );
  }

  function neighborOf(chapter: number, step: -1 | 1): number | undefined {
    const index = mountedChapters.findIndex((item) => item.chapter === chapter);
    return mountedChapters[index + step]?.chapter;
  }

  function finishInteraction() {
    settlingRef.current = false;
    setIsInteracting(false);
  }

  /** Eases to `target`, matching the release speed when already heading there. */
  function settleTo(target: number, velocity: number) {
    settlingRef.current = true;
    scheduleOnUI(() => {
      'worklet';
      const from = liveOffset.get();
      const distance = target - from;
      if (Math.abs(distance) < 1) {
        scheduleOnRN(finishInteraction);
        return;
      }
      const speed = velocity * distance > 0 ? Math.abs(velocity) : 0;
      const duration =
        speed > 0
          ? Math.min(Math.max((3 * Math.abs(distance)) / speed, SETTLE_MIN_MS), SETTLE_MAX_MS)
          : SPRING_BACK_MS;
      isSettling.set(true);
      settleOffset.set(from);
      settleOffset.set(
        withTiming(target, { duration, easing: Easing.out(Easing.cubic) }, (finished) => {
          isSettling.set(false);
          if (finished) scheduleOnRN(finishInteraction);
        }),
      );
    });
  }

  function cancelSettle() {
    settlingRef.current = false;
    scheduleOnUI(() => {
      'worklet';
      isSettling.set(false);
      cancelAnimation(settleOffset);
    });
  }

  function onScroll(event: ScrollEvent) {
    const offset = event.nativeEvent.contentOffset.y;
    scrollYRef.current = offset;
    if (!dragRef.current || activeChapter == null) return;

    const bands = bandsAround(activeChapter);
    const direction = bands && getDragFocus(offset, bands);
    const neighbor = direction && neighborOf(activeChapter, direction === 'next' ? 1 : -1);
    if (neighbor != null) setActiveChapter(neighbor);
  }

  function onScrollBeginDrag(event: ScrollEvent) {
    if (settlingRef.current) cancelSettle();
    dragRef.current = {
      startOffset: event.nativeEvent.contentOffset.y,
      startChapter: activeChapter ?? -1,
    };
    setIsInteracting(true);
  }

  function onScrollEndDrag(event: ScrollEvent) {
    const drag = dragRef.current;
    dragRef.current = null;
    const bands = bandsAround(activeChapter);
    if (!drag || !bands || activeChapter == null) return;

    const velocity = scrollVelocity(event);
    const plan = planRelease({
      offset: event.nativeEvent.contentOffset.y,
      velocity,
      bands,
      dragStartOffset: drag.startChapter === activeChapter ? drag.startOffset : null,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
    });

    if (plan.kind === 'momentum') return;
    if (plan.kind === 'commit') {
      const neighbor = neighborOf(activeChapter, plan.direction === 'next' ? 1 : -1);
      if (neighbor != null) setActiveChapter(neighbor);
    }
    settleTo(plan.offset, velocity);
  }

  function restInActiveBand(offset: number) {
    const band = bandsAround(activeChapter)?.active;
    const rest = band ? Math.min(Math.max(offset, band.top), band.bottom) : offset;
    if (Math.abs(rest - offset) >= 1) {
      settleTo(rest, 0);
      return;
    }
    finishInteraction();
  }

  function onMomentumScrollEnd(event: ScrollEvent) {
    if (settlingRef.current || dragRef.current) return;
    restInActiveBand(event.nativeEvent.contentOffset.y);
  }

  function onViewportLayout(event: LayoutChangeEvent) {
    viewportHeightRef.current = event.nativeEvent.layout.height;
  }

  function onChapterLayout(chapter: number, event: LayoutChangeEvent) {
    const { y, height } = event.nativeEvent.layout;
    spansRef.current.set(chapter, { top: y, height });

    if (revealedRef.current || activeChapter == null) return;
    const band = bandsAround(activeChapter)?.active;
    if (!band) return;
    revealedRef.current = true;
    scrollRef.current?.scrollTo({ y: Math.max(0, band.top), animated: false });
  }

  return {
    scrollRef,
    liveOffset,
    mountedChapters,
    /** Keeps the active chapter, not a faded neighbor, still when content above it changes. */
    maintainVisibleContentPosition: {
      minIndexForVisible: Math.max(
        0,
        mountedChapters.findIndex((item) => item.chapter === activeChapter),
      ),
    },
    spansRef,
    scrollYRef,
    viewportHeightRef,
    getRestBand: (chapter: number) => bandsAround(chapter)?.active ?? null,
    onScroll,
    onScrollBeginDrag,
    onScrollEndDrag,
    onMomentumScrollEnd,
    onViewportLayout,
    onChapterLayout,
  };
}
