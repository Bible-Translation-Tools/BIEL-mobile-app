import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { type ChapterDownloadContext } from '@/components/reading/chapter-download-menu';
import { ChapterDownloadToolbarButton } from '@/components/reading/chapter-download-toolbar-button';
import { ChapterSelectorSheet } from '@/components/reading/chapter-selector-sheet';
import { SettingsToolbarButton } from '@/components/settings/settings-toolbar-button';
import { BACK_ICON_NAME, EXPAND_ICON_NAME, IconSymbol } from '@/components/ui/icon-symbol';
import { getToolbarTopInset, ReadingLayout, Typography } from '@/constants/theme';
import { useLeaveReadingScreen } from '@/hooks/use-leave-reading-screen';
import { useTheme } from '@/hooks/use-theme';

type ChapterSelector = {
  languageCode: string;
  bookSlug: string;
  bookName: string;
  chapters: number[];
  activeChapter: number;
  onSelectChapter: (chapter: number) => void;
};

type ReadingToolbarProps = {
  chapterTitle?: string;
  downloadContext?: ChapterDownloadContext;
  /** Makes the chapter title open a picker of the book's chapters. */
  chapterSelector?: ChapterSelector;
};

export function ReadingToolbar({
  chapterTitle,
  downloadContext,
  chapterSelector,
}: ReadingToolbarProps) {
  const theme = useTheme();
  const leaveReadingScreen = useLeaveReadingScreen();
  const { t } = useTranslation('reading');
  const insets = useSafeAreaInsets();
  const [selectorOpen, setSelectorOpen] = useState(false);
  const isElevated = chapterTitle != null;
  const headerBackground = isElevated ? theme.surfaceAccent : theme.background;
  // Both sides reserve the same width, so the title stays centered on the screen.
  const sideMinWidth = ReadingLayout.toolbarHitSize * (downloadContext ? 2 : 1);

  return (
    <View
      style={[
        styles.header,
        { paddingTop: getToolbarTopInset(insets.top), backgroundColor: headerBackground },
        isElevated && [styles.headerElevated, { shadowColor: '#000' }],
      ]}>
      <View style={styles.toolbar}>
        <View style={[styles.side, { minWidth: sideMinWidth }]}>
          <Pressable
            style={({ pressed }) => [styles.iconButton, { opacity: pressed ? 0.7 : 1 }]}
            onPress={() => leaveReadingScreen()}
            accessibilityRole="button"
            accessibilityLabel={t('goBack')}>
            <IconSymbol
              name={BACK_ICON_NAME}
              size={ReadingLayout.toolbarIconSize}
              color={theme.iconPrimary}
            />
          </Pressable>
        </View>

        {chapterTitle ? (
          <Pressable
            style={({ pressed }) => [styles.titleButton, { opacity: pressed ? 0.7 : 1 }]}
            onPress={chapterSelector ? () => setSelectorOpen(true) : undefined}
            disabled={!chapterSelector}
            accessibilityRole="button"
            accessibilityLabel={`${chapterTitle}, ${t('selectChapter')}`}
            accessibilityState={{ expanded: selectorOpen, disabled: !chapterSelector }}>
            <Text
              style={[styles.chapterTitle, { color: theme.text }]}
              numberOfLines={1}
              maxFontSizeMultiplier={ReadingLayout.toolbarTitleMaxFontScale}>
              {chapterTitle}
            </Text>
            {chapterSelector ? (
              <IconSymbol
                name={EXPAND_ICON_NAME}
                size={ReadingLayout.toolbarIconSize}
                color={theme.iconPrimary}
              />
            ) : null}
          </Pressable>
        ) : null}

        <View style={[styles.side, styles.trailing, { minWidth: sideMinWidth }]}>
          {downloadContext ? (
            <ChapterDownloadToolbarButton
              downloadContext={downloadContext}
              iconSize={ReadingLayout.toolbarActionIconSize}
              hitSize={ReadingLayout.toolbarHitSize}
            />
          ) : null}
          <SettingsToolbarButton
            iconSize={28}
            hitSize={ReadingLayout.toolbarHitSize}
            showTextSettings
          />
        </View>
      </View>

      {chapterSelector ? (
        <ChapterSelectorSheet
          visible={selectorOpen}
          languageCode={chapterSelector.languageCode}
          bookSlug={chapterSelector.bookSlug}
          bookName={chapterSelector.bookName}
          chapters={chapterSelector.chapters}
          activeChapter={chapterSelector.activeChapter}
          onSelectChapter={(chapter) => {
            setSelectorOpen(false);
            chapterSelector.onSelectChapter(chapter);
          }}
          onClose={() => setSelectorOpen(false)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    width: '100%',
  },
  headerElevated: {
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.25,
    shadowRadius: 2.5,
    elevation: 3,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: ReadingLayout.toolbarHeight,
    paddingHorizontal: ReadingLayout.toolbarPaddingH,
    paddingTop: ReadingLayout.toolbarPaddingTop,
    paddingBottom: ReadingLayout.toolbarPaddingV,
  },
  side: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  titleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    minHeight: ReadingLayout.toolbarHitSize,
  },
  chapterTitle: {
    ...Typography.headingH6,
    flexShrink: 1,
  },
  trailing: {
    justifyContent: 'flex-end',
    gap: ReadingLayout.toolbarTrailingGap,
  },
  iconButton: {
    width: ReadingLayout.toolbarHitSize,
    height: ReadingLayout.toolbarHitSize,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'transparent',
  },
});
