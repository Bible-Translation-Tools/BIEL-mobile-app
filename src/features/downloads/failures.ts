import type { DownloadFailure } from '@/types/download';

type ErrorWithFailure = Error & { downloadFailure: DownloadFailure };

function hasDownloadFailure(err: unknown): err is ErrorWithFailure {
  return err instanceof Error && 'downloadFailure' in err;
}

/** Thrown when a book's audio download ends with chapters still missing. The message is for logs only. */
export function missingAudioChaptersError(chapters: readonly number[]): Error {
  const sorted = [...new Set(chapters)].sort((a, b) => a - b);
  const error = new Error(`Missing audio for chapters: ${sorted.join(', ')}`) as ErrorWithFailure;
  error.downloadFailure = { reason: 'missing-audio-chapters', chapters: sorted };
  return error;
}

/** Thrown when the device has no room for a download. The message is for logs only. */
export function outOfStorageError(): Error {
  const error = new Error('Not enough storage for the download') as ErrorWithFailure;
  error.downloadFailure = { reason: 'out-of-storage' };
  return error;
}

/** Android's write error when the disk fills mid-download; expo-file-system puts it in the message. */
const OUT_OF_STORAGE_MESSAGE = /ENOSPC|No space left on device/;

export function toDownloadFailure(err: unknown): DownloadFailure {
  if (hasDownloadFailure(err)) return err.downloadFailure;
  if (err instanceof Error && OUT_OF_STORAGE_MESSAGE.test(err.message)) {
    return { reason: 'out-of-storage' };
  }
  return { reason: 'error', message: err instanceof Error ? err.message : undefined };
}
export function isOutOfStorageError(err: unknown): boolean {
  return toDownloadFailure(err).reason === 'out-of-storage';
}

export function partialDownloadFailure(failedBookSlugs: readonly string[]): DownloadFailure {
  return { reason: 'failed-books', count: failedBookSlugs.length };
}
