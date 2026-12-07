/** A digit's width in ems, a little over the system font's so a label never just misses fitting. */
const DIGIT_WIDTH_EM = 0.65;

type ChapterGridColumnsOptions = {
  gridWidth: number;
  gap: number;
  maxColumns: number;
  /** The highest chapter number, whose label is the widest. */
  maxChapterNumber: number;
  fontSize: number;
  /** The system text size multiplier, such as iOS Larger Text. */
  fontScale: number;
  /** Padding and border on both sides of the label, together. */
  cellInset: number;
};

/**
 * The most columns, up to `maxColumns`, whose cells still fit the widest chapter number on one
 * line, so large system text drops columns instead of cutting numbers off.
 */
export function getChapterGridColumns({
  gridWidth,
  gap,
  maxColumns,
  maxChapterNumber,
  fontSize,
  fontScale,
  cellInset,
}: ChapterGridColumnsOptions): number {
  const digits = String(Math.max(1, Math.floor(maxChapterNumber))).length;
  const minCellWidth = digits * fontSize * DIGIT_WIDTH_EM * fontScale + cellInset;
  const fitting = Math.floor((gridWidth + gap) / (minCellWidth + gap));
  return Math.min(maxColumns, Math.max(1, fitting));
}
