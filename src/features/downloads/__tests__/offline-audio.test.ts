import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { catalogApi } from '@/api/catalog';
import { downloadRenderedContentToFile } from '@/api/content-fetch';
import {
  getAudioBookRecord,
  initDatabase,
  listAudioChaptersForBook,
  upsertAudioBookWithChapters,
} from '@/db';
import { getDb } from '@/db/connection';
import { parseLanguageAudioManifests } from '@/domain/audio-manifest';
import { DOWNLOAD_CANCELLED, DOWNLOAD_COMPLETED } from '@/domain/downloads';
import { toDownloadFailure } from '@/features/downloads/failures';
import {
  downloadBookAudio,
  downloadChapterAudio,
  downloadLanguageAudio,
} from '@/features/downloads/offline-audio';
import { rejectOnAbort } from '@/utils/run-with-concurrency';

/** Fake disk: file uri → byte size. */
const disk = new Map<string, number>();
let freeBytes = Number.POSITIVE_INFINITY;
let manifestChapters = [1, 2, 3];

const { platform, writeFakeFile } = vi.hoisted(() => ({
  platform: { OS: 'android' },
  writeFakeFile: async (_url: string, file: { uri: string }) => {
    disk.set(file.uri, 100);
    return 100;
  },
}));

vi.mock('react-native', () => ({
  Platform: platform,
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
    getLanguageAudioFiles: vi.fn(async () => []),
    getChapterAudioFiles: vi.fn(async () => []),
  },
}));

vi.mock('@/domain/audio-manifest', () => ({
  parseBookAudioManifest: () => ({
    bookName: 'Deuteronomy',
    chapters: manifestChapters.map((chapter) => ({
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

vi.mock('expo-sqlite', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  type Param = string | number | null;

  /** In-memory SQLite. Each call yields first, so overlapping callers interleave as on a device. */
  class FakeDatabase {
    private readonly db = new DatabaseSync(':memory:');

    async execAsync(sql: string) {
      await new Promise(setImmediate);
      this.db.exec(sql);
    }

    async runAsync(sql: string, ...params: (Param | Param[])[]) {
      await new Promise(setImmediate);
      const { lastInsertRowid } = this.db.prepare(sql).run(...params.flat());
      return { lastInsertRowId: Number(lastInsertRowid) };
    }

    async getFirstAsync(sql: string, ...params: Param[]) {
      await new Promise(setImmediate);
      return this.db.prepare(sql).get(...params) ?? null;
    }

    async getAllAsync(sql: string, ...params: Param[]) {
      await new Promise(setImmediate);
      return this.db.prepare(sql).all(...params);
    }

    async withTransactionAsync(task: () => Promise<void>) {
      try {
        await this.execAsync('BEGIN');
        await task();
        await this.execAsync('COMMIT');
      } catch (err) {
        await this.execAsync('ROLLBACK');
        throw err;
      }
    }
  }

  return { openDatabaseAsync: async () => new FakeDatabase() };
});

async function savedBook() {
  const book = await getAudioBookRecord('en', 'DEU');
  const chapters = await listAudioChaptersForBook('en', 'DEU');
  return { chapters, byteSize: book?.byteSize, isComplete: book?.isComplete };
}

/** Rows for chapters 1 and 2 only: an mp3 and a cue of 100 bytes each. */
const FIRST_TWO_CHAPTERS_SAVED = {
  chapters: [{ chapterNumber: 1 }, { chapterNumber: 2 }],
  byteSize: 400,
  isComplete: false,
};

/** Keeps chapter 3's mp3 in flight until it is released, failed or aborted. */
function holdChapter3() {
  const held = Promise.withResolvers<void>();
  vi.mocked(downloadRenderedContentToFile).mockImplementation(async (url, file, options) => {
    if (url.endsWith('/3.mp3')) {
      await rejectOnAbort(held.promise, options?.signal);
    }
    return writeFakeFile(url, file);
  });
  return { release: held.resolve, fail: held.reject };
}

beforeAll(async () => {
  await initDatabase();
});

beforeEach(async () => {
  disk.clear();
  freeBytes = Number.POSITIVE_INFINITY;
  manifestChapters = [1, 2, 3];
  platform.OS = 'android';
  vi.clearAllMocks();
  vi.mocked(downloadRenderedContentToFile).mockImplementation(writeFakeFile);
  const db = await getDb();
  await db.execAsync('DELETE FROM languages'); // Cascades to the audio tables.
});

describe('downloadBookAudio saving chapters as they finish', () => {
  it('has rows for the finished chapters while another is still downloading', async () => {
    const chapter3 = holdChapter3();
    const download = downloadBookAudio('en', 'DEU');

    await vi.waitFor(async () => expect(await savedBook()).toMatchObject(FIRST_TWO_CHAPTERS_SAVED));

    chapter3.release();
    await expect(download).resolves.toBe(DOWNLOAD_COMPLETED);
  });

  it.each([
    {
      ending: 'a chapter fails',
      end: (chapter3: ReturnType<typeof holdChapter3>) => chapter3.fail(new Error('HTTP 500')),
      expected: { reason: 'missing-audio-chapters', chapters: [3] },
    },
    {
      ending: 'the download is cancelled',
      end: (_: ReturnType<typeof holdChapter3>, controller: AbortController) => controller.abort(),
      expected: DOWNLOAD_CANCELLED,
    },
  ])('keeps the finished chapters when $ending', async ({ end, expected }) => {
    const chapter3 = holdChapter3();
    const controller = new AbortController();
    const download = downloadBookAudio('en', 'DEU', { signal: controller.signal }).catch(
      toDownloadFailure,
    );
    await vi.waitFor(() => expect(disk.has('DEU/2.mp3')).toBe(true));

    end(chapter3, controller);

    expect(await download).toEqual(expected);
    expect(await savedBook()).toMatchObject(FIRST_TWO_CHAPTERS_SAVED);
  });

  it('records every chapter when they all finish at the same time', async () => {
    const allStarted = Promise.withResolvers<void>();
    let started = 0;
    vi.mocked(downloadRenderedContentToFile).mockImplementation(async (url, file) => {
      if (url.endsWith('.mp3')) {
        started += 1;
        if (started === 3) {
          allStarted.resolve();
        }
        await allStarted.promise;
      }
      return writeFakeFile(url, file);
    });

    await expect(downloadBookAudio('en', 'DEU')).resolves.toBe(DOWNLOAD_COMPLETED);

    expect(await savedBook()).toMatchObject({
      chapters: [{ chapterNumber: 1 }, { chapterNumber: 2 }, { chapterNumber: 3 }],
      byteSize: 600,
      isComplete: true,
    });
  });

  it('marks the book complete with the size of all its files', async () => {
    const mp3Bytes: Record<string, number> = { 'DEU/1.mp3': 1000, 'DEU/2.mp3': 2000 };
    vi.mocked(downloadRenderedContentToFile).mockImplementation(async (_url, file) => {
      const bytes = mp3Bytes[file.uri] ?? 30;
      disk.set(file.uri, bytes);
      return bytes;
    });

    await expect(downloadBookAudio('en', 'DEU')).resolves.toBe(DOWNLOAD_COMPLETED);

    const saved = await savedBook();
    expect(saved.byteSize).toBe(1000 + 2000 + 4 * 30);
    expect(saved.isComplete).toBe(true);
  });

  it('reports a chapter whose row cannot be saved as missing', async () => {
    const db = await getDb();
    await db.execAsync(
      `CREATE TRIGGER reject_chapter_3 BEFORE INSERT ON audio_chapters WHEN NEW.chapter_number = 3
       BEGIN SELECT RAISE(ABORT, 'row rejected'); END`,
    );

    try {
      const failure = await downloadBookAudio('en', 'DEU').catch(toDownloadFailure);

      expect(failure).toEqual({ reason: 'missing-audio-chapters', chapters: [3] });
      expect(disk.has('DEU/3.mp3')).toBe(true);
      expect(await savedBook()).toMatchObject(FIRST_TWO_CHAPTERS_SAVED);
    } finally {
      await db.execAsync('DROP TRIGGER reject_chapter_3');
    }
  });
});

describe('downloadBookAudio chapters in flight', () => {
  /** Holds every mp3 until released; returns how many are in flight. */
  function holdAllMp3s() {
    const held = Promise.withResolvers<void>();
    let inFlight = 0;
    vi.mocked(downloadRenderedContentToFile).mockImplementation(async (url, file) => {
      if (url.endsWith('.mp3')) {
        inFlight += 1;
        await held.promise;
      }
      return writeFakeFile(url, file);
    });
    return { inFlight: () => inFlight, release: held.resolve };
  }

  beforeEach(() => {
    manifestChapters = [1, 2, 3, 4, 5, 6, 7, 8];
  });

  it('starts every chapter at once on iOS, so they all finish while the app is suspended', async () => {
    platform.OS = 'ios';
    const mp3s = holdAllMp3s();
    const download = downloadBookAudio('en', 'DEU');

    await vi.waitFor(() => expect(mp3s.inFlight()).toBe(8));

    mp3s.release();
    await expect(download).resolves.toBe(DOWNLOAD_COMPLETED);
  });

  it('downloads three chapters at a time on Android', async () => {
    const mp3s = holdAllMp3s();
    const download = downloadBookAudio('en', 'DEU');

    await vi.waitFor(() => expect(mp3s.inFlight()).toBe(3));
    await new Promise(setImmediate);
    expect(mp3s.inFlight()).toBe(3);

    mp3s.release();
    await expect(download).resolves.toBe(DOWNLOAD_COMPLETED);
  });
});

describe('downloadBookAudio after a killed download', () => {
  it('records chapters left on disk with no row when nothing is left to fetch', async () => {
    for (const chapter of [1, 2, 3]) {
      disk.set(`DEU/${chapter}.mp3`, 1000);
      disk.set(`DEU/${chapter}.cue`, 50);
    }

    await expect(downloadBookAudio('en', 'DEU')).resolves.toBe(DOWNLOAD_COMPLETED);

    const saved = await savedBook();
    expect(saved.chapters.map((chapter) => chapter.chapterNumber)).toEqual([1, 2, 3]);
    expect(saved.byteSize).toBe(3 * 1050);
    expect(saved.isComplete).toBe(true);
  });

  it('records chapters left on disk alongside the ones the resumed run fetches', async () => {
    disk.set('DEU/1.mp3', 1000);
    disk.set('DEU/2.mp3', 1000);
    disk.set('DEU/2.cue', 50);
    await upsertAudioBookWithChapters({
      languageCode: 'en',
      bookSlug: 'DEU',
      bookName: 'Deuteronomy',
      byteSize: 1050,
      chapters: [
        {
          chapterNumber: 2,
          mp3Path: 'DEU/2.mp3',
          cuePath: 'DEU/2.cue',
          mp3ByteSize: 1000,
          cueByteSize: 50,
        },
      ],
    });

    await expect(downloadBookAudio('en', 'DEU')).resolves.toBe(DOWNLOAD_COMPLETED);

    const saved = await savedBook();
    expect(saved.chapters).toEqual([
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
    expect(saved.byteSize).toBe(1000 + 1050 + 200);
    expect(saved.isComplete).toBe(true);
  });
});

describe('downloadChapterAudio after a killed book download', () => {
  it('records the chapters left on disk with the one it fetches', async () => {
    for (const chapter of [1, 2]) {
      disk.set(`DEU/${chapter}.mp3`, 1000);
      disk.set(`DEU/${chapter}.cue`, 50);
    }

    await expect(downloadChapterAudio('en', 'DEU', 3)).resolves.toBe(DOWNLOAD_COMPLETED);

    const saved = await savedBook();
    expect(saved.chapters.map((chapter) => chapter.chapterNumber)).toEqual([1, 2, 3]);
    expect(saved.byteSize).toBe(2 * 1050 + 200);
  });
});

describe('downloadBookAudio without enough storage', () => {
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
    const saved = await savedBook();
    expect(saved.chapters.map((chapter) => chapter.chapterNumber)).toEqual([1, 2]);
    expect(saved.byteSize).toBe(400);
    expect(saved.isComplete).toBe(false);
  });
});

describe('downloadLanguageAudio', () => {
  /** Two books of three chapters, each mp3 and cue 100 bytes on the fake disk. */
  function twoBooks() {
    const book = (bookSlug: string, bookName: string) => ({
      bookSlug,
      bookName,
      chapters: [1, 2, 3].map((chapter) => ({
        chapter,
        mp3Url: `https://example.test/${bookSlug}/${chapter}.mp3`,
        mp3ByteSize: 100,
        cueUrl: `https://example.test/${bookSlug}/${chapter}.cue`,
        cueByteSize: 10,
      })),
    });
    vi.mocked(parseLanguageAudioManifests).mockReturnValue(
      new Map([
        ['RUT', book('RUT', 'Ruth')],
        ['JOL', book('JOL', 'Joel')],
      ]),
    );
  }

  /** Holds every mp3 until released; tracks which are in flight. */
  function holdAllMp3s() {
    const held = Promise.withResolvers<void>();
    const inFlight: string[] = [];
    vi.mocked(downloadRenderedContentToFile).mockImplementation(async (url, file, options) => {
      if (url.endsWith('.mp3')) {
        inFlight.push(url.replace('https://example.test/', ''));
        await rejectOnAbort(held.promise, options?.signal);
      }
      return writeFakeFile(url, file);
    });
    return { inFlight, release: held.resolve };
  }

  async function savedBooks() {
    return Promise.all(
      ['JOL', 'RUT'].map(async (slug) => ({
        slug,
        isComplete: (await getAudioBookRecord('en', slug))?.isComplete ?? false,
        chapters: (await listAudioChaptersForBook('en', slug)).length,
      })),
    );
  }

  beforeEach(() => {
    twoBooks();
  });

  it('starts every chapter of every book at once on iOS, without fetching each book', async () => {
    platform.OS = 'ios';
    const mp3s = holdAllMp3s();
    const download = downloadLanguageAudio('en');

    await vi.waitFor(() => expect(mp3s.inFlight).toHaveLength(6));
    expect(catalogApi.getBookAudioFiles).not.toHaveBeenCalled();

    mp3s.release();
    await expect(download).resolves.toBe(DOWNLOAD_COMPLETED);
    expect(await savedBooks()).toEqual([
      { slug: 'JOL', isComplete: true, chapters: 3 },
      { slug: 'RUT', isComplete: true, chapters: 3 },
    ]);
  });

  it('downloads one book at a time on Android', async () => {
    const mp3s = holdAllMp3s();
    const download = downloadLanguageAudio('en');

    await vi.waitFor(() => expect(mp3s.inFlight).toHaveLength(3));
    await new Promise(setImmediate);
    expect(mp3s.inFlight.every((url) => url.startsWith('JOL/'))).toBe(true);

    mp3s.release();
    await expect(download).resolves.toBe(DOWNLOAD_COMPLETED);
  });

  it('reports progress up to done when a book was already on disk', async () => {
    for (const chapter of [1, 2, 3]) {
      disk.set(`JOL/${chapter}.mp3`, 100);
    }
    const progress: number[] = [];

    await downloadLanguageAudio('en', { onProgress: (value) => progress.push(value) });

    expect(progress.at(-1)).toBe(1);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
  });

  it('on iOS, fails as out of storage before fetching when the books fit one by one but not together', async () => {
    platform.OS = 'ios';
    // Each book is 300 bytes of mp3; both together are 600.
    freeBytes = 450;

    const failure = await downloadLanguageAudio('en').catch(toDownloadFailure);

    expect(failure).toEqual({ reason: 'out-of-storage' });
    expect(downloadRenderedContentToFile).not.toHaveBeenCalled();
  });

  it('cancels the other books once the disk fills', async () => {
    platform.OS = 'ios';
    const held = Promise.withResolvers<void>();
    vi.mocked(downloadRenderedContentToFile).mockImplementation(async (url, file, options) => {
      if (url.endsWith('RUT/1.mp3')) {
        throw new Error('write failed: ENOSPC (No space left on device)');
      }
      if (url.includes('/JOL/') && url.endsWith('.mp3')) {
        await rejectOnAbort(held.promise, options?.signal);
      }
      return writeFakeFile(url, file);
    });

    const failure = await downloadLanguageAudio('en').catch(toDownloadFailure);

    expect(failure).toEqual({ reason: 'out-of-storage' });
    expect(await savedBooks()).toEqual([
      { slug: 'JOL', isComplete: false, chapters: 0 },
      { slug: 'RUT', isComplete: false, chapters: 2 },
    ]);
  });

  it('keeps the finished chapters of every book when cancelled', async () => {
    platform.OS = 'ios';
    const held = Promise.withResolvers<void>();
    vi.mocked(downloadRenderedContentToFile).mockImplementation(async (url, file, options) => {
      if (url.endsWith('/3.mp3')) {
        await rejectOnAbort(held.promise, options?.signal);
      }
      return writeFakeFile(url, file);
    });
    const controller = new AbortController();
    const download = downloadLanguageAudio('en', { signal: controller.signal });
    await vi.waitFor(async () =>
      expect((await savedBooks()).map((book) => book.chapters)).toEqual([2, 2]),
    );

    controller.abort();

    await expect(download).resolves.toBe(DOWNLOAD_CANCELLED);
    expect(await savedBooks()).toEqual([
      { slug: 'JOL', isComplete: false, chapters: 2 },
      { slug: 'RUT', isComplete: false, chapters: 2 },
    ]);
  });
});
