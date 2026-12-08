import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  RefreshControl,
  StyleSheet,
  Text,
  type HostInstance,
  type ListRenderItem,
  View,
} from 'react-native';

import { AccordionGroupHeader } from '@/components/ui/accordion-group-header';
import { AccordionLayout, BookLayout } from '@/constants/theme';
import { useBookChapters } from '@/hooks/use-book-chapters';
import type { BookDownloadStatusChange } from '@/hooks/use-books';
import { useTheme } from '@/hooks/use-theme';
import type { BookItem, ChapterItem, Testament } from '@/types/book';

import { BookCardRow } from './book-card-row';

type BookListProps = {
  books: BookItem[];
  languageCode: string;
  audioOnly: boolean;
  loading: boolean;
  error?: string | null;
  onRetry?: () => void;
  onChapterPress?: (book: BookItem, chapter: ChapterItem) => void;
  onDownloadStatusChange?: (change: BookDownloadStatusChange) => void;
  onRefresh?: () => void | Promise<void>;
  refreshing?: boolean;
  ListFooterComponent?: React.ComponentType | React.ReactElement;
  /** Open every testament group, e.g. while a search is active. */
  expandAllGroups?: boolean;
};

const TESTAMENTS: Testament[] = ['old', 'new'];

type BookListRow =
  | { type: 'group'; testament: Testament; first: boolean }
  | { type: 'book'; book: BookItem };

type BookListEmptyProps = {
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  onRetry?: () => void;
};

function BookListEmpty({ loading, refreshing, error, onRetry }: BookListEmptyProps) {
  const theme = useTheme();
  const { t } = useTranslation('books');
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
        {onRetry ? (
          <Text style={[styles.retry, { color: theme.text }]} onPress={onRetry}>
            {tc('retry')}
          </Text>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.centered}>
      <Text style={[styles.message, { color: theme.textSecondary }]}>{t('noBooksFound')}</Text>
    </View>
  );
}

export function BookList({
  books,
  languageCode,
  audioOnly,
  loading,
  error = null,
  onRetry,
  onChapterPress,
  onDownloadStatusChange,
  onRefresh,
  refreshing = false,
  ListFooterComponent,
  expandAllGroups = false,
}: BookListProps) {
  const theme = useTheme();
  const { t } = useTranslation('books');
  // Testaments the user has toggled; untouched groups start expanded.
  const [testamentToggles, setTestamentToggles] = useState<Partial<Record<Testament, boolean>>>({});
  const [expandedBookId, setExpandedBookId] = useState<string | null>(null);
  const { loadChapters, refreshDownloadedContent, getChapters, isLoading, clearCache } =
    useBookChapters(languageCode, audioOnly);

  const expandedBook = books.find((book) => book.id === expandedBookId);
  const expandedTestament = expandedBook?.testament;

  const listRef = useRef<FlatList<BookListRow>>(null);
  const scrollOffsetRef = useRef(0);
  const expandedRowRef = useRef<HostInstance>(null);
  const groupHeaderHeightsRef = useRef<Partial<Record<Testament, number>>>({});
  /** Set when a tap opens a book, so the list brings that book into view once it lays out. */
  const revealExpandedRef = useRef(false);

  // Opening a book closes the one that was open. When that one sat above and was taller, such as
  // Psalms, everything below it moves up while the scroll offset stays, leaving the newly opened
  // book above the viewport. Scroll it back to just under the pinned testament header.
  useLayoutEffect(() => {
    if (!revealExpandedRef.current) return;
    revealExpandedRef.current = false;
    const list = listRef.current?.getNativeScrollRef();
    const row = expandedRowRef.current;
    if (!list || !row) return;

    const pinnedHeaderHeight = expandedTestament
      ? (groupHeaderHeightsRef.current[expandedTestament] ?? 0) + BookLayout.listGap
      : 0;
    list.measureInWindow((_listX, listY) => {
      row.measureInWindow((_rowX, rowY) => {
        const hiddenBy = listY + pinnedHeaderHeight - rowY;
        if (hiddenBy <= 0) return;
        listRef.current?.scrollToOffset({
          offset: Math.max(0, scrollOffsetRef.current - hiddenBy),
          animated: true,
        });
      });
    });
  }, [expandedBookId, expandedTestament]);

  useEffect(() => {
    setExpandedBookId(null);
    setTestamentToggles({});
  }, [languageCode]);

  useEffect(() => {
    if (expandedBookId && !books.some((book) => book.id === expandedBookId)) {
      setExpandedBookId(null);
    }
  }, [books, expandedBookId]);

  const rows = useMemo(() => {
    const result: BookListRow[] = [];
    for (const testament of TESTAMENTS) {
      const groupBooks = books.filter((book) => book.testament === testament);
      if (groupBooks.length === 0) continue;

      result.push({ type: 'group', testament, first: result.length === 0 });
      if (expandAllGroups || (testamentToggles[testament] ?? true)) {
        for (const book of groupBooks) {
          result.push({ type: 'book', book });
        }
      }
    }
    return result;
  }, [books, expandAllGroups, testamentToggles]);

  // Testament headers stay pinned to the top while their books scroll beneath them.
  const stickyHeaderIndices = useMemo(
    () => rows.flatMap((row, index) => (row.type === 'group' ? [index] : [])),
    [rows],
  );

  // Reloads the open book's chapters on returning to this screen, e.g. from the reader after a
  // download, and when its download status changes, which replaces the book object.
  useFocusEffect(
    useCallback(() => {
      if (expandedBook) {
        void loadChapters(expandedBook.slug);
      }
    }, [expandedBook, loadChapters]),
  );

  const handleRefresh = useCallback(async () => {
    if (!onRefresh) return;

    clearCache();
    await onRefresh();
  }, [clearCache, onRefresh]);

  const renderItem: ListRenderItem<BookListRow> = useCallback(
    ({ item: row }) => {
      if (row.type === 'group') {
        const expanded = expandAllGroups || (testamentToggles[row.testament] ?? true);
        return (
          <View
            onLayout={(event) => {
              groupHeaderHeightsRef.current[row.testament] = event.nativeEvent.layout.height;
            }}
            style={[
              !row.first && styles.groupSpacing,
              // Opaque so book cards scrolling under the pinned header stay hidden.
              { backgroundColor: theme.background },
            ]}>
            <AccordionGroupHeader
              title={row.testament === 'old' ? t('oldTestament') : t('newTestament')}
              expanded={expanded}
              // While searching both groups are forced open; toggling would only change hidden state.
              disabled={expandAllGroups}
              onPress={() => {
                if (expandAllGroups) {
                  return;
                }
                Keyboard.dismiss();
                setTestamentToggles((current) => ({
                  ...current,
                  [row.testament]: !(current[row.testament] ?? true),
                }));
              }}
            />
          </View>
        );
      }

      const item = row.book;
      const isExpanded = expandedBookId === item.id;

      return (
        <View ref={isExpanded ? expandedRowRef : undefined} collapsable={false}>
          <BookCardRow
            book={item}
            languageCode={languageCode}
            audioOnly={audioOnly}
            isExpanded={isExpanded}
            chapters={getChapters(item.slug)}
            chaptersLoading={isLoading(item.slug)}
            onToggleExpand={() => {
              Keyboard.dismiss();
              const willExpand = expandedBookId !== item.id;
              if (willExpand) {
                revealExpandedRef.current = true;
                void loadChapters(item.slug);
              }
              setExpandedBookId((current) => (current === item.id ? null : item.id));
            }}
            onChapterPress={
              onChapterPress
                ? (chapter) => {
                    Keyboard.dismiss();
                    onChapterPress(item, chapter);
                  }
                : undefined
            }
            onDownloadStatusChange={onDownloadStatusChange}
            onDownloadStopped={refreshDownloadedContent}
          />
        </View>
      );
    },
    [
      expandAllGroups,
      expandedBookId,
      testamentToggles,
      getChapters,
      isLoading,
      languageCode,
      audioOnly,
      loadChapters,
      onChapterPress,
      onDownloadStatusChange,
      refreshDownloadedContent,
      t,
      theme.background,
    ],
  );

  const isEmpty = books.length === 0;

  return (
    <FlatList
      ref={listRef}
      key={isEmpty ? 'empty' : 'filled'}
      style={styles.list}
      data={rows}
      renderItem={renderItem}
      keyExtractor={(row) => (row.type === 'group' ? `group:${row.testament}` : row.book.id)}
      extraData={`${JSON.stringify(testamentToggles)}:${expandAllGroups}:${expandedBookId}`}
      stickyHeaderIndices={stickyHeaderIndices}
      ListFooterComponent={ListFooterComponent}
      ListEmptyComponent={
        <View style={styles.emptyFill}>
          <BookListEmpty
            loading={loading}
            refreshing={refreshing}
            error={error}
            onRetry={onRetry}
          />
        </View>
      }
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={theme.iconPrimary}
            colors={[theme.tabActive]}
          />
        ) : undefined
      }
      ItemSeparatorComponent={ItemSeparator}
      contentContainerStyle={styles.content}
      onScroll={(event) => {
        scrollOffsetRef.current = event.nativeEvent.contentOffset.y;
      }}
      scrollEventThrottle={16}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      initialNumToRender={12}
      maxToRenderPerBatch={16}
      windowSize={7}
      updateCellsBatchingPeriod={50}
    />
  );
}

function ItemSeparator({ leadingItem }: { leadingItem?: BookListRow }) {
  const theme = useTheme();
  // FlatList renders a row's separator inside that row's cell, so the gap under a
  // testament header travels with it when pinned. Keeping it opaque gives the pinned
  // header its bottom spacing instead of letting cards show through.
  const underHeader = leadingItem?.type === 'group';
  return <View style={[styles.separator, underHeader && { backgroundColor: theme.background }]} />;
}

const styles = StyleSheet.create({
  list: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: BookLayout.padding,
    paddingBottom: 40,
  },
  emptyFill: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  separator: {
    height: BookLayout.listGap,
  },
  groupSpacing: {
    paddingTop: AccordionLayout.groupGap - BookLayout.listGap,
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
