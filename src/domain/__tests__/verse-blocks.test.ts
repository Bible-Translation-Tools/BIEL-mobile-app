import { describe, expect, it } from 'vitest';

import { MAX_VERSES_PER_BLOCK, splitVerseBlocks } from '@/domain/verse-blocks';
import type { ScriptureVerse } from '@/types/reading';

function verses(count: number, startsOnNewLine: (number: number) => boolean): ScriptureVerse[] {
  return Array.from({ length: count }, (_, index) => ({
    number: index + 1,
    lines: [{ indentLevel: 0, parts: [{ type: 'text', text: `verse ${index + 1}` }] }],
    startsOnNewLine: startsOnNewLine(index + 1),
  }));
}

const numbers = (blocks: ScriptureVerse[][]) => blocks.map((block) => block.map((v) => v.number));

describe('splitVerseBlocks', () => {
  it('keeps a short paragraph in one block', () => {
    expect(numbers(splitVerseBlocks(verses(5, () => true)))).toEqual([[1, 2, 3, 4, 5]]);
  });

  it('splits a long poem into blocks of at most the maximum, keeping every verse in order', () => {
    const poem = verses(176, () => true);
    const blocks = splitVerseBlocks(poem);
    expect(blocks.every((block) => block.length <= MAX_VERSES_PER_BLOCK)).toBe(true);
    expect(blocks.flat()).toEqual(poem);
  });

  it('breaks only before a verse that starts on its own line', () => {
    const max = MAX_VERSES_PER_BLOCK;
    const blocks = splitVerseBlocks(verses(max + 3, (number) => number === max + 3));
    expect(numbers(blocks).map((block) => block[0])).toEqual([1, max + 3]);
  });

  it('leaves running prose whole however long it is', () => {
    expect(splitVerseBlocks(verses(40, () => false))).toHaveLength(1);
  });
});
