import { describe, expect, it } from 'vitest';

import { getChapterColumns } from '@/domain/chapter-grid';

const GRID_WIDTH = 380;
const GAP = 6;
/** Roboto Medium digits are 0.5625em wide; a 3-digit label at 16pt is about 27pt. */
const DIGIT_WIDTH_EM = 0.5625;
/** Horizontal padding plus border on both sides of a cell. */
const CELL_INSET = 10;

function cellWidth(columns: number) {
  return (GRID_WIDTH - (columns - 1) * GAP) / columns;
}

function labelWidth(digits: number, fontScale: number) {
  return digits * DIGIT_WIDTH_EM * 16 * fontScale;
}

describe('getChapterColumns', () => {
  it('uses the design six columns at the default font size', () => {
    expect(getChapterColumns(GRID_WIDTH, 1, 150)).toBe(6);
    expect(getChapterColumns(GRID_WIDTH, 1, 28)).toBe(6);
  });

  it('drops columns so three-digit chapters fit at large font sizes', () => {
    for (const fontScale of [2, 3.1]) {
      const columns = getChapterColumns(GRID_WIDTH, fontScale, 150);
      expect(columns).toBeLessThan(6);
      expect(cellWidth(columns) - CELL_INSET).toBeGreaterThan(labelWidth(3, fontScale));
    }
  });

  it('keeps more columns for short chapter numbers than for long ones', () => {
    expect(getChapterColumns(GRID_WIDTH, 2, 9)).toBeGreaterThan(
      getChapterColumns(GRID_WIDTH, 2, 150),
    );
  });

  it('never goes below one column', () => {
    expect(getChapterColumns(40, 3.1, 150)).toBe(1);
    expect(getChapterColumns(0, 1, 150)).toBe(1);
  });
});
