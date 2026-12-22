import { beforeEach, describe, expect, it, vi } from 'vitest';

import { downloadRenderedContentToFile } from '@/api/content-fetch';
import { listAudioChaptersForBook, upsertAudioBookWithChapters } from '@/db';
import type { AudioChapterRecord } from '@/db';
import { DOWNLOAD_COMPLETED } from '@/domain/downloads';
import { toDownloadFailure } from '@/features/downloads/failures';
import { downloadBookAudio, downloadChapterAudio } from '@/features/downloads/offline-audio';

/** Fake disk: file uri → byte size. */
const disk = new Map<string, number>();
let freeBytes = Number.POSITIVE_INFINITY;

const { writeFakeFile } = vi.hoisted(() => ({
  writeFakeFile: async (_url: string, file: { uri: string }) => {
    disk.set(file.uri, 100);
    return 100;
  },
}));

vi.mock('react-native', () => ({
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => {} }) },
}));

vi.mock('expo-file-system', () => ({
  File: class {
    constructor(readonly uri: string) {}
    get exists() {
      return disk.has(this.uri);
    }
    get size() {
      return disk.get(this.uri) ?? 0;
    }
  },
  Paths: {
    get availableDiskSpace() {
      return freeBytes;
    },
  },
}));

vi.mock('@/api/offline-storage', async () => {
  const { File } = await import('expo-file-system');
  return {
    deleteFileAndTemp: vi.fn(),
    ensureOfflineAudioDirectory: vi.fn(),
    ensureOfflineRootExists: vi.fn(async () => {}),
    getChapterCueFile: (_lang: string, book: string, chapter: number) =>
      new File(`${book}/${chapter}.cue`),
    getChapterMp3File: (_lang: string, book: string, chapter: number) =>
      new File(`${book}/${chapter}.mp3`),
    getOfflineAudioDirectory: vi.fn(),
  };
});

vi.mock('@/api/content-fetch', () => ({
  downloadRenderedContentToFile: vi.fn(writeFakeFile),
}));

vi.mock('@/api/catalog', () => ({
  catalogApi: {
    getBookAudioFiles: vi.fn(async () => []),
    getChapterAudioFiles: vi.fn(async () => []),
  },
}));

vi.mock('@/domain/audio-manifest', () => ({
  parseBookAudioManifest: () => ({
    bookName: 'Deuteronomy',
    chapters: [1, 2, 3].map((chapter) => ({
      chapter,
      mp3Url: `https://example.test/${chapter}.mp3`,
      mp3ByteSize: 100,
      cueUrl: `https://example.test/${chapter}.cue`,
      cueByteSize: 10,
    })),
  }),
  parseLanguageAudioManifests: vi.fn(),
  pickChapterAudioFiles: () => ({
    mp3Url: 'https://example.test/3.mp3',
    cueUrl: 'https://example.test/3.cue',
  }),
}));

vi.mock('@/db', () => ({
  deleteAudioBook: vi.fn(),
  getAudioBookRecord: vi.fn(),
  listAudioChaptersForBook: vi.fn(async (): Promise<AudioChapterRecord[]> => []),
  listDownloadedAudioBooksForLanguage: vi.fn(),
  listDownloadedAudioBookSlugs: vi.fn(),
  markAudioBookComplete: vi.fn(),
  upsertAudioBookWithChapters: vi.fn(async () => {}),
}));

function lastSavedBook() {
  const calls = vi.mocked(upsertAudioBookWithChapters).mock.calls;
  return calls.at(-1)?.[0];
}

describe('downloadBookAudio after a killed download', () => {
  beforeEach(() => {
    disk.clear();
    vi.clearAllMocks();
  });

  it('records chapters left on disk with no row when nothing is left to fetch', async () => {
    for (const chapter of [1, 2, 3]) {
      disk.set(`DEU/${chapter}.mp3`, 1000);
      disk.set(`DEU/${chapter}.cue`, 50);
    }

    await expect(downloadBookAudio('en', 'DEU')).resolves.toBe(DOWNLOAD_COMPLETED);

    const saved = lastSavedBook();
    expect(saved?.chapters.map((chapter) => chapter.chapterNumber)).toEqual([1, 2, 3]);
    expect(saved?.byteSize).toBe(3 * 1050);
    expect(saved?.isComplete).toBe(true);
  });

  it('records chapters left on disk alongside the ones the resumed run fetches', async () => {
    disk.set('DEU/1.mp3', 1000);
    disk.set('DEU/2.mp3', 1000);
    disk.set('DEU/2.cue', 50);
    vi.mocked(listAudioChaptersForBook).mockResolvedValue([
      {
        chapterNumber: 2,
        mp3Path: 'DEU/2.mp3',
        cuePath: 'DEU/2.cue',
        mp3ByteSize: 1000,
        cueByteSize: 50,
      },
    ]);

    await expect(downloadBookAudio('en', 'DEU')).resolves.toBe(DOWNLOAD_COMPLETED);

    const saved = lastSavedBook();
    expect(saved?.chapters).toEqual([
      { chapterNumber: 1, mp3Path: 'DEU/1.mp3', cuePath: null, mp3ByteSize: 1000, cueByteSize: 0 },
      {
        chapterNumber: 2,
        mp3Path: 'DEU/2.mp3',
        cuePath: 'DEU/2.cue',
        mp3ByteSize: 1000,
        cueByteSize: 50,
      },
      {
        chapterNumber: 3,
        mp3Path: 'DEU/3.mp3',
        cuePath: 'DEU/3.cue',
        mp3ByteSize: 100,
        cueByteSize: 100,
      },
    ]);
    expect(saved?.byteSize).toBe(1000 + 1050 + 200);
    expect(saved?.isComplete).toBe(true);
  });
});

describe('downloadChapterAudio after a killed book download', () => {
  beforeEach(() => {
    disk.clear();
    vi.clearAllMocks();
  });

  it('records the chapters left on disk with the one it fetches', async () => {
    for (const chapter of [1, 2]) {
      disk.set(`DEU/${chapter}.mp3`, 1000);
      disk.set(`DEU/${chapter}.cue`, 50);
    }

    await expect(downloadChapterAudio('en', 'DEU', 3)).resolves.toBe(DOWNLOAD_COMPLETED);

    const saved = lastSavedBook();
    expect(saved?.chapters.map((chapter) => chapter.chapterNumber)).toEqual([1, 2, 3]);
    expect(saved?.byteSize).toBe(2 * 1050 + 200);
  });
});

describe('downloadBookAudio without enough storage', () => {
  beforeEach(() => {
    disk.clear();
    freeBytes = Number.POSITIVE_INFINITY;
    vi.clearAllMocks();
    vi.mocked(downloadRenderedContentToFile).mockImplementation(writeFakeFile);
  });

  it('fails as out of storage before fetching when the chapters will not fit', async () => {
    freeBytes = 200;

    const failure = await downloadBookAudio('en', 'DEU').catch(toDownloadFailure);

    expect(failure).toEqual({ reason: 'out-of-storage' });
    expect(downloadRenderedContentToFile).not.toHaveBeenCalled();
  });

  it('fails as out of storage, keeping the saved chapters, when the disk fills mid-download', async () => {
    vi.mocked(downloadRenderedContentToFile).mockImplementation(async (url, file) => {
      if (url.endsWith('/3.mp3')) {
        throw new Error(
          'Unable to download a file: write failed: ENOSPC (No space left on device)',
        );
      }
      return writeFakeFile(url, file);
    });

    const failure = await downloadBookAudio('en', 'DEU').catch(toDownloadFailure);

    expect(failure).toEqual({ reason: 'out-of-storage' });
    const saved = lastSavedBook();
    expect(saved?.chapters.map((chapter) => chapter.chapterNumber)).toEqual([1, 2]);
    expect(saved?.isComplete).toBe(false);
  });
});
