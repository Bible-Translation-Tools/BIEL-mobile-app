import { getCanonicalChapterCount, isOldTestament } from '@/constants/bible-books';
import {
  listDownloadedAudioBookSlugs,
  listDownloadedBookSlugs,
  listLanguagesWithDownloads,
  listLocalContentBooks,
} from '@/db';
import { sortBooks } from '@/features/catalog/books';
import { loadOfflineAudioChapterNumbers } from '@/features/downloads/offline-audio';
import { loadOfflineChapterNumbers } from '@/features/downloads/offline-scripture';
import type { BookItem, ChapterItem } from '@/types/book';
import type { LanguageItem } from '@/types/language';

export type DownloadedLibraryLanguage = {
  language: LanguageItem;
  books: BookItem[];
};

function localRecordToBookItem(record: {
  bookSlug: string;
  bookName: string;
  hasText: boolean;
  hasAudio: boolean;
}): BookItem {
  const slug = record.bookSlug;
  return {
    id: slug,
    name: record.bookName,
    slug,
    testament: isOldTestament(slug) ? 'old' : 'new',
    downloadStatus: record.hasText ? 'downloaded' : 'pending',
    audioDownloadStatus: record.hasAudio ? 'downloaded' : 'pending',
    hasAudio: record.hasAudio,
    license: null,
  } satisfies BookItem;
}

/** Languages with local books for the Downloads Library accordion. Local DB only. */
export async function loadDownloadedLibrary(): Promise<DownloadedLibraryLanguage[]> {
  const [languages, records] = await Promise.all([
    listLanguagesWithDownloads(),
    listLocalContentBooks(),
  ]);

  const booksByLanguage = new Map<string, BookItem[]>();
  for (const record of records) {
    const key = record.languageCode.toUpperCase();
    const books = booksByLanguage.get(key) ?? [];
    books.push(localRecordToBookItem(record));
    booksByLanguage.set(key, books);
  }

  return languages.flatMap((language) => {
    const books = booksByLanguage.get(language.code.toUpperCase());
    if (!books || books.length === 0) return [];
    return [{ language, books: sortBooks(books) }];
  });
}

/** Slugs of books with downloaded scripture and audio. Local DB only; failures yield empty lists. */
export async function loadDownloadedBookSlugsByKind(
  languageCode: string,
): Promise<{ scripture: string[]; audio: string[] }> {
  const [scripture, audio] = await Promise.all([
    listDownloadedBookSlugs(languageCode).catch(() => []),
    listDownloadedAudioBookSlugs(languageCode).catch(() => []),
  ]);
  return { scripture, audio };
}

async function loadDownloadedChapterSets(languageCode: string, bookSlug: string) {
  const [scripture, audio] = await Promise.all([
    loadOfflineChapterNumbers(languageCode, bookSlug),
    loadOfflineAudioChapterNumbers(languageCode, bookSlug),
  ]);
  return { text: new Set(scripture), audio: new Set(audio) };
}

function flagDownloadedContent(
  chapters: ChapterItem[],
  downloaded: { text: Set<number>; audio: Set<number> },
): ChapterItem[] {
  return chapters.map((chapter) => ({
    ...chapter,
    hasText: downloaded.text.has(chapter.number),
    hasAudio: downloaded.audio.has(chapter.number),
  }));
}

/** Marks which chapters have text and audio on the device. Lookup failures leave chapters unmarked. */
export async function withDownloadedContent(
  languageCode: string,
  bookSlug: string,
  chapters: ChapterItem[],
): Promise<ChapterItem[]> {
  try {
    return flagDownloadedContent(chapters, await loadDownloadedChapterSets(languageCode, bookSlug));
  } catch {
    return chapters;
  }
}

/** Full book chapter grid for Downloads Library: every chapter, with local text/audio flags. */
export async function loadDownloadedChaptersForBook(
  languageCode: string,
  bookSlug: string,
): Promise<ChapterItem[]> {
  const downloaded = await loadDownloadedChapterSets(languageCode, bookSlug);
  const total = Math.max(
    getCanonicalChapterCount(bookSlug) ?? 0,
    ...downloaded.text,
    ...downloaded.audio,
  );
  const chapters = Array.from({ length: total }, (_, index) => ({ number: index + 1 }));

  return flagDownloadedContent(chapters, downloaded).map((chapter) => ({
    ...chapter,
    available: chapter.hasText || chapter.hasAudio,
  }));
}
