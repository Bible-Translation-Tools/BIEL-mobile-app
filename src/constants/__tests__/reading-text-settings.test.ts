import { describe, expect, it } from 'vitest';

import {
  fontSizeForLevel,
  LINE_HEIGHT_LEVEL_MAX,
  LINE_HEIGHT_LEVEL_MIN,
  lineHeightForLevel,
  TEXT_SIZE_LEVEL_DEFAULT,
  TEXT_SIZE_LEVEL_MAX,
  TEXT_SIZE_LEVEL_MIN,
  verseNumberFontSizeForLevel,
} from '@/constants/reading-text-settings';

function range(min: number, max: number): number[] {
  return Array.from({ length: max - min + 1 }, (_, index) => min + index);
}

const TEXT_SIZE_LEVELS = range(TEXT_SIZE_LEVEL_MIN, TEXT_SIZE_LEVEL_MAX);
const LINE_HEIGHT_LEVELS = range(LINE_HEIGHT_LEVEL_MIN, LINE_HEIGHT_LEVEL_MAX);

function lineHeightsAt(textSizeLevel: number): number[] {
  const fontSize = fontSizeForLevel(textSizeLevel);
  return LINE_HEIGHT_LEVELS.map((level) => lineHeightForLevel(level, fontSize));
}

describe('reading line height', () => {
  it('leaves room between lines at every text size and line height', () => {
    const tooTight = TEXT_SIZE_LEVELS.flatMap((textSizeLevel) => {
      const fontSize = fontSizeForLevel(textSizeLevel);
      const verseNumberFontSize = verseNumberFontSizeForLevel(textSizeLevel);
      return lineHeightsAt(textSizeLevel)
        .filter((height) => height < fontSize * 1.3 || height < verseNumberFontSize * 1.15)
        .map((height) => `${fontSize}px text on ${height}px lines`);
    });

    expect(tooTight).toEqual([]);
  });

  it('runs from 24 to 48px at the default text size', () => {
    expect(lineHeightsAt(TEXT_SIZE_LEVEL_DEFAULT)).toEqual([24, 28, 32, 36, 40, 44, 48]);
  });

  it('grows with every step at the largest text size', () => {
    const heights = lineHeightsAt(TEXT_SIZE_LEVEL_MAX);

    expect(heights.every((height, index) => index === 0 || height > heights[index - 1])).toBe(true);
  });
});
