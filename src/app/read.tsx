import { Stack, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  ActivityIndicator,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  StyleSheet,
  View,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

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
import { useReaderScroll } from '@/hooks/use-reader-scroll';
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
  } = useLocalSearchParams<{
    languageCode: string;
    bookSlug: string;
    bookName?: string;
    chapter: string;
    audioOnly?: string;
    openAudio?: string;
    from?: string;
  }>();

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

  const focus = useChapterFocusScroll({
    chapterWindow,
    setActiveChapter,
    bottomInsetRef: audioPanelHeightRef,
  });

  const scrollRetryCountRef = useRef(0);
  const prevPlayingChapterRef = useRef<number | null>(null);

  const scrollToPlayingVerse = () => {
    if (!isAudioPanelOpenRef.current || audioPanelHeightRef.current <= 0) return;

    const verse = currentPlayingVerseRef.current;
    const chapter = currentPlayingChapterRef.current;
    if (verse == null || chapter == null) return;

    const chapterSpan = focus.spansRef.current.get(chapter);
    const verseY = verseLayoutsRef.current.get(chapter)?.get(verse);
    const restBand = focus.getRestBand(chapter);
    const viewportH = focus.viewportHeightRef.current;
    if (!chapterSpan || verseY == null || !restBand || viewportH <= 0) {
      if (scrollRetryCountRef.current < 3) {
        scrollRetryCountRef.current += 1;
        requestAnimationFrame(() => scrollToPlayingVerse());
      }
      return;
    }

    scrollRetryCountRef.current = 0;

    const verseAbsoluteY = chapterSpan.top + verseY;
    const currentScroll = focus.scrollYRef.current;
    const TOP_PAD = 60;
    const PANEL_BUFFER = 150;
    const bottomPad = audioPanelHeightRef.current + PANEL_BUFFER;
    const visibleTop = currentScroll + TOP_PAD;
    const visibleBottom = currentScroll + viewportH - bottomPad;
    if (verseAbsoluteY >= visibleTop && verseAbsoluteY <= visibleBottom) return;

    setActiveChapter(chapter);
    const offset = Math.min(Math.max(verseAbsoluteY - TOP_PAD, restBand.top), restBand.bottom);
    focus.scrollRef.current?.scrollTo({ y: Math.max(0, offset), animated: true });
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

  const handleVerseLayout = (chapterValue: number, verseToY: Map<number, number>) => {
    verseLayoutsRef.current.set(chapterValue, verseToY);
    rescrollIfPlaying(chapterValue);
  };

  useEffect(() => {
    if (openAudio && resumedPlaybackChapter != null) return;
    setCurrentPlayingVerse(null);
    setCurrentPlayingChapter(null);
  }, [languageCode, bookSlug, chapterNumber, openAudio, resumedPlaybackChapter]);

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    focus.onScroll(event);
    setIsPastTitle(event.nativeEvent.contentOffset.y > ReadingLayout.toolbarTitleScrollThreshold);
  };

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
    (currentChapter: number) => availableChapters[availableChapters.indexOf(currentChapter) + 1],
    [availableChapters],
  );

  const getPreviousChapterForAudio = useCallback(
    (currentChapter: number) => {
      const index = availableChapters.indexOf(currentChapter);
      return index > 0 ? availableChapters[index - 1] : undefined;
    },
    [availableChapters],
  );

  const handleVersePress = useCallback((chapter: number, verse: number) => {
    playVerseAtRef.current?.(chapter, verse);
  }, []);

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

  const lastMounted = focus.mountedChapters.at(-1)?.chapter;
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
            ref={focus.scrollRef}
            scrollViewOffset={focus.liveOffset}
            style={styles.list}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            maintainVisibleContentPosition={focus.maintainVisibleContentPosition}
            onScroll={onScroll}
            scrollEventThrottle={16}
            onScrollBeginDrag={focus.onScrollBeginDrag}
            onScrollEndDrag={focus.onScrollEndDrag}
            onMomentumScrollEnd={focus.onMomentumScrollEnd}
            onLayout={focus.onViewportLayout}>
            {focus.mountedChapters.map((item, index) => (
              <ChapterItem
                key={item.chapter}
                bookName={displayBookName}
                chapter={item}
                isFirst={index === 0}
                isActive={item.chapter === activeChapter}
                highlightedVerse={
                  item.chapter === currentPlayingChapter ? currentPlayingVerse : null
                }
                onLayout={(event) => {
                  focus.onChapterLayout(item.chapter, event);
                  rescrollIfPlaying(item.chapter);
                }}
                onVerseLayout={handleVerseLayout}
                onVersePress={
                  isAudioPanelOpen ? (verse) => handleVersePress(item.chapter, verse) : undefined
                }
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
