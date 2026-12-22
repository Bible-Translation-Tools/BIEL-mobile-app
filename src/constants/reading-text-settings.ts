export const READING_TEXT_DEFAULTS = {
  baseFontSize: 18,
  baseFootnoteMarkerFontSize: 22.5,
} as const;

const VERSE_NUMBER_FONT_SIZE_DEFAULT = 20;
const VERSE_NUMBER_FONT_SIZE_MIN = 16;
const VERSE_NUMBER_FONT_SIZE_MAX = 32;
const VERSE_NUMBER_FONT_SIZE_STEP = 2;

export const TEXT_SIZE_LEVEL_MIN = -5;
export const TEXT_SIZE_LEVEL_MAX = 10;
export const TEXT_SIZE_LEVEL_DEFAULT = 0;
const TEXT_SIZE_STEP = 2;

export const LINE_HEIGHT_LEVEL_MIN = -3;
export const LINE_HEIGHT_LEVEL_MAX = 3;
export const LINE_HEIGHT_LEVEL_DEFAULT = 0;
const LINE_HEIGHT_STEP = 4;
const LINE_HEIGHT_MIN_RATIO = 4 / 3;
/** Fits the verse numbers, which stay at 16px when the text gets smaller. */
const LINE_HEIGHT_MIN = 20;

export function fontSizeForLevel(level: number): number {
  return READING_TEXT_DEFAULTS.baseFontSize + level * TEXT_SIZE_STEP;
}

export function lineHeightForLevel(level: number, fontSize: number): number {
  const spacing = (level - LINE_HEIGHT_LEVEL_MIN) * LINE_HEIGHT_STEP;
  return Math.max(LINE_HEIGHT_MIN, fontSize * LINE_HEIGHT_MIN_RATIO + spacing);
}

export function verseNumberFontSizeForLevel(textSizeLevel: number): number {
  const size = VERSE_NUMBER_FONT_SIZE_DEFAULT + textSizeLevel * VERSE_NUMBER_FONT_SIZE_STEP;
  return Math.min(VERSE_NUMBER_FONT_SIZE_MAX, Math.max(VERSE_NUMBER_FONT_SIZE_MIN, size));
}
