import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { resolveCurrentVerse } from '@/domain/verse-navigation';
import {
  canSeekToNextVerseInChapter,
  canSeekToPreviousVerseInChapter,
  clearDidJustFinish,
  clearSession,
  consumeUserRequestedChapter,
  getChapterPlaybackSnapshot,
  loadChapter,
  shouldKeepLoadedChapter,
  pause as pausePlayback,
  play as playPlayback,
  seekTo as seekToPlayback,
  seekToFirstVerse as seekToFirstVersePlayback,
  seekToLastVerse as seekToLastVersePlayback,
  seekToNextVerse as seekToNextVersePlayback,
  seekToPreviousVerse as seekToPreviousVersePlayback,
  seekToVerse as seekToVersePlayback,
  setPlaybackCurrentTime,
  setSessionContext,
  subscribeChapterPlayback,
  togglePlay as togglePlayPlayback,
  updateNowPlayingVerse,
} from '@/features/playback';
import { useEngineProgress, useIsPlaying, useOnQueueEnded } from '@/services/playback-engine';
import { useAudioVolume, useSetAudioVolume } from '@/stores/audio-volume-store';

import type { UseChapterAudioParams } from './use-chapter-audio.types';

export { useChapterHasAudio } from './use-chapter-has-audio';
export type { UseChapterAudioParams } from './use-chapter-audio.types';

function useChapterPlaybackSnapshot() {
  return useSyncExternalStore(
    subscribeChapterPlayback,
    getChapterPlaybackSnapshot,
    getChapterPlaybackSnapshot,
  );
}

export function useChapterAudio({
  languageCode,
  bookSlug,
  bookName,
  chapter,
  enabled = true,
  audioOnly = false,
}: UseChapterAudioParams) {
  const volume = useAudioVolume();
  const setVolume = useSetAudioVolume();
  const playbackSnapshot = useChapterPlaybackSnapshot();
  const isPlaying = useIsPlaying();
  const progress = useEngineProgress();
  const [queueEnded, setQueueEnded] = useState(false);
  const lastVerseRef = useRef<number | null>(null);

  useOnQueueEnded(() => {
    setQueueEnded(true);
  });

  useEffect(() => {
    setPlaybackCurrentTime(progress.position);
  }, [progress.position]);

  const didJustFinish = playbackSnapshot.didJustFinish || queueEnded;

  useEffect(() => {
    if (!queueEnded) return;
    const timer = setTimeout(() => setQueueEnded(false), 0);
    return () => clearTimeout(timer);
  }, [queueEnded]);

  useEffect(() => {
    if (!didJustFinish) return;
    const timer = setTimeout(() => clearDidJustFinish(), 0);
    return () => clearTimeout(timer);
  }, [didJustFinish]);

  // A focus effect, not a plain effect: leaving the reader clears the session (useStopPlaybackOnLeave),
  // so the chapter has to load again when the reader regains focus.
  useFocusEffect(
    useCallback(() => {
      if (!enabled || !languageCode || !bookSlug || chapter == null) {
        void pausePlayback();
        return;
      }

      const { loadedChapter, audioUrl } = getChapterPlaybackSnapshot();
      const isUserRequested = consumeUserRequestedChapter(chapter);

      if (!isUserRequested && shouldKeepLoadedChapter(languageCode, bookSlug, chapter)) {
        // Background autoplay advanced ahead of the UI chapter — keep the active track.
        setSessionContext({
          languageCode,
          bookSlug,
          bookName: bookName?.trim() || bookSlug,
          audioOnly,
        });
        return;
      }

      setSessionContext({
        languageCode,
        bookSlug,
        bookName: bookName?.trim() || bookSlug,
        activeChapter: chapter,
        audioOnly,
      });

      if (loadedChapter === chapter && audioUrl) {
        return;
      }

      void loadChapter(chapter);
    }, [enabled, languageCode, bookSlug, bookName, chapter, audioOnly]),
  );

  useEffect(() => {
    if (!enabled) {
      clearSession();
    }
  }, [enabled]);

  const currentVerse = useMemo(
    () => resolveCurrentVerse(playbackSnapshot.verseTimings, progress.position),
    [playbackSnapshot.verseTimings, progress.position],
  );

  useEffect(() => {
    if (chapter == null || currentVerse == null || currentVerse === lastVerseRef.current) return;
    lastVerseRef.current = currentVerse;
    void updateNowPlayingVerse(chapter, currentVerse);
  }, [chapter, currentVerse]);

  const togglePlay = useCallback(() => {
    void togglePlayPlayback();
  }, []);

  const pause = useCallback(() => {
    void pausePlayback();
  }, []);

  const play = useCallback(() => {
    void playPlayback();
  }, []);

  const seekTo = useCallback((seconds: number) => {
    void seekToPlayback(seconds);
  }, []);

  const seekToVerse = useCallback((verse: number): boolean => {
    const found = getChapterPlaybackSnapshot().verseTimings.some((item) => item.verse === verse);
    if (!found) return false;
    void seekToVersePlayback(verse);
    return true;
  }, []);

  const seekToFirstVerse = useCallback(() => {
    void seekToFirstVersePlayback();
  }, []);

  const seekToLastVerse = useCallback(() => {
    void seekToLastVersePlayback(progress.duration);
  }, [progress.duration]);

  const seekToNextVerse = useCallback((): boolean => {
    if (!canSeekToNextVerseInChapter()) return false;
    void seekToNextVersePlayback();
    return true;
  }, []);

  const seekToPreviousVerse = useCallback((): boolean => {
    if (!canSeekToPreviousVerseInChapter()) return false;
    void seekToPreviousVersePlayback();
    return true;
  }, []);

  return {
    audioUrl: playbackSnapshot.audioUrl,
    isFetching: playbackSnapshot.isFetching,
    loadedChapter: playbackSnapshot.loadedChapter,
    error: playbackSnapshot.error,
    isPlaying,
    didJustFinish,
    currentTime: progress.position,
    duration: progress.duration,
    currentVerse,
    hasVerseTimings: playbackSnapshot.verseTimings.length > 0,
    togglePlay,
    pause,
    play,
    seekTo,
    seekToVerse,
    seekToFirstVerse,
    seekToLastVerse,
    seekToNextVerse,
    seekToPreviousVerse,
    volume,
    setVolume,
  };
}
