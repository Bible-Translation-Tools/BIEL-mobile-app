import type { ScriptureVerse } from '@/types/reading';

/**
 * The most verses one native text block holds. Android builds each text block's styled string in
 * time that grows faster than its span count, so Psalm 119 (176 verses in one paragraph) held the
 * UI thread for seconds when it mounted.
 */
export const MAX_VERSES_PER_BLOCK = 16;

/**
 * Splits a paragraph's verses into text blocks of at most `MAX_VERSES_PER_BLOCK`, breaking only
 * before a verse that starts on its own line, so stacking the blocks reads the same as one block.
 * A paragraph with no such verse stays whole.
 */
export function splitVerseBlocks(verses: ScriptureVerse[]): ScriptureVerse[][] {
  const blocks: ScriptureVerse[][] = [];
  let block: ScriptureVerse[] = [];
  for (const verse of verses) {
    if (block.length >= MAX_VERSES_PER_BLOCK && verse.startsOnNewLine) {
      blocks.push(block);
      block = [];
    }
    block.push(verse);
  }
  if (block.length > 0) blocks.push(block);
  return blocks;
}
