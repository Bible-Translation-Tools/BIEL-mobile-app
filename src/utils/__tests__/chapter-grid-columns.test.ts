import { describe, expect, it } from 'vitest';

import { getChapterGridColumns } from '@/utils/chapter-grid-columns';

const base = {
  gridWidth: 358,
  gap: 6,
  maxColumns: 6,
  maxChapterNumber: 150,
  fontSize: 16,
  fontScale: 1,
  cellInset: 10,
};

describe('getChapterGridColumns', () => {
  it('keeps the full column count at the default text size', () => {
    expect(getChapterGridColumns(base)).toBe(6);
  });

  it('drops columns when large text would cut off three-digit chapters', () => {
    expect(getChapterGridColumns({ ...base, fontScale: 2 })).toBe(4);
    expect(getChapterGridColumns({ ...base, fontScale: 3.1 })).toBe(3);
  });

  it('keeps more columns for books without three-digit chapters', () => {
    expect(getChapterGridColumns({ ...base, maxChapterNumber: 50, fontScale: 2 })).toBe(6);
  });

  it('always leaves at least one column', () => {
    expect(getChapterGridColumns({ ...base, gridWidth: 20, fontScale: 3.1 })).toBe(1);
  });
});
