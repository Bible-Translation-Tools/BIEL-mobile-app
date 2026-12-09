import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { BookLayout, Typography, type ThemeColor } from '@/constants/theme';
import { CHAPTER_CONTENT_LEGEND_ORDER, getChapterContentIndicator } from '@/domain/content-type';
import { useTheme } from '@/hooks/use-theme';
import type { ChapterItem } from '@/types/book';
import type { ContentTypeIndicator } from '@/types/content-type';
import { getChapterGridColumns } from '@/utils/chapter-grid-columns';

const CONTENT_TYPE_COLORS: Record<
  ContentTypeIndicator,
  { background: ThemeColor; foreground: ThemeColor }
> = {
  both: { background: 'badgeBothBackground', foreground: 'badgeBothForeground' },
  text: { background: 'badgeTextBackground', foreground: 'badgeTextForeground' },
  audio: { background: 'badgeAudioBackground', foreground: 'badgeAudioForeground' },
};

type ChapterGridProps = {
  chapters: ChapterItem[];
  loading?: boolean;
  onChapterPress?: (chapter: ChapterItem) => void;
  /** The chapter being read, drawn highlighted. */
  selectedChapter?: number;
  /** Reports where the selected chapter's cell sits, as a y offset within the grid. */
  onSelectedChapterLayout?: (y: number) => void;
};

const CELL_PADDING_HORIZONTAL = 4;
const CELL_BORDER_WIDTH = 1;
const CELL_LABEL_FONT_SIZE = 16;

function getCellSize(gridWidth: number, columns: number): number {
  return (gridWidth - (columns - 1) * BookLayout.chapterGap) / columns;
}

function isChapterAvailable(chapter: ChapterItem): boolean {
  return chapter.available !== false;
}

/** The content color a cell shows. Unavailable cells show none. */
function getCellColorIndicator(chapter: ChapterItem): ContentTypeIndicator | null {
  return isChapterAvailable(chapter) ? getChapterContentIndicator(chapter) : null;
}

/** Legend entries for the colors cells actually show. */
function getPresentContentIndicators(chapters: ChapterItem[]): ContentTypeIndicator[] {
  const present = new Set<ContentTypeIndicator>();
  for (const chapter of chapters) {
    const indicator = getCellColorIndicator(chapter);
    if (indicator) present.add(indicator);
  }
  return CHAPTER_CONTENT_LEGEND_ORDER.filter((indicator) => present.has(indicator));
}

type CellColors = { fill: ThemeColor; border: ThemeColor; label: ThemeColor };

/**
 * A cell's colors. The selected chapter inverts its usual colors: its label color becomes a solid
 * fill with no visible border, and the label takes the fill color.
 */
function getCellColors(
  available: boolean,
  indicator: ContentTypeIndicator | null,
  selected: boolean,
): CellColors {
  if (!available) {
    return { fill: 'backgroundSelected', border: 'border', label: 'textLabel' };
  }
  if (indicator) {
    const { background, foreground } = CONTENT_TYPE_COLORS[indicator];
    return selected
      ? { fill: foreground, border: foreground, label: background }
      : { fill: background, border: foreground, label: foreground };
  }
  return selected
    ? { fill: 'chapterSelected', border: 'chapterSelected', label: 'backgroundElement' }
    : { fill: 'backgroundElement', border: 'border', label: 'text' };
}

function getChapterAccessibilityLabel(
  chapter: ChapterItem,
  available: boolean,
  indicator: ContentTypeIndicator | null,
  t: (key: string, options: { number: number }) => string,
): string {
  if (!available) {
    return t('accessibility.chapterUnavailable', { number: chapter.number });
  }
  if (indicator === 'both') {
    return t('accessibility.chapterBoth', { number: chapter.number });
  }
  if (indicator === 'text') {
    return t('accessibility.chapterText', { number: chapter.number });
  }
  if (indicator === 'audio') {
    return t('accessibility.chapterAudio', { number: chapter.number });
  }
  return t('accessibility.chapter', { number: chapter.number });
}

export function ChapterGrid({
  chapters,
  loading = false,
  onChapterPress,
  selectedChapter,
  onSelectedChapterLayout,
}: ChapterGridProps) {
  const theme = useTheme();
  const { t } = useTranslation('books');
  const { t: tl } = useTranslation('library');
  const { fontScale } = useWindowDimensions();
  const [gridWidth, setGridWidth] = useState(0);

  const columns = getChapterGridColumns({
    gridWidth,
    gap: BookLayout.chapterGap,
    maxColumns: BookLayout.chapterColumns,
    maxChapterNumber: Math.max(0, ...chapters.map((chapter) => chapter.number)),
    fontSize: CELL_LABEL_FONT_SIZE,
    fontScale,
    cellInset: 2 * (CELL_PADDING_HORIZONTAL + CELL_BORDER_WIDTH),
  });
  const cellSize = gridWidth > 0 ? getCellSize(gridWidth, columns) : 0;
  const legendIndicators = getPresentContentIndicators(chapters);

  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="small" color={theme.iconPrimary} />
      </View>
    );
  }

  if (chapters.length === 0) {
    return null;
  }

  return (
    <View
      style={[
        styles.container,
        legendIndicators.length > 0 ? { gap: BookLayout.chapterLegendGap } : null,
      ]}
      onLayout={(event) => {
        const width = event.nativeEvent.layout.width;
        if (width > 0) setGridWidth(width);
      }}>
      <View style={[styles.grid, { gap: BookLayout.chapterGap }]}>
        {cellSize > 0
          ? chapters.map((chapter) => {
              const available = isChapterAvailable(chapter);
              const indicator = getCellColorIndicator(chapter);
              const selected = chapter.number === selectedChapter;
              const colors = getCellColors(available, indicator, selected);

              return (
                <Pressable
                  key={chapter.number}
                  style={({ pressed }) => [
                    styles.cell,
                    {
                      width: cellSize,
                      backgroundColor: theme[colors.fill],
                      borderColor: theme[colors.border],
                      opacity: available ? (pressed ? 0.85 : 1) : 1,
                    },
                  ]}
                  onPress={available ? () => onChapterPress?.(chapter) : undefined}
                  disabled={!available}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !available, selected }}
                  onLayout={
                    selected && onSelectedChapterLayout
                      ? (event) => onSelectedChapterLayout(event.nativeEvent.layout.y)
                      : undefined
                  }
                  accessibilityLabel={getChapterAccessibilityLabel(
                    chapter,
                    available,
                    indicator,
                    t,
                  )}>
                  <Text
                    style={[
                      styles.cellLabel,
                      selected ? styles.cellLabelSelected : null,
                      { color: theme[colors.label] },
                    ]}
                    numberOfLines={1}>
                    {chapter.number}
                  </Text>
                </Pressable>
              );
            })
          : null}
      </View>
      {legendIndicators.length > 0 ? (
        <View style={styles.legend}>
          {legendIndicators.map((indicator) => {
            const colors = CONTENT_TYPE_COLORS[indicator];
            const label = indicator === 'both' ? tl('legend.both') : tl(`content.${indicator}`);

            return (
              <View
                key={indicator}
                style={[
                  styles.legendChip,
                  {
                    backgroundColor: theme[colors.background],
                    borderColor: theme[colors.foreground],
                  },
                ]}>
                <Text style={[styles.legendLabel, { color: theme.text }]}>{label}</Text>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: '100%',
  },
  cell: {
    minHeight: BookLayout.chapterCellMinHeight,
    paddingVertical: BookLayout.chapterCellPadding,
    paddingHorizontal: CELL_PADDING_HORIZONTAL,
    borderRadius: BookLayout.chapterCellRadius,
    borderWidth: CELL_BORDER_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellLabel: {
    fontSize: CELL_LABEL_FONT_SIZE,
    fontWeight: '500',
    lineHeight: 20,
    textAlign: 'center',
    flexShrink: 0,
  },
  cellLabelSelected: {
    fontWeight: '700',
  },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: BookLayout.chapterLegendItemGap,
  },
  legendChip: {
    padding: BookLayout.chapterLegendChipPadding,
    borderRadius: BookLayout.chapterLegendChipRadius,
    borderWidth: BookLayout.chapterLegendChipBorderWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  legendLabel: {
    ...Typography.bodyXs,
    fontWeight: '500',
  },
  loading: {
    paddingVertical: 24,
    alignItems: 'center',
    width: '100%',
  },
});
