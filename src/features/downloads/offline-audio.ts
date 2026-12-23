import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import { catalogApi } from '@/api/catalog';
import { downloadRenderedContentToFile } from '@/api/content-fetch';
import {
  deleteFileAndTemp,
  ensureOfflineAudioDirectory,
  ensureOfflineRootExists,
  getChapterCueFile,
  getChapterMp3File,
  getOfflineAudioDirectory,
} from '@/api/offline-storage';
import type { AudioChapterRecord } from '@/db';
import {
  deleteAudioBook as deleteAudioBookRecord,
  getAudioBookRecord,
  listAudioChaptersForBook,
  listDownloadedAudioBooksForLanguage,
  listDownloadedAudioBookSlugs,
  markAudioBookComplete,
  saveAudioChapter,
  upsertAudioBookWithChapters,
} from '@/db';
import {
  parseBookAudioManifest,
  parseLanguageAudioManifests,
  pickChapterAudioFiles,
} from '@/domain/audio-manifest';
import { normalizeBookSlug } from '@/domain/book-slug';
import {
  averageProgress,
  DOWNLOAD_CANCELLED,
  DOWNLOAD_COMPLETED,
  isManifestFullyDownloaded,
  listMissingChapters,
  mergeChapterRecords,
  sumChapterBytes,
  sumManifestBytes,
} from '@/domain/downloads';
import type { AudioBookManifest, ResolvedChapterAudio } from '@/types/audio';
import type { AudioFile } from '@/types/catalog';
import type { DownloadOutcome } from '@/types/download';
import { createAbortError, isAbortError, runWithConcurrency } from '@/utils/run-with-concurrency';

import { isOutOfStorageError, missingAudioChaptersError, outOfStorageError } from './failures';

/**
 * Chapters downloaded at once. On iOS the transfers run in a background URLSession that keeps
 * going while the app is suspended, but JavaScript can't start more until the app runs again, so
 * every chapter is handed to iOS up front; iOS limits how many run at once per server. Android
 * keeps the app running in the background, so it downloads a few at a time.
 */
function audioChapterDownloadConcurrency(): number {
  return Platform.OS === 'ios' ? Infinity : 3;
}

/**
 * Books downloaded at once in a language download. On iOS every book starts up front, for the
 * same reason as its chapters: once the app is suspended, nothing starts the next book.
 */
function audioBookDownloadConcurrency(): number {
  return Platform.OS === 'ios' ? Infinity : 1;
}

export type DownloadProgressCallback = (progress: number) => void;

/** Dedupes overlapping language audio catalog requests per language code. */
const languageAudioFilesInflight = new Map<string, Promise<AudioFile[]>>();

async function fetchLanguageAudioFiles(languageCode: string): Promise<AudioFile[]> {
  const key = languageCode.toUpperCase();
  const inflight = languageAudioFilesInflight.get(key);
  if (inflight) {
    return inflight;
  }

  const request = catalogApi.getLanguageAudioFiles(languageCode).finally(() => {
    languageAudioFilesInflight.delete(key);
  });
  languageAudioFilesInflight.set(key, request);
  return request;
}

async function fetchLanguageAudioManifests(
  languageCode: string,
): Promise<Map<string, AudioBookManifest>> {
  return parseLanguageAudioManifests(await fetchLanguageAudioFiles(languageCode));
}

function isChapterMp3Available(
  languageCode: string,
  bookSlug: string,
  chapter: number,
  existing?: AudioChapterRecord,
): boolean {
  if (getChapterMp3File(languageCode, bookSlug, chapter).exists) {
    return true;
  }

  if (existing?.mp3Path && new File(existing.mp3Path).exists) {
    return true;
  }

  return false;
}

/**
 * Manifest chapters whose mp3 is at the standard path but has no record, as when the app was
 * killed mid-download. Downloads land under a temp name first, so a file there is complete.
 */
function readUnrecordedChaptersFromDisk(
  manifest: Pick<AudioBookManifest, 'chapters'>,
  languageCode: string,
  bookSlug: string,
  recorded: AudioChapterRecord[],
): AudioChapterRecord[] {
  const recordedNumbers = new Set(recorded.map((chapter) => chapter.chapterNumber));
  return manifest.chapters.flatMap(({ chapter }) => {
    if (recordedNumbers.has(chapter)) {
      return [];
    }
    const mp3File = getChapterMp3File(languageCode, bookSlug, chapter);
    if (!mp3File.exists) {
      return [];
    }
    const cueFile = getChapterCueFile(languageCode, bookSlug, chapter);
    return [
      {
        chapterNumber: chapter,
        mp3Path: mp3File.uri,
        cuePath: cueFile.exists ? cueFile.uri : null,
        mp3ByteSize: mp3File.size,
        cueByteSize: cueFile.exists ? cueFile.size : 0,
      },
    ];
  });
}

function manifestChapterNumbers(manifest: Pick<AudioBookManifest, 'chapters'>): number[] {
  return manifest.chapters.map((chapter) => chapter.chapter);
}

/** Manifest chapters whose mp3 is on disk, at the standard path or a recorded one. */
function listAvailableAudioChapters(
  manifest: Pick<AudioBookManifest, 'chapters'>,
  languageCode: string,
  bookSlug: string,
  chapterRecords: AudioChapterRecord[],
): Set<number> {
  return new Set(
    manifestChapterNumbers(manifest).filter((chapter) => {
      const existing = chapterRecords.find((record) => record.chapterNumber === chapter);
      return isChapterMp3Available(languageCode, bookSlug, chapter, existing);
    }),
  );
}

function isBookFullyDownloadedLocally(
  manifest: Pick<AudioBookManifest, 'chapters'>,
  languageCode: string,
  bookSlug: string,
  chapterRecords: AudioChapterRecord[],
): boolean {
  return isManifestFullyDownloaded(
    manifestChapterNumbers(manifest),
    listAvailableAudioChapters(manifest, languageCode, bookSlug, chapterRecords),
  );
}

function listMissingAudioChapters(
  manifest: Pick<AudioBookManifest, 'chapters'>,
  languageCode: string,
  bookSlug: string,
  chapterRecords: AudioChapterRecord[],
): number[] {
  return listMissingChapters(
    manifestChapterNumbers(manifest),
    listAvailableAudioChapters(manifest, languageCode, bookSlug, chapterRecords),
  );
}

/** Records one chapter and any others left on disk; the book stays incomplete until synced. */
async function saveChapterAudioRecord(
  languageCode: string,
  bookSlug: string,
  manifest: Pick<AudioBookManifest, 'bookName' | 'chapters'>,
  chapter: AudioChapterRecord,
): Promise<void> {
  const { bookName } = manifest;
  await saveAudioChapter({ languageCode, bookSlug, bookName, chapter });

  // Read after the save, so the scan skips the chapter just saved.
  const recorded = await listAudioChaptersForBook(languageCode, bookSlug);
  const leftovers = readUnrecordedChaptersFromDisk(manifest, languageCode, bookSlug, recorded);
  for (const leftover of leftovers) {
    await saveAudioChapter({ languageCode, bookSlug, bookName, chapter: leftover });
  }
}

/** Removes one chapter from the book's record, deleting the book when none remain. */
async function removeChapterAudioRecord(
  languageCode: string,
  bookSlug: string,
  chapterNumber: number,
): Promise<void> {
  const record = await getAudioBookRecord(languageCode, bookSlug);
  if (!record) return;

  const remaining = (await listAudioChaptersForBook(languageCode, bookSlug)).filter(
    (item) => item.chapterNumber !== chapterNumber,
  );

  if (remaining.length === 0) {
    await deleteAudioBookRecord(languageCode, bookSlug);
    return;
  }

  await upsertAudioBookWithChapters({
    languageCode,
    bookSlug,
    bookName: record.bookName,
    byteSize: sumChapterBytes(remaining),
    chapters: remaining,
    isComplete: false,
  });
}

export async function fetchBookAudioManifest(
  languageCode: string,
  bookSlug: string,
): Promise<AudioBookManifest> {
  const files = await catalogApi.getBookAudioFiles(languageCode, bookSlug);

  const canonicalSlug = normalizeBookSlug(bookSlug);
  const { bookName, chapters } = parseBookAudioManifest(files, canonicalSlug);

  return {
    bookSlug: canonicalSlug,
    bookName,
    chapters,
  };
}

export async function fetchLanguageAudioBooks(
  languageCode: string,
): Promise<Pick<AudioBookManifest, 'bookSlug' | 'bookName'>[]> {
  const manifests = await fetchLanguageAudioManifests(languageCode);

  return [...manifests.values()]
    .map(({ bookSlug, bookName }) => ({ bookSlug, bookName }))
    .sort((a, b) => a.bookSlug.localeCompare(b.bookSlug));
}

export async function fetchBookAudioTotalBytes(
  languageCode: string,
  bookSlug: string,
): Promise<number> {
  const manifest = await fetchBookAudioManifest(languageCode, bookSlug);
  return sumManifestBytes(manifest.chapters);
}

export async function loadDownloadedBookAudioByteSize(
  languageCode: string,
  bookSlug: string,
): Promise<number | null> {
  const record = await getAudioBookRecord(languageCode, bookSlug);
  return record?.byteSize ?? null;
}

export async function loadOfflineAudioChapterNumbers(
  languageCode: string,
  bookSlug: string,
): Promise<number[]> {
  const canonicalSlug = normalizeBookSlug(bookSlug);
  const numbers = new Set<number>();

  for (const chapter of await listAudioChaptersForBook(languageCode, canonicalSlug)) {
    numbers.add(chapter.chapterNumber);
  }

  const audioDir = getOfflineAudioDirectory(languageCode, canonicalSlug);
  if (audioDir.exists) {
    for (const entry of audioDir.list()) {
      const match = /^ch-(\d+)\.mp3$/i.exec(entry.name);
      if (match) {
        numbers.add(Number.parseInt(match[1], 10));
      }
    }
  }

  return [...numbers].sort((a, b) => a - b);
}

/** Local-only: reads the database and disk, never the network. */
export async function isBookAudioDownloaded(
  languageCode: string,
  bookSlug: string,
): Promise<boolean> {
  const canonicalSlug = normalizeBookSlug(bookSlug);
  const record = await getAudioBookRecord(languageCode, canonicalSlug);
  if (!record?.isComplete) return false;

  const chapters = await listAudioChaptersForBook(languageCode, canonicalSlug);
  return (
    chapters.length > 0 &&
    chapters.every((chapter) =>
      isChapterMp3Available(languageCode, canonicalSlug, chapter.chapterNumber, chapter),
    )
  );
}

/** Compares local files with the server manifest and marks the book complete when they match. */
async function syncBookAudioCompletion(
  languageCode: string,
  bookSlug: string,
  manifest?: Pick<AudioBookManifest, 'chapters'>,
): Promise<boolean> {
  const canonicalSlug = normalizeBookSlug(bookSlug);
  const [resolvedManifest, existingChapters] = await Promise.all([
    manifest ?? fetchBookAudioManifest(languageCode, canonicalSlug),
    listAudioChaptersForBook(languageCode, canonicalSlug),
  ]);

  const isComplete = isBookFullyDownloadedLocally(
    resolvedManifest,
    languageCode,
    canonicalSlug,
    existingChapters,
  );
  if (isComplete) {
    await markAudioBookComplete(languageCode, canonicalSlug);
  }
  return isComplete;
}

export async function loadOfflineChapterAudioUri(
  languageCode: string,
  bookSlug: string,
  chapter: number,
): Promise<string | null> {
  const canonicalSlug = normalizeBookSlug(bookSlug);
  const mp3File = getChapterMp3File(languageCode, canonicalSlug, chapter);
  if (mp3File.exists) {
    return mp3File.uri;
  }

  const chapters = await listAudioChaptersForBook(languageCode, canonicalSlug);
  const record = chapters.find((item) => item.chapterNumber === chapter);
  if (!record) return null;

  const file = new File(record.mp3Path);
  return file.exists ? file.uri : null;
}

export async function isChapterAudioDownloaded(
  languageCode: string,
  bookSlug: string,
  chapter: number,
): Promise<boolean> {
  return (await loadOfflineChapterAudioUri(languageCode, bookSlug, chapter)) != null;
}

export async function loadOfflineChapterCueText(
  languageCode: string,
  bookSlug: string,
  chapter: number,
): Promise<string | null> {
  const canonicalSlug = normalizeBookSlug(bookSlug);
  const cueFile = getChapterCueFile(languageCode, canonicalSlug, chapter);
  if (cueFile.exists) {
    return cueFile.text();
  }

  const chapters = await listAudioChaptersForBook(languageCode, canonicalSlug);
  const record = chapters.find((item) => item.chapterNumber === chapter);
  if (!record?.cuePath) return null;

  const file = new File(record.cuePath);
  return file.exists ? file.text() : null;
}

/** Downloads the cue file if there is one. Cue failures are ignored; only aborts propagate. */
async function downloadOptionalCueFile(
  cueUrl: string | undefined,
  cueFile: File,
  options?: { signal?: AbortSignal },
): Promise<{ cuePath: string | null; cueByteSize: number }> {
  if (!cueUrl) return { cuePath: null, cueByteSize: 0 };

  try {
    const cueByteSize = await downloadRenderedContentToFile(cueUrl, cueFile, options);
    return { cuePath: cueFile.uri, cueByteSize };
  } catch (err) {
    if (isAbortError(err)) {
      throw err;
    }
    return { cuePath: null, cueByteSize: 0 };
  }
}

function removePartialChapterAudioFiles(
  languageCode: string,
  bookSlug: string,
  chapter: number,
): void {
  deleteFileAndTemp(getChapterMp3File(languageCode, bookSlug, chapter));
  deleteFileAndTemp(getChapterCueFile(languageCode, bookSlug, chapter));
}

async function writeChapterAudioFiles(
  languageCode: string,
  bookSlug: string,
  chapterAudio: ResolvedChapterAudio,
  options?: { signal?: AbortSignal; onProgress?: (fraction: number) => void },
): Promise<AudioChapterRecord> {
  if (options?.signal?.aborted) {
    throw createAbortError();
  }

  const mp3File = getChapterMp3File(languageCode, bookSlug, chapterAudio.chapter);
  // Both start at once so iOS gets both transfers before the app may be suspended.
  const [mp3ByteSize, { cuePath, cueByteSize }] = await Promise.all([
    downloadRenderedContentToFile(chapterAudio.mp3Url, mp3File, {
      signal: options?.signal,
      onProgress: options?.onProgress,
    }),
    downloadOptionalCueFile(
      chapterAudio.cueUrl,
      getChapterCueFile(languageCode, bookSlug, chapterAudio.chapter),
      { signal: options?.signal },
    ),
  ]);

  return {
    chapterNumber: chapterAudio.chapter,
    mp3Path: mp3File.uri,
    cuePath,
    mp3ByteSize,
    cueByteSize,
  };
}

export async function downloadBookAudio(
  languageCode: string,
  bookSlug: string,
  options?: {
    onProgress?: DownloadProgressCallback;
    signal?: AbortSignal;
    /** The book's manifest when the caller already has it, as a language download does. */
    manifest?: AudioBookManifest;
  },
): Promise<DownloadOutcome> {
  await ensureOfflineRootExists();

  const manifest = options?.manifest ?? (await fetchBookAudioManifest(languageCode, bookSlug));
  if (manifest.chapters.length === 0) {
    throw new Error('No audio available for this book');
  }

  if (options?.signal?.aborted) {
    return DOWNLOAD_CANCELLED;
  }

  const canonicalSlug = manifest.bookSlug;
  const recordedChapters = await listAudioChaptersForBook(languageCode, canonicalSlug);
  const existingChapters = mergeChapterRecords(
    readUnrecordedChaptersFromDisk(manifest, languageCode, canonicalSlug, recordedChapters),
    recordedChapters,
  );
  const pendingChapters = manifest.chapters.filter((chapterAudio) => {
    const existing = existingChapters.find(
      (chapter) => chapter.chapterNumber === chapterAudio.chapter,
    );
    return !isChapterMp3Available(languageCode, canonicalSlug, chapterAudio.chapter, existing);
  });

  // Marks the book incomplete until every chapter is in; each new chapter then adds its own row.
  if (existingChapters.length > 0) {
    await upsertAudioBookWithChapters({
      languageCode,
      bookSlug: canonicalSlug,
      bookName: manifest.bookName,
      byteSize: sumChapterBytes(existingChapters),
      chapters: existingChapters,
      isComplete: false,
    });
  }

  if (sumManifestBytes(pendingChapters) > Paths.availableDiskSpace) {
    throw outOfStorageError();
  }
  ensureOfflineAudioDirectory(languageCode, canonicalSlug);

  const progressByChapter = new Array<number>(pendingChapters.length).fill(0);
  const failedChapters: number[] = [];
  // Once the disk is full, the chapters not yet started would only fail the same way.
  let outOfStorage = false;
  // Progress is measured in bytes per chapter: several chapters download at once, so counting
  // finished chapters would move in jumps. Reported only when the whole percent changes.
  let lastReportedPercent = -1;
  const reportProgress = () => {
    const progress = averageProgress(progressByChapter);
    const percent = Math.floor(progress * 100);
    if (percent === lastReportedPercent) return;
    lastReportedPercent = percent;
    options?.onProgress?.(progress);
  };
  const setChapterProgress = (index: number, fraction: number) => {
    progressByChapter[index] = Math.max(progressByChapter[index] ?? 0, fraction);
    reportProgress();
  };
  const markChapterDone = (index: number) => setChapterProgress(index, 1);

  await runWithConcurrency(
    pendingChapters,
    audioChapterDownloadConcurrency(),
    async (chapterAudio, index) => {
      if (options?.signal?.aborted || outOfStorage) {
        return;
      }

      try {
        const chapter = await writeChapterAudioFiles(languageCode, canonicalSlug, chapterAudio, {
          signal: options?.signal,
          // Hold the last 5% until the chapter is saved, so the bar never shows done early.
          onProgress: (fraction) => setChapterProgress(index, fraction * 0.95),
        });
        await saveAudioChapter({
          languageCode,
          bookSlug: canonicalSlug,
          bookName: manifest.bookName,
          chapter,
        });
      } catch (err) {
        if (isAbortError(err)) {
          removePartialChapterAudioFiles(languageCode, canonicalSlug, chapterAudio.chapter);
        } else if (isOutOfStorageError(err)) {
          outOfStorage = true;
        } else {
          failedChapters.push(chapterAudio.chapter);
        }
      }
      markChapterDone(index);
    },
  );

  if (options?.signal?.aborted) {
    return DOWNLOAD_CANCELLED;
  }

  if (outOfStorage) {
    throw outOfStorageError();
  }

  // Checked before the files: a chapter whose row failed to save is on disk but not recorded.
  if (failedChapters.length > 0) {
    throw missingAudioChaptersError(failedChapters);
  }

  if (!(await syncBookAudioCompletion(languageCode, canonicalSlug, manifest))) {
    const recorded = await listAudioChaptersForBook(languageCode, canonicalSlug);
    throw missingAudioChaptersError(
      listMissingAudioChapters(manifest, languageCode, canonicalSlug, recorded),
    );
  }

  options?.onProgress?.(1);
  return DOWNLOAD_COMPLETED;
}

export async function deleteBookAudio(languageCode: string, bookSlug: string): Promise<void> {
  const canonicalSlug = normalizeBookSlug(bookSlug);
  const audioDir = getOfflineAudioDirectory(languageCode, canonicalSlug);
  if (audioDir.exists) {
    audioDir.delete();
  }
  await deleteAudioBookRecord(languageCode, canonicalSlug);
}

export async function loadLanguageDownloadedAudioByteSize(languageCode: string): Promise<number> {
  const records = await listDownloadedAudioBooksForLanguage(languageCode);
  return records.reduce((sum, record) => sum + record.byteSize, 0);
}

export async function isLanguageAudioDownloaded(languageCode: string): Promise<boolean> {
  const manifests = await fetchLanguageAudioManifests(languageCode);
  if (manifests.size === 0) {
    return false;
  }

  for (const [bookSlug, manifest] of manifests) {
    const existingChapters = await listAudioChaptersForBook(languageCode, bookSlug);
    if (!isBookFullyDownloadedLocally(manifest, languageCode, bookSlug, existingChapters)) {
      return false;
    }
  }

  return true;
}

export async function getLanguageAudioTotalBytes(languageCode: string): Promise<number> {
  const [manifests, downloadedRecords] = await Promise.all([
    fetchLanguageAudioManifests(languageCode),
    listDownloadedAudioBooksForLanguage(languageCode),
  ]);

  const downloadedBytesBySlug = new Map(
    downloadedRecords.map((record) => [normalizeBookSlug(record.bookSlug), record.byteSize]),
  );

  let total = 0;

  for (const [bookSlug, manifest] of manifests) {
    const remoteBytes = sumManifestBytes(manifest.chapters);
    const storedBytes = downloadedBytesBySlug.get(bookSlug);

    if (storedBytes != null) {
      const existingChapters = await listAudioChaptersForBook(languageCode, bookSlug);
      if (isBookFullyDownloadedLocally(manifest, languageCode, bookSlug, existingChapters)) {
        total += storedBytes;
        continue;
      }
    }

    total += remoteBytes;
  }

  return total;
}

/** Bytes of the manifest chapters whose mp3 is not on disk yet. */
function sumMissingChapterBytes(languageCode: string, manifest: AudioBookManifest): number {
  return sumManifestBytes(
    manifest.chapters.filter(
      ({ chapter }) => !getChapterMp3File(languageCode, manifest.bookSlug, chapter).exists,
    ),
  );
}

export async function downloadLanguageAudio(
  languageCode: string,
  options?: {
    onProgress?: DownloadProgressCallback;
    signal?: AbortSignal;
  },
): Promise<DownloadOutcome> {
  const manifests = await fetchLanguageAudioManifests(languageCode);
  if (manifests.size === 0) {
    throw new Error('No audio available to download for this language');
  }

  const pendingBooks: AudioBookManifest[] = [];
  const sortedManifests = [...manifests.values()].sort((a, b) =>
    a.bookSlug.localeCompare(b.bookSlug),
  );
  for (const manifest of sortedManifests) {
    if (options?.signal?.aborted) {
      return DOWNLOAD_CANCELLED;
    }
    if (!(await isBookAudioDownloaded(languageCode, manifest.bookSlug))) {
      pendingBooks.push(manifest);
    }
  }

  if (pendingBooks.length === 0) {
    options?.onProgress?.(1);
    return DOWNLOAD_COMPLETED;
  }

  const concurrency = audioBookDownloadConcurrency();
  // Books checked one at a time can each fit while all of them together do not.
  if (concurrency > 1) {
    await ensureOfflineRootExists();
    const missingBytes = pendingBooks.reduce(
      (sum, manifest) => sum + sumMissingChapterBytes(languageCode, manifest),
      0,
    );
    if (missingBytes > Paths.availableDiskSpace) {
      throw outOfStorageError();
    }
  }

  // Aborts the books still running once the disk is full: they would only fail the same way.
  const controller = new AbortController();
  const abort = () => controller.abort();
  options?.signal?.addEventListener('abort', abort, { once: true });
  if (options?.signal?.aborted) {
    abort();
  }

  const failedBookSlugs: string[] = [];
  let outOfStorage: unknown = null;
  // Each book counts equally, as when they ran one after another.
  const progressByBook = new Array<number>(pendingBooks.length).fill(0);
  let lastReportedPercent = -1;
  const setBookProgress = (index: number, progress: number) => {
    progressByBook[index] = progress;
    const overall = averageProgress(progressByBook);
    const percent = Math.floor(overall * 100);
    if (percent === lastReportedPercent) return;
    lastReportedPercent = percent;
    options?.onProgress?.(overall);
  };

  try {
    await runWithConcurrency(pendingBooks, concurrency, async (manifest, index) => {
      if (controller.signal.aborted) {
        return;
      }

      try {
        const outcome = await downloadBookAudio(languageCode, manifest.bookSlug, {
          signal: controller.signal,
          manifest,
          onProgress: (bookProgress) => setBookProgress(index, bookProgress),
        });
        // A book with every chapter already on disk reports no progress of its own.
        if (outcome.status === 'completed') {
          setBookProgress(index, 1);
        }
      } catch (err) {
        if (isAbortError(err)) {
          return;
        }
        if (isOutOfStorageError(err)) {
          outOfStorage ??= err;
          abort();
          return;
        }

        console.warn('[offline-audio] book download failed', {
          languageCode,
          bookSlug: manifest.bookSlug,
          err,
        });
        failedBookSlugs.push(manifest.bookSlug);
      }
    });
  } finally {
    options?.signal?.removeEventListener('abort', abort);
  }

  if (outOfStorage) {
    throw outOfStorage;
  }

  if (options?.signal?.aborted) {
    return DOWNLOAD_CANCELLED;
  }

  if (failedBookSlugs.length > 0) {
    return { status: 'partial', failedBookSlugs };
  }

  options?.onProgress?.(1);
  return DOWNLOAD_COMPLETED;
}

export async function deleteLanguageAudio(languageCode: string): Promise<void> {
  const slugs = await listDownloadedAudioBookSlugs(languageCode);
  for (const bookSlug of slugs) {
    await deleteBookAudio(languageCode, bookSlug);
  }
}

export async function getChapterAudioTotalBytes(
  languageCode: string,
  bookSlug: string,
  chapter: number,
): Promise<number> {
  const canonicalSlug = normalizeBookSlug(bookSlug);
  const chapters = await listAudioChaptersForBook(languageCode, canonicalSlug);
  const record = chapters.find((item) => item.chapterNumber === chapter);
  if (record) {
    return record.mp3ByteSize + record.cueByteSize;
  }

  try {
    const [mp3Data, cueData] = await Promise.all([
      catalogApi.getChapterAudioFiles(languageCode, bookSlug, chapter, 'mp3'),
      catalogApi.getChapterAudioFiles(languageCode, bookSlug, chapter, 'cue'),
    ]);

    const mp3 = pickChapterAudioFiles(mp3Data);
    const cue = pickChapterAudioFiles(cueData);
    return (mp3.mp3ByteSize ?? 0) + (cue.cueByteSize ?? 0);
  } catch {
    return 0;
  }
}

export async function loadDownloadedChapterAudioByteSize(
  languageCode: string,
  bookSlug: string,
  chapter: number,
): Promise<number | null> {
  const chapters = await listAudioChaptersForBook(languageCode, bookSlug);
  const record = chapters.find((item) => item.chapterNumber === chapter);
  if (!record) return null;
  return record.mp3ByteSize + record.cueByteSize;
}

export async function downloadChapterAudio(
  languageCode: string,
  bookSlug: string,
  chapter: number,
  options?: {
    onProgress?: DownloadProgressCallback;
    signal?: AbortSignal;
  },
): Promise<DownloadOutcome> {
  await ensureOfflineRootExists();

  const [mp3Data, cueData] = await Promise.all([
    catalogApi.getChapterAudioFiles(languageCode, bookSlug, chapter, 'mp3'),
    catalogApi.getChapterAudioFiles(languageCode, bookSlug, chapter, 'cue'),
  ]);

  const mp3 = pickChapterAudioFiles(mp3Data);
  const cue = pickChapterAudioFiles(cueData);

  if (!mp3.mp3Url) {
    throw new Error('No audio available for this chapter');
  }

  if (options?.signal?.aborted) {
    throw createAbortError();
  }

  const canonicalSlug = normalizeBookSlug(bookSlug);
  ensureOfflineAudioDirectory(languageCode, canonicalSlug);

  options?.onProgress?.(0.1);

  const mp3File = getChapterMp3File(languageCode, canonicalSlug, chapter);
  const [mp3ByteSize, { cuePath, cueByteSize }] = await Promise.all([
    downloadRenderedContentToFile(mp3.mp3Url, mp3File, {
      signal: options?.signal,
      onProgress: (fraction) => options?.onProgress?.(0.1 + fraction * 0.8),
    }),
    downloadOptionalCueFile(cue.cueUrl, getChapterCueFile(languageCode, canonicalSlug, chapter), {
      signal: options?.signal,
    }),
  ]);
  options?.onProgress?.(0.9);

  const manifest = await fetchBookAudioManifest(languageCode, canonicalSlug).catch(() => ({
    bookSlug: canonicalSlug,
    bookName: canonicalSlug,
    chapters: [],
  }));

  await saveChapterAudioRecord(languageCode, canonicalSlug, manifest, {
    chapterNumber: chapter,
    mp3Path: mp3File.uri,
    cuePath,
    mp3ByteSize,
    cueByteSize,
  });

  if (manifest.chapters.length > 0) {
    await syncBookAudioCompletion(languageCode, canonicalSlug, manifest);
  }

  options?.onProgress?.(1);
  return DOWNLOAD_COMPLETED;
}

export async function deleteChapterAudio(
  languageCode: string,
  bookSlug: string,
  chapter: number,
): Promise<void> {
  const canonicalSlug = normalizeBookSlug(bookSlug);
  const mp3File = getChapterMp3File(languageCode, canonicalSlug, chapter);
  const cueFile = getChapterCueFile(languageCode, canonicalSlug, chapter);

  if (mp3File.exists) mp3File.delete();
  if (cueFile.exists) cueFile.delete();

  await removeChapterAudioRecord(languageCode, canonicalSlug, chapter);
}
