import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Dimensions,
  Modal,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
} from 'react-native-gesture-handler';
import Animated, {
  SlideInDown,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { ChapterGrid } from '@/components/books/chapter-grid';
import { BookLayout, ChapterSelectorLayout, Typography } from '@/constants/theme';
import { withDownloadedContent } from '@/features/library';
import { useTheme } from '@/hooks/use-theme';
import type { ChapterItem } from '@/types/book';

type ChapterSelectorSheetProps = {
  visible: boolean;
  languageCode: string;
  bookSlug: string;
  bookName: string;
  chapters: number[];
  activeChapter: number;
  onSelectChapter: (chapter: number) => void;
  onClose: () => void;
};

export function ChapterSelectorSheet({ visible, ...props }: ChapterSelectorSheetProps) {
  if (!visible) return null;
  return <OpenSheet {...props} />;
}

function OpenSheet({
  languageCode,
  bookSlug,
  bookName,
  chapters,
  activeChapter,
  onSelectChapter,
  onClose,
}: Omit<ChapterSelectorSheetProps, 'visible'>) {
  const theme = useTheme();
  const { t } = useTranslation('settings');
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const scrollRef = useRef<ScrollViewInstance>(null);
  /** Where the active chapter's cell sits and how tall the list is, until it has been scrolled to. */
  const activeScroll = useRef<{ y?: number; contentHeight: number; done: boolean }>({
    contentHeight: 0,
    done: false,
  });
  const dragY = useSharedValue(0);
  // Chapters render plain until the local lookup of what is downloaded resolves.
  const [flaggedChapters, setFlaggedChapters] = useState<ChapterItem[] | null>(null);

  useEffect(() => {
    let current = true;
    void withDownloadedContent(
      languageCode,
      bookSlug,
      chapters.map((number) => ({ number })),
    ).then((flagged) => {
      if (current) {
        setFlaggedChapters(flagged);
      }
    });
    return () => {
      current = false;
    };
  }, [languageCode, bookSlug, chapters]);

  const pan = usePanGesture({
    activeOffsetY: 8,
    onUpdate: (event) => {
      dragY.set(Math.max(0, event.translationY));
    },
    onDeactivate: (event) => {
      if (
        event.translationY > ChapterSelectorLayout.dismissDistance ||
        event.velocityY > ChapterSelectorLayout.dismissVelocity
      ) {
        dragY.set(
          withTiming(windowHeight, { duration: 180 }, () => {
            scheduleOnRN(onClose);
          }),
        );
      } else {
        dragY.set(withSpring(0));
      }
    },
  });

  const dragStyle = useAnimatedStyle(() => ({ transform: [{ translateY: dragY.get() }] }));

  // Scrolls once the list is tall enough to hold the active cell; an earlier scroll would be clamped.
  // Leaves the row above it in view, so it reads as part of the list.
  const scrollToActive = () => {
    const { y, contentHeight, done } = activeScroll.current;
    if (done || y == null || contentHeight <= y) return;
    activeScroll.current.done = true;
    const rowHeight = BookLayout.chapterCellMinHeight + BookLayout.chapterGap;
    scrollRef.current?.scrollTo({ y: Math.max(0, y - rowHeight), animated: false });
  };

  return (
    <Modal
      transparent
      visible
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent>
      {/* A modal is its own native root on Android, so gestures inside need their own root view. */}
      <GestureHandlerRootView style={[styles.overlay, { height: Dimensions.get('screen').height }]}>
        <Pressable
          style={[
            styles.dismissLayer,
            { backgroundColor: `rgba(0,0,0,${ChapterSelectorLayout.overlayOpacity})` },
          ]}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('menu.close')}
        />

        <Animated.View style={dragStyle}>
          <Animated.View
            entering={SlideInDown.duration(250)}
            style={[
              styles.sheet,
              {
                backgroundColor: theme.backgroundElement,
                maxHeight: windowHeight * ChapterSelectorLayout.maxHeightRatio,
              },
            ]}>
            <GestureDetector gesture={pan}>
              <View style={styles.header}>
                <View style={[styles.handle, { backgroundColor: theme.backgroundSelected }]} />
                <Text
                  style={[styles.title, { color: theme.textHeading }]}
                  numberOfLines={1}
                  accessibilityRole="header">
                  {bookName}
                </Text>
              </View>
            </GestureDetector>

            <ScrollView
              ref={scrollRef}
              onContentSizeChange={(_, height) => {
                activeScroll.current.contentHeight = height;
                scrollToActive();
              }}
              contentContainerStyle={[
                styles.content,
                { paddingBottom: ChapterSelectorLayout.padding + insets.bottom },
              ]}>
              <ChapterGrid
                chapters={flaggedChapters ?? chapters.map((number) => ({ number }))}
                selectedChapter={activeChapter}
                onChapterPress={(chapter) => onSelectChapter(chapter.number)}
                onSelectedChapterLayout={(y) => {
                  activeScroll.current.y = y;
                  scrollToActive();
                }}
              />
            </ScrollView>
          </Animated.View>
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    justifyContent: 'flex-end',
  },
  dismissLayer: {
    ...StyleSheet.absoluteFill,
  },
  sheet: {
    borderTopLeftRadius: ChapterSelectorLayout.topRadius,
    borderTopRightRadius: ChapterSelectorLayout.topRadius,
    overflow: 'hidden',
  },
  header: {
    alignItems: 'center',
    paddingTop: ChapterSelectorLayout.handleTop,
    paddingHorizontal: ChapterSelectorLayout.padding,
  },
  handle: {
    width: ChapterSelectorLayout.handleWidth,
    height: ChapterSelectorLayout.handleHeight,
    borderRadius: ChapterSelectorLayout.handleHeight / 2,
  },
  title: {
    ...Typography.headingH6,
    alignSelf: 'stretch',
    marginTop:
      ChapterSelectorLayout.titleTop -
      ChapterSelectorLayout.handleTop -
      ChapterSelectorLayout.handleHeight,
  },
  content: {
    paddingTop: ChapterSelectorLayout.padding,
    paddingHorizontal: ChapterSelectorLayout.padding,
  },
});
