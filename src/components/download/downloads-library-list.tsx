import { useIsFocused } from 'expo-router';
import { Fragment, useCallback, useEffect, useEffectEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  RefreshControl,
  StyleSheet,
  Text,
  View,
  type ListRenderItem,
} from 'react-native';

import { DownloadsLibraryBookRow } from '@/components/download/downloads-library-book-row';
import { AccordionGroupHeader } from '@/components/ui/accordion-group-header';
import { AccordionLayout, DownloadsLibraryLayout, HomeLayout } from '@/constants/theme';
import type { DownloadedLibraryLanguage } from '@/features/library';
import type { BookDownloadStatusChange } from '@/hooks/use-books';
import { useLibraryChapters } from '@/hooks/use-library-chapters';
import { useTheme } from '@/hooks/use-theme';
import type { BookItem, ChapterItem, Testament } from '@/types/book';

type DownloadsLibraryListProps = {
  items: DownloadedLibraryLanguage[];
  loading: boolean;
  error: string | null;
  refreshing: boolean;
  bookCount: number;
  onRetry: () => void;
  onRefresh: () => void | Promise<void>;
  onChapterPress: (languageCode: string, book: BookItem, chapter: ChapterItem) => void;
  onDownloadStatusChange: () => void;
};

type ExpandedBook = {
  languageCode: string;
  bookId: string;
};

const TESTAMENTS: Testament[] = ['old', 'new'];

function DownloadsLibraryEmpty({
  loading,
  refreshing,
  error,
  onRetry,
}: {
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  const theme = useTheme();
  const { t } = useTranslation('library');
  const { t: tc } = useTranslation('common');

  if (loading && !refreshing) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={theme.iconPrimary} />
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.centered}>
        <Text style={[styles.message, { color: theme.textSecondary }]}>{error}</Text>
        <Text style={[styles.retry, { color: theme.text }]} onPress={onRetry}>
          {tc('retry')}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.centered}>
      <Text style={[styles.message, { color: theme.textSecondary }]}>{t('noDownloads')}</Text>
    </View>
  );
}

function LanguageAccordion({
  item,
  expanded,
  expandedBook,
  getChapters,
  isChaptersLoading,
  onToggleLanguage,
  onToggleBook,
  onChapterPress,
  onDownloadStatusChange,
}: {
  item: DownloadedLibraryLanguage;
  expanded: boolean;
  expandedBook: ExpandedBook | null;
  getChapters: (languageCode: string, bookSlug: string) => ChapterItem[] | undefined;
  isChaptersLoading: (languageCode: string, bookSlug: string) => boolean;
  onToggleLanguage: () => void;
  onToggleBook: (book: BookItem) => void;
  onChapterPress: (languageCode: string, book: BookItem, chapter: ChapterItem) => void;
  onDownloadStatusChange: (change?: BookDownloadStatusChange) => void;
}) {
  const theme = useTheme();
  const { t } = useTranslation('books');
  const languageName = item.language.nationalName || item.language.name;

  return (
    <View style={styles.accordion}>
      <AccordionGroupHeader title={languageName} expanded={expanded} onPress={onToggleLanguage} />

      {expanded ? (
        // Testaments are plain section titles so the library never nests one accordion in another.
        <View style={styles.languageContent}>
          {TESTAMENTS.map((testament) => {
            const books = item.books.filter((book) => book.testament === testament);
            if (books.length === 0) return null;

            return (
              <Fragment key={testament}>
                <Text
                  accessibilityRole="header"
                  style={[styles.testamentTitle, { color: theme.text }]}>
                  {testament === 'old' ? t('oldTestament') : t('newTestament')}
                </Text>
                <View style={styles.bookGroup}>
                  {books.map((book) => {
                    const isBookExpanded =
                      expandedBook?.languageCode === item.language.code &&
                      expandedBook.bookId === book.id;

                    return (
                      <DownloadsLibraryBookRow
                        key={`${item.language.code}:${book.id}`}
                        book={book}
                        languageCode={item.language.code}
                        isExpanded={isBookExpanded}
                        chapters={getChapters(item.language.code, book.slug)}
                        chaptersLoading={isChaptersLoading(item.language.code, book.slug)}
                        onToggleExpand={() => onToggleBook(book)}
                        onChapterPress={(chapter) =>
                          onChapterPress(item.language.code, book, chapter)
                        }
                        onDownloadStatusChange={onDownloadStatusChange}
                      />
                    );
                  })}
                </View>
              </Fragment>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

export function DownloadsLibraryList({
  items,
  loading,
  error,
  refreshing,
  bookCount,
  onRetry,
  onRefresh,
  onChapterPress,
  onDownloadStatusChange,
}: DownloadsLibraryListProps) {
  const theme = useTheme();
  const { t } = useTranslation('library');
  const [expandedLanguageCode, setExpandedLanguageCode] = useState<string | null>(null);
  const [expandedBook, setExpandedBook] = useState<ExpandedBook | null>(null);
  const { loadChapters, getChapters, isLoading, clearCache } = useLibraryChapters();

  useEffect(() => {
    if (items.length === 0) {
      setExpandedLanguageCode(null);
      setExpandedBook(null);
      return;
    }

    setExpandedLanguageCode((current) => {
      if (current && items.some((item) => item.language.code === current)) {
        return current;
      }
      return items[0]?.language.code ?? null;
    });
  }, [items]);

  useEffect(() => {
    if (!expandedBook) return;
    const language = items.find((item) => item.language.code === expandedBook.languageCode);
    if (!language?.books.some((book) => book.id === expandedBook.bookId)) {
      setExpandedBook(null);
    }
  }, [expandedBook, items]);

  const handleRefresh = useCallback(async () => {
    clearCache();
    await onRefresh();
  }, [clearCache, onRefresh]);

  const handleDownloadStatusChange = useCallback(() => {
    clearCache();
    onDownloadStatusChange();
    if (expandedBook) {
      void loadChapters(expandedBook.languageCode, expandedBook.bookId);
    }
  }, [clearCache, expandedBook, loadChapters, onDownloadStatusChange]);

  // The reader opened from a chapter can delete or download it while the library stays mounted
  // underneath, so reload when the library comes back into view.
  const isFocused = useIsFocused();
  const refreshOnFocus = useEffectEvent(handleDownloadStatusChange);
  useEffect(() => {
    if (isFocused) {
      refreshOnFocus();
    }
  }, [isFocused]);

  const handleToggleBook = useCallback(
    (languageCode: string, book: BookItem) => {
      Keyboard.dismiss();
      const willExpand =
        expandedBook?.languageCode !== languageCode || expandedBook.bookId !== book.id;
      if (willExpand) {
        void loadChapters(languageCode, book.slug);
      }
      setExpandedBook((current) =>
        current?.languageCode === languageCode && current.bookId === book.id
          ? null
          : { languageCode, bookId: book.id },
      );
    },
    [expandedBook, loadChapters],
  );

  const renderItem: ListRenderItem<DownloadedLibraryLanguage> = useCallback(
    ({ item }) => (
      <LanguageAccordion
        item={item}
        expanded={expandedLanguageCode === item.language.code}
        expandedBook={expandedBook}
        getChapters={getChapters}
        isChaptersLoading={isLoading}
        onToggleLanguage={() => {
          Keyboard.dismiss();
          setExpandedLanguageCode((current) =>
            current === item.language.code ? null : item.language.code,
          );
        }}
        onToggleBook={(book) => handleToggleBook(item.language.code, book)}
        onChapterPress={onChapterPress}
        onDownloadStatusChange={handleDownloadStatusChange}
      />
    ),
    [
      expandedBook,
      expandedLanguageCode,
      getChapters,
      handleToggleBook,
      isLoading,
      onChapterPress,
      handleDownloadStatusChange,
    ],
  );

  const isEmpty = items.length === 0;

  return (
    <FlatList
      style={styles.list}
      data={items}
      renderItem={renderItem}
      keyExtractor={(item) => item.language.code}
      extraData={`${expandedLanguageCode}:${expandedBook?.languageCode}:${expandedBook?.bookId}`}
      ListHeaderComponent={
        isEmpty ? undefined : (
          <Text style={[styles.count, { color: theme.textLabel }]}>
            {t('booksDownloaded', { count: bookCount })}
          </Text>
        )
      }
      ListEmptyComponent={
        <DownloadsLibraryEmpty
          loading={loading}
          refreshing={refreshing}
          error={error}
          onRetry={onRetry}
        />
      }
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={handleRefresh}
          tintColor={theme.iconPrimary}
          colors={[theme.tabActive]}
        />
      }
      ItemSeparatorComponent={ItemSeparator}
      contentContainerStyle={[styles.content, isEmpty && styles.contentEmpty]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    />
  );
}

function ItemSeparator() {
  return <View style={styles.separator} />;
}

const styles = StyleSheet.create({
  list: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: HomeLayout.padding,
    paddingTop: HomeLayout.padding,
    paddingBottom: 40,
  },
  contentEmpty: {
    flex: 1,
  },
  count: {
    fontSize: 14,
    marginBottom: DownloadsLibraryLayout.countGap,
  },
  accordion: {
    gap: HomeLayout.contentGap,
  },
  languageContent: {
    paddingLeft: DownloadsLibraryLayout.testamentIndent,
    gap: HomeLayout.contentGap,
  },
  testamentTitle: {
    fontSize: DownloadsLibraryLayout.testamentTitleSize,
    lineHeight: DownloadsLibraryLayout.testamentTitleLineHeight,
    fontWeight: '500',
  },
  bookGroup: {
    gap: HomeLayout.listGap,
  },
  separator: {
    height: AccordionLayout.groupGap,
  },
  centered: {
    paddingVertical: 48,
    alignItems: 'center',
    gap: 12,
  },
  message: {
    fontSize: 16,
    textAlign: 'center',
  },
  retry: {
    fontSize: 16,
    fontWeight: '600',
  },
});
