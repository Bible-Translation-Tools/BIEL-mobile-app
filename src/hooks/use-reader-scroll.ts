import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { getChaptersForBook } from '@/features/catalog';
import { isChapterAudioDownloaded } from '@/features/downloads';
import { getChapterContent } from '@/features/reading';
import { useOnReconnect } from '@/hooks/use-on-reconnect';
import type { ChapterContent } from '@/types/reading';

/**
 * The chapter being read and the fetched chapters mounted around it, nearest first on each side.
 * Nothing else stays mounted.
 */
export type ChapterWindow = {
  before: ChapterContent[];
  active: ChapterContent;
  after: ChapterContent[];
};

const NO_CHAPTERS: number[] = [];

/** How many chapters on each side of the active one stay fetched, so moving on is instant. */
const CACHE_REACH = 2;

/**
 * How many chapters on each side of the active one stay mounted. Two, so a neighbor has the chapter
 * beyond it laid out: a short neighbor, like Psalm 117, rests with a peek of both of its own
 * neighbors, and the list must reach that offset before the window moves on.
 */
const MOUNT_REACH = 2;

export function getAdjacentChapter(
  available: number[],
  chapter: number,
  step: -1 | 1,
): number | null {
  const index = available.indexOf(chapter);
  if (index === -1) return null;
  return available[index + step] ?? null;
}

type ChapterCache = ReturnType<typeof createChapterCache>;

function createChapterCache(languageCode: string, bookSlug: string) {
  const entries = new Map<number, { promise: Promise<ChapterContent>; content?: ChapterContent }>();

  return {
    load(chapter: number): Promise<ChapterContent> {
      const cached = entries.get(chapter);
      if (cached) return cached.promise;

      const entry: { promise: Promise<ChapterContent>; content?: ChapterContent } = {
        promise: getChapterContent(languageCode, bookSlug, chapter),
      };
      entries.set(chapter, entry);
      entry.promise.then(
        (content) => {
          entry.content = content;
        },
        () => {
          if (entries.get(chapter) === entry) entries.delete(chapter);
        },
      );
      return entry.promise;
    },
    get(chapter: number | null): ChapterContent | null {
      return chapter == null ? null : (entries.get(chapter)?.content ?? null);
    },
    keepOnly(chapters: Set<number>) {
      for (const chapter of entries.keys()) {
        if (!chapters.has(chapter)) entries.delete(chapter);
      }
    },
  };
}

/** The fetched chapters next to `active` going `step` away from it, stopping at the first gap. */
function fetchedBeside(
  active: ChapterContent,
  available: number[],
  cache: ChapterCache,
  step: -1 | 1,
): ChapterContent[] {
  const chapters: ChapterContent[] = [];
  let chapter = active.chapter;
  while (chapters.length < MOUNT_REACH) {
    const content = cache.get(getAdjacentChapter(available, chapter, step));
    if (!content) break;
    chapters.push(content);
    chapter = content.chapter;
  }
  return chapters;
}

function windowAround(
  active: ChapterContent,
  available: number[],
  cache: ChapterCache,
): ChapterWindow {
  return {
    before: fetchedBeside(active, available, cache, -1),
    active,
    after: fetchedBeside(active, available, cache, 1),
  };
}

function sameChapters(a: ChapterContent[], b: ChapterContent[]) {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

type ReaderState = { available: number[]; window: ChapterWindow };

/** A new `reloadKey` reloads at `initialChapter` even when that chapter number is unchanged. */
export function useReaderScroll(
  languageCode: string | undefined,
  bookSlug: string | undefined,
  initialChapter: number | undefined,
  reloadKey?: string,
) {
  const { t } = useTranslation('reading');
  const [reader, setReader] = useState<ReaderState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [failedChapters, setFailedChapters] = useState<ReadonlySet<number>>(new Set());
  const [audioOnlyFallback, setAudioOnlyFallback] = useState(false);
  const [reconnects, setReconnects] = useState(0);
  const cacheRef = useRef<ChapterCache | null>(null);
  const requestedChapterRef = useRef<number | null>(null);

  /** Moves the window to `chapter`; a chapter already fetched moves it synchronously. */
  function setActiveChapter(chapter: number) {
    const cache = cacheRef.current;
    if (!cache) return;
    requestedChapterRef.current = chapter;

    const moveTo = (content: ChapterContent) =>
      setReader((current) =>
        current == null || current.window.active.chapter === chapter
          ? current
          : { ...current, window: windowAround(content, current.available, cache) },
      );

    const content = cache.get(chapter);
    if (content) {
      moveTo(content);
      return;
    }
    cache.load(chapter).then(
      (loaded) => {
        if (requestedChapterRef.current === chapter) moveTo(loaded);
      },
      () => {},
    );
  }

  useEffect(() => {
    if (!languageCode || !bookSlug || initialChapter == null) return;
    let cancelled = false;
    const cache = createChapterCache(languageCode, bookSlug);
    cacheRef.current = cache;
    requestedChapterRef.current = initialChapter;

    void (async () => {
      setLoading(true);
      setError(null);
      setFailedChapters(new Set());
      setAudioOnlyFallback(false);
      setReader(null);

      try {
        const chapterList = await getChaptersForBook(languageCode, bookSlug);
        const available = chapterList.map((item) => item.number).sort((a, b) => a - b);
        const previous = getAdjacentChapter(available, initialChapter, -1);
        const [active] = await Promise.all([
          cache.load(initialChapter),
          // The chapter above may be missing offline when only this one was downloaded.
          previous == null ? null : cache.load(previous).catch(() => null),
        ]);
        if (cancelled) return;
        setReader({ available, window: windowAround(active, available, cache) });
      } catch (err) {
        if (cancelled) return;
        if (await isChapterAudioDownloaded(languageCode, bookSlug, initialChapter)) {
          setAudioOnlyFallback(true);
        } else {
          setError(err instanceof Error ? err.message : t('failedToLoadChapter'));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [languageCode, bookSlug, initialChapter, reloadKey, t]);

  const chapterWindow = reader?.window ?? null;
  const availableChapters = reader?.available ?? NO_CHAPTERS;
  const activeChapter = chapterWindow?.active.chapter;
  const nextChapter =
    activeChapter == null ? null : getAdjacentChapter(availableChapters, activeChapter, 1);

  // A neighbor that failed offline would otherwise stay unavailable until the chapter changes.
  useOnReconnect(() => {
    setFailedChapters(new Set());
    setReconnects((count) => count + 1);
  });

  useEffect(() => {
    const cache = cacheRef.current;
    if (!cache || activeChapter == null) return;

    const activeIndex = availableChapters.indexOf(activeChapter);
    const reach = availableChapters.slice(
      Math.max(0, activeIndex - CACHE_REACH),
      activeIndex + CACHE_REACH + 1,
    );
    cache.keepOnly(new Set(reach));

    // Mounts each chapter in reach as it arrives.
    const mount = () =>
      setReader((current) => {
        if (current?.window.active.chapter !== activeChapter) return current;
        const window = windowAround(current.window.active, current.available, cache);
        return sameChapters(window.before, current.window.before) &&
          sameChapters(window.after, current.window.after)
          ? current
          : { ...current, window };
      });
    for (const chapter of reach) {
      cache
        .load(chapter)
        .then(mount, () => setFailedChapters((failed) => new Set(failed).add(chapter)));
    }
  }, [activeChapter, availableChapters, reconnects]);

  const nextChapterUnavailable = nextChapter != null && failedChapters.has(nextChapter);

  return {
    chapterWindow,
    activeChapter,
    availableChapters,
    loading,
    loadingNext:
      nextChapter != null && chapterWindow?.after.length === 0 && !nextChapterUnavailable,
    nextChapterUnavailable,
    error,
    audioOnlyFallback,
    setActiveChapter,
  };
}
