import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { buildDownloadTaskId } from '@/domain/downloads';
import { formatByteSize } from '@/domain/whole-book-parser';
import {
  cancelDownload as cancelDownloadTask,
  partialDownloadFailure,
  removeDownloadTask,
  runDownload,
  toDownloadFailure,
} from '@/features/downloads';
import { useDownloadProgress } from '@/stores/download-progress-store';
import type { DownloadFailure } from '@/types/download';
import type { DownloadJob, GlobalDownloadSync } from '@/types/download-progress';
import { isAbortError } from '@/utils/run-with-concurrency';
import { scheduleIdleTask } from '@/utils/yield-to-ui';

const PROGRESS_MIN_DELTA = 0.05;
const PROGRESS_MIN_INTERVAL_MS = 200;

export type ContentDownloadError = {
  title: string;
  message: string;
};

export type ContentDownloadHandlers = {
  download: DownloadJob;
  deleteContent: () => Promise<void>;
  getDownloadedBytes: () => Promise<number | null>;
  getTotalBytes: () => Promise<number>;
  getIsDownloaded?: () => Promise<boolean>;
  getCanDownload?: () => Promise<boolean>;
};

export type UseContentDownloadOptions = ContentDownloadHandlers & {
  enabled?: boolean;
  /** When true, show "downloaded / total" while partially downloaded. */
  partialSizeLabel?: boolean;
  downloadFailedTitle?: string;
  downloadFailedMessage?: string;
  deleteFailedTitle?: string;
  deleteFailedMessage?: string;
  onComplete?: () => void;
  onDeleteComplete?: () => void;
  /** When set, download progress survives navigation and syncs to system notifications. */
  globalSync?: GlobalDownloadSync;
};

/** `totalBytes` is 0 when unknown. */
type ContentSizes = { downloadedBytes: number | null; totalBytes: number };

const NO_SIZES: ContentSizes = { downloadedBytes: null, totalBytes: 0 };

function computeFileSizeLabel(
  downloadedBytes: number | null,
  totalBytes: number,
  partialSizeLabel: boolean,
): string | null {
  if (downloadedBytes != null && downloadedBytes > 0) {
    if (partialSizeLabel && totalBytes > 0 && downloadedBytes < totalBytes) {
      return `${formatByteSize(downloadedBytes)} / ${formatByteSize(totalBytes)}`;
    }
    return formatByteSize(downloadedBytes);
  }

  if (totalBytes > 0) {
    return formatByteSize(totalBytes);
  }

  return null;
}

function toErrorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

export function useContentDownload({
  enabled = true,
  partialSizeLabel = false,
  downloadFailedTitle,
  downloadFailedMessage,
  deleteFailedTitle,
  deleteFailedMessage,
  onComplete,
  onDeleteComplete,
  globalSync,
  download,
  deleteContent,
  getDownloadedBytes,
  getTotalBytes,
  getIsDownloaded,
  getCanDownload,
}: UseContentDownloadOptions) {
  const { t } = useTranslation('download');
  const resolvedDownloadFailedTitle = downloadFailedTitle ?? t('downloadFailedTitle');
  const resolvedDownloadFailedMessage = downloadFailedMessage ?? t('downloadFailedMessage');
  const resolvedDeleteFailedTitle = deleteFailedTitle ?? t('deleteFailedTitle');
  const resolvedDeleteFailedMessage = deleteFailedMessage ?? t('deleteFailedMessage');

  const describeFailure = useCallback(
    (failure: DownloadFailure): string => {
      switch (failure.reason) {
        case 'missing-audio-chapters':
          return failure.chapters.length > 0
            ? t('missingAudioChapters', {
                count: failure.chapters.length,
                chapters: failure.chapters.join(', '),
              })
            : t('couldNotDownloadAudio');
        case 'failed-books':
          return t('failedBooks', { count: failure.count });
        case 'out-of-storage':
          return t('outOfStorage');
        case 'error':
          return failure.message ?? resolvedDownloadFailedMessage;
      }
    },
    [resolvedDownloadFailedMessage, t],
  );

  const [isDownloading, setIsDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [sizes, setSizes] = useState<ContentSizes>(NO_SIZES);
  const [isChecking, setIsChecking] = useState(enabled);
  const [isDownloaded, setIsDownloaded] = useState(false);
  const [canDownload, setCanDownload] = useState(true);
  const [error, setError] = useState<ContentDownloadError | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const progressSampleRef = useRef({ value: -1, at: 0 });
  const globalTask = useDownloadProgress(globalSync);
  const usesGlobalSync = globalSync != null;

  const scheduleOnComplete = useCallback((callback?: () => void) => {
    if (!callback) return;
    scheduleIdleTask(callback);
  }, []);

  const notifyCompleteIfDownloaded = useCallback(async () => {
    if (!onComplete) return;

    const fullyDownloaded = getIsDownloaded ? await getIsDownloaded().catch(() => false) : true;

    if (fullyDownloaded) {
      scheduleOnComplete(onComplete);
    }
  }, [getIsDownloaded, onComplete, scheduleOnComplete]);

  const reportProgress = useCallback((value: number) => {
    const now = Date.now();
    const last = progressSampleRef.current;
    if (
      value >= 1 ||
      value - last.value >= PROGRESS_MIN_DELTA ||
      now - last.at >= PROGRESS_MIN_INTERVAL_MS
    ) {
      progressSampleRef.current = { value, at: now };
      setProgress(value);
    }
  }, []);

  const clearError = useCallback(() => {
    setError(null);
    if (globalSync) {
      removeDownloadTask(buildDownloadTaskId(globalSync));
    }
  }, [globalSync]);

  const refresh = useCallback(async () => {
    if (!enabled) {
      setSizes(NO_SIZES);
      setIsDownloaded(false);
      setCanDownload(false);
      setIsChecking(false);
      return;
    }

    setIsChecking(true);

    try {
      let available = true;
      if (getCanDownload) {
        available = await getCanDownload();
      }
      setCanDownload(available);

      const downloadedBytes = await getDownloadedBytes().catch(() => null);
      const fullyDownloaded = getIsDownloaded ? await getIsDownloaded().catch(() => false) : false;

      if (getIsDownloaded) {
        setIsDownloaded(fullyDownloaded);
      }

      if (!available) {
        setSizes({ downloadedBytes, totalBytes: 0 });
        return;
      }

      try {
        const totalBytes = await getTotalBytes();
        if (totalBytes <= 0 && !(downloadedBytes != null && downloadedBytes > 0)) {
          setSizes(NO_SIZES);
          setCanDownload(false);
          return;
        }

        setSizes({ downloadedBytes, totalBytes });
        if (fullyDownloaded) {
          setProgress(1);
        } else if (downloadedBytes != null && downloadedBytes > 0 && totalBytes > 0) {
          setProgress(Math.min(downloadedBytes / totalBytes, 1));
        } else {
          setProgress(0);
        }
      } catch {
        setSizes({ downloadedBytes, totalBytes: 0 });
        setCanDownload(downloadedBytes != null && downloadedBytes > 0);
      }
    } catch {
      setSizes(NO_SIZES);
      setIsDownloaded(false);
      setCanDownload(false);
    } finally {
      setIsChecking(false);
    }
  }, [enabled, getCanDownload, getDownloadedBytes, getIsDownloaded, getTotalBytes]);

  useEffect(() => {
    refresh().catch(() => {
      setSizes(NO_SIZES);
      setIsDownloaded(false);
      setCanDownload(false);
      setIsChecking(false);
    });
  }, [refresh]);

  const cancelDownload = useCallback(() => {
    if (usesGlobalSync && globalSync) {
      cancelDownloadTask(globalSync);
      return;
    }

    abortRef.current?.abort();
    abortRef.current = null;
    setIsDownloading(false);
    setProgress(0);
  }, [globalSync, usesGlobalSync]);

  const startDownload = useCallback(async () => {
    if (!enabled || !canDownload) return;

    const globalDownloading = globalTask?.status === 'downloading';
    if (usesGlobalSync ? globalDownloading : isDownloading) return;

    clearError();

    if (usesGlobalSync && globalSync) {
      await runDownload({
        sync: globalSync,
        download,
        onSuccess: async () => {
          if (enabled) {
            await refresh();
          } else if (getIsDownloaded) {
            setIsDownloaded(await getIsDownloaded().catch(() => false));
          }
          await notifyCompleteIfDownloaded();
        },
        onError: (failure) => {
          setError({
            title: resolvedDownloadFailedTitle,
            message: describeFailure(failure),
          });
        },
      });
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsDownloading(true);
    setProgress(0);
    progressSampleRef.current = { value: -1, at: 0 };

    try {
      const outcome = await download({
        signal: controller.signal,
        onProgress: reportProgress,
      });
      if (outcome.status === 'cancelled') {
        if (enabled) {
          await refresh();
        }
        return;
      }
      if (outcome.status === 'partial') {
        setError({
          title: resolvedDownloadFailedTitle,
          message: describeFailure(partialDownloadFailure(outcome.failedBookSlugs)),
        });
        if (enabled) {
          await refresh();
        }
        return;
      }
      if (enabled) {
        await refresh();
      } else if (getIsDownloaded) {
        setIsDownloaded(await getIsDownloaded().catch(() => false));
      }
      await notifyCompleteIfDownloaded();
    } catch (err) {
      if (isAbortError(err)) {
        if (enabled) {
          await refresh();
        }
      } else {
        setError({
          title: resolvedDownloadFailedTitle,
          message: describeFailure(toDownloadFailure(err)),
        });
      }
    } finally {
      abortRef.current = null;
      setIsDownloading(false);
      setProgress(0);
    }
  }, [
    canDownload,
    clearError,
    describeFailure,
    download,
    enabled,
    getIsDownloaded,
    globalSync,
    globalTask?.status,
    isDownloading,
    notifyCompleteIfDownloaded,
    onComplete,
    refresh,
    reportProgress,
    resolvedDownloadFailedTitle,
    usesGlobalSync,
  ]);

  const resolvedIsDownloading = usesGlobalSync
    ? globalTask?.status === 'downloading'
    : isDownloading;
  const resolvedProgress = usesGlobalSync ? (globalTask?.progress ?? 0) : progress;

  // Saved bytes grow as the download runs; re-read them each percent so the label keeps up.
  const downloadingPercent = resolvedIsDownloading ? Math.floor(resolvedProgress * 100) : null;
  useEffect(() => {
    if (downloadingPercent == null) return;

    let cancelled = false;
    getDownloadedBytes().then(
      (downloadedBytes) => {
        if (!cancelled) setSizes((current) => ({ ...current, downloadedBytes }));
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [downloadingPercent, getDownloadedBytes]);
  const resolvedError = useMemo(() => {
    if (usesGlobalSync && globalTask?.status === 'failed' && globalTask.failure) {
      return {
        title: resolvedDownloadFailedTitle,
        message: describeFailure(globalTask.failure),
      };
    }
    return error;
  }, [
    describeFailure,
    error,
    globalTask?.failure,
    globalTask?.status,
    resolvedDownloadFailedTitle,
    usesGlobalSync,
  ]);

  const deleteDownload = useCallback(async () => {
    clearError();

    try {
      await deleteContent();
      setSizes(NO_SIZES);
      if (getIsDownloaded) {
        setIsDownloaded(false);
      }
      if (enabled) {
        await refresh();
      }
      scheduleOnComplete(onDeleteComplete ?? onComplete);
    } catch (err) {
      setError({
        title: resolvedDeleteFailedTitle,
        message: toErrorMessage(err, resolvedDeleteFailedMessage),
      });
    }
  }, [
    clearError,
    deleteContent,
    enabled,
    resolvedDeleteFailedMessage,
    resolvedDeleteFailedTitle,
    getIsDownloaded,
    onComplete,
    onDeleteComplete,
    refresh,
    scheduleOnComplete,
  ]);

  return {
    isDownloading: resolvedIsDownloading,
    progress: resolvedProgress,
    fileSizeLabel: computeFileSizeLabel(sizes.downloadedBytes, sizes.totalBytes, partialSizeLabel),
    isChecking,
    isDownloaded,
    canDownload,
    error: resolvedError,
    clearError,
    startDownload,
    cancelDownload,
    deleteDownload,
    refresh,
  };
}
