import { BookLayout } from '@/constants/theme';

/** Widest digit of the chapter label font as a share of its size, rounded up for safety. */
const DIGIT_WIDTH_EM = 0.62;
const CELL_BORDER_WIDTH = 1;

/**
 * How many chapter cells fit in one row of `gridWidth`: up to the design's column count, but each
 * cell stays wide enough to show the longest chapter number in full at the system `fontScale`.
 */
export function getChapterColumns(
  gridWidth: number,
  fontScale: number,
  maxChapterNumber: number,
): number {
  const digits = String(Math.max(1, Math.trunc(maxChapterNumber))).length;
  const labelWidth = digits * DIGIT_WIDTH_EM * BookLayout.chapterLabelSize * fontScale;
  const cellWidth = labelWidth + 2 * (BookLayout.chapterCellPaddingH + CELL_BORDER_WIDTH);
  const gap = BookLayout.chapterGap;
  const fitting = Math.floor((gridWidth + gap) / (cellWidth + gap));
  return Math.min(BookLayout.chapterColumns, Math.max(1, fitting));
}
