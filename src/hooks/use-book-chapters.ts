import { useCallback, useRef, useState } from 'react';

import { getChaptersForBook } from '@/features/catalog';
import { withDownloadedContent } from '@/features/library';
import { getAudioChaptersForBook } from '@/features/playback';
import { useOnReconnect } from '@/hooks/use-on-reconnect';
import type { ChapterItem } from '@/types/book';

export function useBookChapters(languageCode: string, audioOnly: boolean) {
  const cacheRef = useRef<Record<string, ChapterItem[]>>({});
  const [chaptersByBook, setChaptersByBook] = useState<Record<string, ChapterItem[]>>({});
  const [loadingSlug, setLoadingSlug] = useState<string | null>(null);
  const [errorSlug, setErrorSlug] = useState<string | null>(null);

  const clearCache = useCallback(() => {
    cacheRef.current = {};
    setChaptersByBook({});
    setLoadingSlug(null);
    setErrorSlug(null);
  }, []);

  // The catalog list is cached; what is downloaded is looked up locally on every load, so a reload
  // picks up new downloads without fetching the catalog again or showing the loading state.
  const loadChapters = useCallback(
    async (bookSlug: string) => {
      const cached = cacheRef.current[bookSlug];
      if (!cached) {
        setLoadingSlug(bookSlug);
        setErrorSlug(null);
      }

      try {
        const catalog =
          cached ??
          (audioOnly
            ? await getAudioChaptersForBook(languageCode, bookSlug)
            : await getChaptersForBook(languageCode, bookSlug));
        cacheRef.current[bookSlug] = catalog;
        const chapters = await withDownloadedContent(languageCode, bookSlug, catalog);
        setChaptersByBook((prev) => ({ ...prev, [bookSlug]: chapters }));
      } catch {
        setErrorSlug(bookSlug);
        delete cacheRef.current[bookSlug];
        setChaptersByBook((prev) => {
          if (!(bookSlug in prev)) return prev;
          const next = { ...prev };
          delete next[bookSlug];
          return next;
        });
      } finally {
        if (!cached) {
          setLoadingSlug(null);
        }
      }
    },
    [audioOnly, languageCode],
  );

  // Lists loaded offline may be empty or partial (local chapters only). Once back online, reload
  // every book opened so far, one at a time since only one book shows as loading.
  useOnReconnect(async () => {
    const loadedSlugs = Object.keys(cacheRef.current);
    cacheRef.current = {};
    for (const slug of loadedSlugs) {
      await loadChapters(slug);
    }
  });

  const getChapters = useCallback((bookSlug: string) => chaptersByBook[bookSlug], [chaptersByBook]);

  const isLoading = useCallback((bookSlug: string) => loadingSlug === bookSlug, [loadingSlug]);

  function hasError(bookSlug: string) {
    return errorSlug === bookSlug;
  }

  return { loadChapters, getChapters, isLoading, hasError, clearCache };
}
