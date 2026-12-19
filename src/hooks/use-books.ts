import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { bookLicenses } from '@/domain/book-license';
import { fetchBooksForLanguage, loadBooksForLanguage } from '@/features/catalog';
import { fetchLanguageAudioBooks } from '@/features/downloads';
import { loadDownloadedBookSlugsByKind } from '@/features/library';
import { useOnReconnect } from '@/hooks/use-on-reconnect';
import type { BookItem } from '@/types/book';
import type { DownloadStatus } from '@/types/download';
import { isDeviceOffline } from '@/utils/network';

export type BookDownloadStatusChange = {
  bookSlug: string;
  status: DownloadStatus;
  kind?: 'scripture' | 'audio';
};

function toSlugSet(slugs: string[]): Set<string> {
  return new Set(slugs.map((slug) => slug.toUpperCase()));
}

async function getDownloadStatusSets(languageCode: string) {
  const [{ scripture: downloadedSlugs, audio: audioDownloadedSlugs }, audioBooks] =
    await Promise.all([
      loadDownloadedBookSlugsByKind(languageCode),
      fetchLanguageAudioBooks(languageCode).catch(() => null),
    ]);

  return {
    downloadedSet: toSlugSet(downloadedSlugs),
    audioDownloadedSet: toSlugSet(audioDownloadedSlugs),
    audioAvailableSet: audioBooks
      ? new Set(audioBooks.map((book) => book.bookSlug.toUpperCase()))
      : null,
  };
}

function mapBooksWithDownloadStatus(
  items: BookItem[],
  downloadedSet: Set<string>,
  audioDownloadedSet: Set<string>,
  audioAvailableSet: Set<string> | null,
): BookItem[] {
  return items.map((book) => {
    const canonicalSlug = book.slug.toUpperCase();
    return {
      ...book,
      downloadStatus: downloadedSet.has(canonicalSlug) ? 'downloaded' : 'pending',
      audioDownloadStatus: audioDownloadedSet.has(canonicalSlug) ? 'downloaded' : 'pending',
      hasAudio: audioAvailableSet ? audioAvailableSet.has(canonicalSlug) : book.hasAudio,
    };
  });
}

async function applyDownloadStatus(items: BookItem[], languageCode: string): Promise<BookItem[]> {
  const { downloadedSet, audioDownloadedSet, audioAvailableSet } =
    await getDownloadStatusSets(languageCode);
  return mapBooksWithDownloadStatus(items, downloadedSet, audioDownloadedSet, audioAvailableSet);
}

export function useBooks(languageCode: string | undefined) {
  const { t } = useTranslation('books');
  const [books, setBooks] = useState<BookItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshDownloadStatus = useCallback(
    async (change?: BookDownloadStatusChange) => {
      if (!languageCode) return;

      if (change) {
        setBooks((current) =>
          current.map((book) => {
            if (book.slug.toUpperCase() !== change.bookSlug.toUpperCase()) {
              return book;
            }

            if (change.kind === 'audio') {
              return { ...book, audioDownloadStatus: change.status };
            }

            return { ...book, downloadStatus: change.status };
          }),
        );
        return;
      }

      const { downloadedSet, audioDownloadedSet, audioAvailableSet } =
        await getDownloadStatusSets(languageCode);

      setBooks((current) =>
        mapBooksWithDownloadStatus(current, downloadedSet, audioDownloadedSet, audioAvailableSet),
      );
    },
    [languageCode],
  );

  const refetch = useCallback(async () => {
    if (!languageCode) {
      setBooks([]);
      setLoading(false);
      setError(t('languageNotFound'));
      return;
    }

    setLoading(true);
    setError(null);

    let offlineItems: BookItem[] = [];
    try {
      offlineItems = await loadBooksForLanguage(languageCode);
    } catch {
      offlineItems = [];
    }

    if (offlineItems.length > 0) {
      try {
        const withStatus = await applyDownloadStatus(offlineItems, languageCode);
        setBooks(withStatus);
        setError(null);
      } catch {
        setBooks(offlineItems);
        setError(null);
      }
    }

    try {
      const items = await fetchBooksForLanguage(languageCode);
      const withStatus = await applyDownloadStatus(items, languageCode);
      if (items.length > 0 || offlineItems.length === 0) {
        setBooks(withStatus);
      }
      setError(null);
    } catch {
      if (offlineItems.length === 0) {
        setBooks([]);
        setError((await isDeviceOffline()) ? t('home:offlineMessage') : t('failedToLoadBooks'));
      }
    } finally {
      setLoading(false);
    }
  }, [languageCode, t]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  // Other screens (Downloads Library, reader) add and delete downloads while this one stays
  // mounted underneath, so re-read the local download state whenever it comes back into view.
  useFocusEffect(
    useCallback(() => {
      if (!languageCode) return;

      let cancelled = false;
      void loadDownloadedBookSlugsByKind(languageCode).then(({ scripture, audio }) => {
        if (cancelled) return;
        setBooks((current) =>
          mapBooksWithDownloadStatus(current, toSlugSet(scripture), toSlugSet(audio), null),
        );
      });
      return () => {
        cancelled = true;
      };
    }, [languageCode]),
  );

  // Offline the list may hold only downloaded books; fetch the full one once back online.
  useOnReconnect(refetch);

  return {
    books,
    licenses: bookLicenses(books),
    loading,
    error,
    refetch,
    refreshDownloadStatus,
  };
}
