import { useEffect, useRef, useState } from 'react';
import { Platform, type LayoutChangeEvent, type NativeScrollEvent } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import {
  addScrollSample,
  getDragFocus,
  getFocusAround,
  getScrollVelocity,
  planRelease,
  type ChapterSpan,
  type FocusLayout,
  type ScrollSample,
} from '@/domain/chapter-focus';
import type { ChapterWindow } from '@/hooks/use-reader-scroll';
import type { ChapterContent } from '@/types/reading';

const SETTLE_MIN_MS = 180;
const SETTLE_MAX_MS = 2000;
const SPRING_BACK_MS = 320;
const FRAME_MS = 1000 / 60;
/** Moving on to a neighbor slides at most this long, even after a slow flick. */
const COMMIT_MAX_MS = 400;
const PLATFORM = Platform.OS === 'ios' ? 'ios' : 'android';

/** Gesture state, kept on the UI thread between scroll events. */
type GestureContext = {
  /** `fling` is the native fling after a release that left it running. */
  phase?: 'drag' | 'fling' | 'idle';
  /** Where the last drag started, and the chapter that had focus then. */
  start: { offset: number; chapter: number };
  samples: ScrollSample[];
};

function windowEntries(chapterWindow: ChapterWindow | null): ChapterContent[] {
  if (!chapterWindow) return [];
  const { before, active, after } = chapterWindow;
  return [...before].reverse().concat(active, after);
}

function focusLayoutOf(
  chapters: ChapterContent[],
  spans: Map<number, ChapterSpan>,
  viewportHeight: number,
): FocusLayout {
  return {
    chapters: chapters.map((item) => ({ chapter: item.chapter, span: spans.get(item.chapter) })),
    viewportHeight,
  };
}

/** Both platforms stamp scroll events in ms: Android with uptime, iOS with media time. */
function scrollSample(event: NativeScrollEvent & { timestamp?: number }): ScrollSample {
  'worklet';
  return { time: event.timestamp ?? Date.now(), offset: event.contentOffset.y };
}

type Options = {
  chapterWindow: ChapterWindow | null;
  setActiveChapter: (chapter: number) => void;
};

/**
 * Keeps the list resting inside the active chapter: a fling stops at its edge with a peek of the
 * neighbor, a long drag hands focus to the neighbor, and a fling from the edge moves on to it.
 * Every gesture decision runs on the UI thread, per scroll event, so a fast fling is caught before
 * it passes the edge. The mounted chapters only change while the list is at rest, so offsets and
 * layouts measured during a gesture stay in the same coordinates.
 */
export function useChapterFocusScroll({ chapterWindow, setActiveChapter }: Options) {
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const liveOffset = useSharedValue(0);
  const settleOffset = useSharedValue(0);
  const isSettling = useSharedValue(false);
  /** The UI thread's copies of the layout and the active chapter, read by the gesture worklets. */
  const focusLayout = useSharedValue<FocusLayout>({ chapters: [], viewportHeight: 0 });
  const focusChapter = useSharedValue(-1);
  const spansRef = useRef(new Map<number, ChapterSpan>());
  const viewportHeightRef = useRef(0);
  const bottomInsetRef = useRef(0);
  const revealedRef = useRef(false);
  const [isInteracting, setIsInteracting] = useState(false);
  const [mountedWindow, setMountedWindow] = useState(chapterWindow);

  if (!isInteracting && mountedWindow !== chapterWindow) setMountedWindow(chapterWindow);

  const mountedChapters = windowEntries(mountedWindow);
  const activeChapter = chapterWindow?.active.chapter;

  function currentLayout() {
    return focusLayoutOf(
      mountedChapters,
      spansRef.current,
      viewportHeightRef.current - bottomInsetRef.current,
    );
  }

  const hasWindow = chapterWindow != null;
  useEffect(() => {
    if (!hasWindow) revealedRef.current = false;
  }, [hasWindow]);

  useEffect(() => {
    const chapters = windowEntries(mountedWindow);
    const mounted = new Set(chapters.map((item) => item.chapter));
    for (const chapter of spansRef.current.keys()) {
      if (!mounted.has(chapter)) spansRef.current.delete(chapter);
    }
    const viewportHeight = viewportHeightRef.current - bottomInsetRef.current;
    focusLayout.set(focusLayoutOf(chapters, spansRef.current, viewportHeight));
  }, [mountedWindow, focusLayout]);

  useEffect(() => {
    if (activeChapter != null) focusChapter.set(activeChapter);
  }, [activeChapter, focusChapter]);

  useAnimatedReaction(
    () => settleOffset.get(),
    (offset) => {
      if (isSettling.get()) scrollTo(scrollRef, 0, offset, false);
    },
  );

  function focusAround() {
    'worklet';
    return getFocusAround(focusLayout.get(), focusChapter.get());
  }

  function moveFocus(chapter: number | undefined) {
    'worklet';
    if (chapter == null) return;
    focusChapter.set(chapter);
    scheduleOnRN(setActiveChapter, chapter);
  }

  /**
   * Eases from `from` to `target`, matching `velocity` when already heading there, within
   * `maxDuration` ms.
   */
  function settleTo(from: number, target: number, velocity: number, maxDuration = SETTLE_MAX_MS) {
    'worklet';
    const distance = target - from;
    if (Math.abs(distance) < 1) {
      // Already there: scrolling in place still stops a native fling.
      scrollTo(scrollRef, 0, target, false);
      scheduleOnRN(setIsInteracting, false);
      return;
    }
    const speed = velocity * distance > 0 ? Math.abs(velocity) : 0;
    // A timing animation shows its start value for a whole frame. Start a frame along the way at
    // the current speed, so taking over a fling doesn't stall it for a frame.
    const lead = Math.sign(distance) * Math.min(Math.abs(distance), speed * FRAME_MS);
    const start = from + lead;
    const remaining = Math.abs(target - start);
    const duration =
      speed > 0
        ? Math.min(Math.max((3 * remaining) / speed, SETTLE_MIN_MS), maxDuration)
        : Math.min(SPRING_BACK_MS, maxDuration);
    isSettling.set(true);
    settleOffset.set(start);
    settleOffset.set(
      withTiming(target, { duration, easing: Easing.out(Easing.cubic) }, (finished) => {
        isSettling.set(false);
        if (finished) scheduleOnRN(setIsInteracting, false);
      }),
    );
  }

  /**
   * Plans the release at `offset`: on the finger lifting, and again on every frame of a native
   * fling, so a fling is stopped before it passes the edge even when the release looked slow.
   */
  function release(offset: number, velocity: number, context: GestureContext) {
    'worklet';
    const focus = focusAround();
    if (!focus) return;
    const { start } = context;
    const plan = planRelease({
      offset,
      velocity,
      bands: focus.bands,
      dragStartOffset: start.chapter === focusChapter.get() ? start.offset : null,
      platform: PLATFORM,
    });
    if (plan.kind === 'momentum') return;

    context.phase = 'idle';
    if (plan.kind === 'commit') {
      moveFocus(focus.neighbors[plan.direction]);
      settleTo(offset, plan.offset, velocity, COMMIT_MAX_MS);
      return;
    }
    settleTo(offset, plan.offset, velocity);
  }

  const scrollHandler = useAnimatedScrollHandler<GestureContext>({
    onBeginDrag: (event, context) => {
      if (isSettling.get()) {
        isSettling.set(false);
        cancelAnimation(settleOffset);
      }
      context.phase = 'drag';
      context.start = { offset: event.contentOffset.y, chapter: focusChapter.get() };
      context.samples = [scrollSample(event)];
      scheduleOnRN(setIsInteracting, true);
    },
    onScroll: (event, context) => {
      const offset = event.contentOffset.y;
      liveOffset.set(offset);
      if (isSettling.get() || (context.phase !== 'drag' && context.phase !== 'fling')) return;

      context.samples = addScrollSample(context.samples, scrollSample(event));
      if (context.phase === 'fling') {
        release(offset, getScrollVelocity(context.samples), context);
        return;
      }
      const focus = focusAround();
      const direction = focus && getDragFocus(offset, focus.bands);
      if (direction) moveFocus(focus.neighbors[direction]);
    },
    onEndDrag: (event, context) => {
      context.phase = 'fling';
      context.samples = addScrollSample(context.samples, scrollSample(event));
      release(event.contentOffset.y, getScrollVelocity(context.samples), context);
    },
    onMomentumEnd: (event, context) => {
      if (isSettling.get() || context.phase === 'drag') return;
      context.phase = 'idle';
      const offset = event.contentOffset.y;
      const band = focusAround()?.bands.active;
      const rest = band ? Math.min(Math.max(offset, band.top), band.bottom) : offset;
      settleTo(offset, rest, 0);
    },
  });

  function onViewportLayout(event: LayoutChangeEvent) {
    viewportHeightRef.current = event.nativeEvent.layout.height;
    focusLayout.set(currentLayout());
  }

  /** The height covered at the bottom of the list, such as the open audio panel. */
  function setBottomInset(height: number) {
    bottomInsetRef.current = height;
    focusLayout.set(currentLayout());
  }

  function onChapterLayout(chapter: number, event: LayoutChangeEvent) {
    const { y, height } = event.nativeEvent.layout;
    spansRef.current.set(chapter, { top: y, height });
    const layout = currentLayout();
    focusLayout.set(layout);

    if (revealedRef.current || activeChapter == null) return;
    const band = getFocusAround(layout, activeChapter)?.bands.active;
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
    viewportHeightRef,
    getRestBand: (chapter: number) =>
      getFocusAround(currentLayout(), chapter)?.bands.active ?? null,
    scrollHandler,
    setBottomInset,
    onViewportLayout,
    onChapterLayout,
  };
}
