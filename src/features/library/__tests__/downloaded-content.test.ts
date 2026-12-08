import { beforeEach, describe, expect, it, vi } from 'vitest';

import { loadOfflineAudioChapterNumbers } from '@/features/downloads/offline-audio';
import { loadOfflineChapterNumbers } from '@/features/downloads/offline-scripture';
import { withDownloadedContent } from '@/features/library/downloaded-content';

// The database layer loads expo-sqlite, which can't run under Vitest.
vi.mock('@/db', () => ({}));
vi.mock('@/features/downloads/offline-scripture', () => ({
  loadOfflineChapterNumbers: vi.fn(),
}));
vi.mock('@/features/downloads/offline-audio', () => ({
  loadOfflineAudioChapterNumbers: vi.fn(),
}));

const chapters = [{ number: 1 }, { number: 2 }, { number: 3 }, { number: 4, available: false }];

beforeEach(() => {
  vi.mocked(loadOfflineChapterNumbers).mockResolvedValue([1, 2]);
  vi.mocked(loadOfflineAudioChapterNumbers).mockResolvedValue([2, 3]);
});

describe('withDownloadedContent', () => {
  it('marks each chapter with the text and audio on the device', async () => {
    await expect(withDownloadedContent('en', 'gen', chapters)).resolves.toEqual([
      { number: 1, hasText: true, hasAudio: false },
      { number: 2, hasText: true, hasAudio: true },
      { number: 3, hasText: false, hasAudio: true },
      { number: 4, available: false, hasText: false, hasAudio: false },
    ]);
  });

  it('leaves chapters unmarked when the local lookup fails', async () => {
    vi.mocked(loadOfflineAudioChapterNumbers).mockRejectedValue(new Error('no database'));

    await expect(withDownloadedContent('en', 'gen', chapters)).resolves.toEqual(chapters);
  });
});
