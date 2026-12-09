import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, type LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedReaction } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { AudioOnlyChapterScreen } from '@/components/reading/audio-only-chapter-screen';
import { AudioPlayButton } from '@/components/reading/audio-play-button';
import { ChapterItem } from '@/components/reading/chapter-item';
import { ChapterUnavailablePlaceholder } from '@/components/reading/chapter-unavailable-placeholder';
import { ReadingToolbar } from '@/components/reading/reading-toolbar';
import { ReadingLayout } from '@/constants/theme';
import { resolveReadingCheckpointSource } from '@/domain/reading-checkpoint';
import { getResumedPlaybackChapter } from '@/features/playback';
import { useChapterHasAudio } from '@/hooks/use-chapter-audio';
import { useChapterFocusScroll } from '@/hooks/use-chapter-focus-scroll';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { usePersistReadingCheckpoint } from '@/hooks/use-persist-reading-checkpoint';
import { getAdjacentChapter, useReaderScroll } from '@/hooks/use-reader-scroll';
import { useStopPlaybackOnLeave } from '@/hooks/use-stop-playback-on-leave';
import { useTheme } from '@/hooks/use-theme';
import { useReadingTextStyles } from '@/stores/reading-text-settings-store';
import { normalizeRouteParam } from '@/utils/route-params';

export default function ReadingScreen() {
  const theme = useTheme();
  const colorScheme = useColorScheme();
  const {
    languageCode,
    bookSlug,
    bookName,
    chapter,
    audioOnly: audioOnlyParam,
    openAudio: openAudioParam,
    from: fromParam,
    reloadKey,
  } = useLocalSearchParams<{
    languageCode: string;
    bookSlug: string;
    bookName?: string;
    chapter: string;
    audioOnly?: string;
    openAudio?: string;
    from?: string;
    /** Changes on each pick in the chapter selector, so picking the route's own chapter reloads it. */
    reloadKey?: string;
  }>();
  const router = useRouter();

  const ietfCode = normalizeRouteParam(languageCode) ?? '';
  const resolvedBookSlug = normalizeRouteParam(bookSlug) ?? '';
  const resolvedBookName = normalizeRouteParam(bookName);
  const audioOnly = audioOnlyParam === '1' || audioOnlyParam === 'true';
  const openAudio = openAudioParam === '1' || openAudioParam === 'true';
  const chapterNumber = Number.parseInt(normalizeRouteParam(chapter) ?? '', 10);
  const resumedPlaybackChapter = openAudio ? getResumedPlaybackChapter() : null;
  const effectiveChapterNumber =
    resumedPlaybackChapter ?? (Number.isFinite(chapterNumber) ? chapterNumber : undefined);

  useStopPlaybackOnLeave();

  const {
    chapterWindow,
    activeChapter,
    availableChapters,
    loading,
    loadingNext,
    nextChapterUnavailable,
    error,
    audioOnlyFallback,
    setActiveChapter,
  } = useReaderScroll(
    audioOnly ? undefined : languageCode,
    audioOnly ? undefined : bookSlug,
    audioOnly || effectiveChapterNumber == null ? undefined : effectiveChapterNumber,
    normalizeRouteParam(reloadKey),
  );

  const displayBookName = chapterWindow?.active.bookName ?? bookName ?? bookSlug;
  const [isPastTitle, setIsPastTitle] = useState(false);
  const toolbarChapterTitle =
    isPastTitle && activeChapter != null ? `${displayBookName} ${activeChapter}` : undefined;

  const currentAudioChapter = activeChapter ?? effectiveChapterNumber;
  const currentChapterHasAudio = useChapterHasAudio({
    languageCode,
    bookSlug,
    chapter: currentAudioChapter,
  });

  const verseLayoutsRef = useRef<Map<number, Map<number, number>>>(new Map());
  const audioPanelHeightRef = useRef(0);
  const [currentPlayingVerse, setCurrentPlayingVerse] = useState<number | null>(null);
  const [currentPlayingChapter, setCurrentPlayingChapter] = useState<number | null>(null);
  const [isAudioPanelOpen, setIsAudioPanelOpen] = useState(openAudio);
  const [audioOnlyChapter, setAudioOnlyChapter] = useState<number | null>(null);
  const isAudioPanelOpenRef = useRef(openAudio);
  const playVerseAtRef = useRef<((chapter: number, verse: number) => void) | undefined>(undefined);
  const currentPlayingVerseRef = useRef(currentPlayingVerse);
  const currentPlayingChapterRef = useRef(currentPlayingChapter);

  useEffect(() => {
    if (!openAudio) return;
    isAudioPanelOpenRef.current = true;
    setIsAudioPanelOpen(true);
    if (resumedPlaybackChapter != null) {
      setCurrentPlayingChapter(resumedPlaybackChapter);
    }
  }, [openAudio, resumedPlaybackChapter]);

  useEffect(() => {
    currentPlayingVerseRef.current = currentPlayingVerse;
  }, [currentPlayingVerse]);

  useEffect(() => {
    currentPlayingChapterRef.current = currentPlayingChapter;
  }, [currentPlayingChapter]);

  const {
    scrollRef,
    liveOffset,
    mountedChapters,
    maintainVisibleContentPosition,
    spansRef,
    viewportHeightRef,
    getRestBand,
    scrollHandler,
    setBottomInset,
    onViewportLayout,
    onChapterLayout,
  } = useChapterFocusScroll({ chapterWindow, setActiveChapter });
  useAnimatedReaction(
    () => liveOffset.get() > ReadingLayout.toolbarTitleScrollThreshold,
    (pastTitle, previous) => {
      if (pastTitle !== previous) scheduleOnRN(setIsPastTitle, pastTitle);
    },
  );

  const scrollRetryCountRef = useRef(0);
  const prevPlayingChapterRef = useRef<number | null>(null);

  const scrollToPlayingVerse = () => {
    if (!isAudioPanelOpenRef.current || audioPanelHeightRef.current <= 0) return;

    const verse = currentPlayingVerseRef.current;
    const chapter = currentPlayingChapterRef.current;
    if (verse == null || chapter == null) return;

    const chapterSpan = spansRef.current.get(chapter);
    const verseY = verseLayoutsRef.current.get(chapter)?.get(verse);
    const restBand = getRestBand(chapter);
    const viewportH = viewportHeightRef.current;
    if (!chapterSpan || verseY == null || !restBand || viewportH <= 0) {
      if (scrollRetryCountRef.current < 3) {
        scrollRetryCountRef.current += 1;
        requestAnimationFrame(() => scrollToPlayingVerse());
      }
      return;
    }

    scrollRetryCountRef.current = 0;

    const verseAbsoluteY = chapterSpan.top + verseY;
    const currentScroll = liveOffset.get();
    const TOP_PAD = 60;
    const PANEL_BUFFER = 150;
    const bottomPad = audioPanelHeightRef.current + PANEL_BUFFER;
    const visibleTop = currentScroll + TOP_PAD;
    const visibleBottom = currentScroll + viewportH - bottomPad;
    if (verseAbsoluteY >= visibleTop && verseAbsoluteY <= visibleBottom) return;

    setActiveChapter(chapter);
    const offset = Math.min(Math.max(verseAbsoluteY - TOP_PAD, restBand.top), restBand.bottom);
    scrollRef.current?.scrollTo({ y: Math.max(0, offset), animated: true });
  };

  const { fontSize, lineHeight } = useReadingTextStyles();

  const rescrollIfPlaying = (chapterValue: number) => {
    if (
      currentPlayingChapterRef.current === chapterValue &&
      currentPlayingVerseRef.current != null
    ) {
      scrollRetryCountRef.current = 0;
      requestAnimationFrame(() => scrollToPlayingVerse());
    }
  };

  const handleVerseLayout = useStableHandler(
    (chapterValue: number, verseToY: Map<number, number>) => {
      verseLayoutsRef.current.set(chapterValue, verseToY);
      rescrollIfPlaying(chapterValue);
    },
  );

  const handleChapterLayout = useStableHandler((chapterValue: number, event: LayoutChangeEvent) => {
    onChapterLayout(chapterValue, event);
    rescrollIfPlaying(chapterValue);
  });

  useEffect(() => {
    if (openAudio && resumedPlaybackChapter != null) return;
    setCurrentPlayingVerse(null);
    setCurrentPlayingChapter(null);
  }, [languageCode, bookSlug, chapterNumber, openAudio, resumedPlaybackChapter]);

  const onPlayingVerseChange = useEffectEvent(() => {
    const chapterChanged = prevPlayingChapterRef.current !== currentPlayingChapter;
    prevPlayingChapterRef.current = currentPlayingChapter;
    scrollRetryCountRef.current = 0;

    if (chapterChanged && currentPlayingChapter != null) {
      setActiveChapter(currentPlayingChapter);
      requestAnimationFrame(() => requestAnimationFrame(() => scrollToPlayingVerse()));
    } else {
      scrollToPlayingVerse();
    }
  });

  useEffect(() => {
    if (!isAudioPanelOpen || currentPlayingVerse == null || currentPlayingChapter == null) return;
    onPlayingVerseChange();
  }, [currentPlayingVerse, currentPlayingChapter, isAudioPanelOpen]);

  const onTextSizeChange = useEffectEvent(() => {
    scrollRetryCountRef.current = 0;
    scrollToPlayingVerse();
  });

  useEffect(() => {
    onTextSizeChange();
  }, [fontSize, lineHeight]);

  const getCurrentChapterForAudio = useCallback(
    () =>
      (openAudio ? resumedPlaybackChapter : undefined) ?? activeChapter ?? effectiveChapterNumber,
    [activeChapter, effectiveChapterNumber, openAudio, resumedPlaybackChapter],
  );

  const getNextChapterForAudio = useCallback(
    (currentChapter: number) =>
      getAdjacentChapter(availableChapters, currentChapter, 1) ?? undefined,
    [availableChapters],
  );

  const getPreviousChapterForAudio = useCallback(
    (currentChapter: number) =>
      getAdjacentChapter(availableChapters, currentChapter, -1) ?? undefined,
    [availableChapters],
  );

  const handleVersePress = useCallback((chapter: number, verse: number) => {
    playVerseAtRef.current?.(chapter, verse);
  }, []);

  const selectChapter = (chapter: number) => {
    if (chapter === activeChapter) return;
    if (isAudioPanelOpen && playVerseAtRef.current) {
      // The reader follows the audio, so move the audio and let the text come along.
      playVerseAtRef.current(chapter, 1);
      return;
    }
    // Reload at the picked chapter. Dropping openAudio stops a resumed playback chapter from
    // overriding the pick.
    router.setParams({
      chapter: String(chapter),
      openAudio: undefined,
      reloadKey: String(Date.now()),
    });
  };

  const showAudioOnly =
    (audioOnly || audioOnlyFallback) &&
    !!ietfCode &&
    !!resolvedBookSlug &&
    effectiveChapterNumber != null;

  // The chapter to reopen after a restart: the one playing, else the one on screen.
  const checkpointChapter = showAudioOnly
    ? (audioOnlyChapter ?? effectiveChapterNumber)
    : isAudioPanelOpen && currentPlayingChapter != null
      ? currentPlayingChapter
      : (activeChapter ?? effectiveChapterNumber);
  const checkpointSource = resolveReadingCheckpointSource(normalizeRouteParam(fromParam));
  const checkpointBookName = resolvedBookName ?? displayBookName ?? resolvedBookSlug;

  const readingCheckpoint =
    ietfCode && resolvedBookSlug && checkpointChapter != null
      ? {
          screen: 'read' as const,
          languageCode: ietfCode,
          bookSlug: resolvedBookSlug,
          bookName: checkpointBookName,
          chapter: checkpointChapter,
          audioOnly: audioOnly || audioOnlyFallback,
          source: checkpointSource,
        }
      : null;

  usePersistReadingCheckpoint(readingCheckpoint);

  const lastMounted = mountedChapters.at(-1)?.chapter;
  const listFooter =
    lastMounted !== activeChapter ? null : nextChapterUnavailable ? (
      <ChapterUnavailablePlaceholder />
    ) : loadingNext ? (
      <View style={styles.footerLoader}>
        <ActivityIndicator size="small" color={theme.iconPrimary} />
      </View>
    ) : null;

  if (showAudioOnly && effectiveChapterNumber != null) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        {/* The player is always up here; iOS swipe-back would steal volume-slider drags. */}
        <Stack.Screen options={{ gestureEnabled: false }} />
        <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
        <AudioOnlyChapterScreen
          languageCode={ietfCode}
          bookSlug={resolvedBookSlug}
          bookName={resolvedBookName}
          chapter={effectiveChapterNumber}
          onChapterChange={setAudioOnlyChapter}
        />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* iOS swipe-back would steal volume-slider drags while the audio player is open. */}
      <Stack.Screen options={{ gestureEnabled: !isAudioPanelOpen }} />
      <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
      <SafeAreaView style={styles.safeArea} edges={['left', 'right']}>
        <ReadingToolbar
          chapterTitle={toolbarChapterTitle}
          chapterSelector={
            activeChapter != null
              ? {
                  languageCode: ietfCode,
                  bookSlug: resolvedBookSlug,
                  bookName: displayBookName,
                  chapters: availableChapters,
                  activeChapter,
                  onSelectChapter: selectChapter,
                }
              : undefined
          }
          downloadContext={
            ietfCode && resolvedBookSlug && Number.isFinite(chapterNumber)
              ? {
                  languageCode: ietfCode,
                  bookSlug: resolvedBookSlug,
                  bookName: resolvedBookName,
                  chapter: activeChapter ?? chapterNumber,
                }
              : undefined
          }
        />

        {loading ? (
          <View style={styles.centered}>
            <ActivityIndicator size="large" color={theme.iconPrimary} />
          </View>
        ) : error ? (
          <ChapterUnavailablePlaceholder fill />
        ) : chapterWindow ? (
          <Animated.ScrollView
            ref={scrollRef}
            style={styles.list}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            scrollsToTop={false}
            maintainVisibleContentPosition={maintainVisibleContentPosition}
            onScroll={scrollHandler}
            scrollEventThrottle={16}
            onLayout={onViewportLayout}>
            {mountedChapters.map((item, index) => (
              <ChapterItem
                key={item.chapter}
                bookName={displayBookName}
                chapter={item}
                isFirst={index === 0}
                isActive={item.chapter === activeChapter}
                highlightedVerse={
                  item.chapter === currentPlayingChapter ? currentPlayingVerse : null
                }
                onLayout={handleChapterLayout}
                onVerseLayout={handleVerseLayout}
                onVersePress={isAudioPanelOpen ? handleVersePress : undefined}
              />
            ))}
            {listFooter}
          </Animated.ScrollView>
        ) : null}

        {chapterWindow && currentChapterHasAudio ? (
          <AudioPlayButton
            languageCode={languageCode}
            bookSlug={bookSlug}
            passageBookName={displayBookName}
            initialPanelOpen={openAudio}
            getCurrentChapter={getCurrentChapterForAudio}
            getNextChapter={getNextChapterForAudio}
            getPreviousChapter={getPreviousChapterForAudio}
            onCurrentVerseChange={setCurrentPlayingVerse}
            onCurrentChapterChange={setCurrentPlayingChapter}
            onPanelHeightChange={(height) => {
              audioPanelHeightRef.current = height;
              setBottomInset(height);
              if (height > 0) scrollToPlayingVerse();
            }}
            onPanelOpenChange={(open) => {
              isAudioPanelOpenRef.current = open;
              setIsAudioPanelOpen(open);
            }}
            playVerseAtRef={playVerseAtRef}
          />
        ) : null}
      </SafeAreaView>
    </View>
  );
}

/**
 * A function whose identity never changes and that calls the latest `handler`, so a memoized chapter
 * is not re-rendered just because the screen built a new callback.
 */
function useStableHandler<Args extends unknown[]>(handler: (...args: Args) => void) {
  const handlerRef = useRef(handler);
  useLayoutEffect(() => {
    handlerRef.current = handler;
  });
  return useCallback((...args: Args) => handlerRef.current(...args), []);
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: ReadingLayout.padding,
    paddingTop: ReadingLayout.padding,
    paddingBottom: ReadingLayout.scrollBottomInset,
  },
  footerLoader: {
    paddingVertical: ReadingLayout.contentGap,
    alignItems: 'center',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: ReadingLayout.padding,
  },
});
