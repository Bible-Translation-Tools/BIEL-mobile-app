import * as Notifications from 'expo-notifications';
import { AppState, Platform } from 'react-native';

import { i18n } from '@/i18n';
import type { DownloadProgressTask } from '@/types/download-progress';

import { showDownloadService, stopDownloadService } from '../../../modules/download-service';
import { listActiveDownloadTasks } from './task-registry';

const DOWNLOAD_CHANNEL_ID = 'book-downloads';
const ACTIVE_DOWNLOAD_NOTIFICATION_ID = 'biel-active-book-download';
const NOTIFICATION_KIND = {
  progress: 'download-progress',
  finished: 'download-finished',
} as const;

const PROGRESS_SYNC_MIN_INTERVAL_MS = 1500;
const PROGRESS_SYNC_MIN_PERCENT_DELTA = 5;

let initialized = false;
let dismissTimer: ReturnType<typeof setTimeout> | null = null;
let lastProgressPercent: number | null = null;
let lastProgressSyncAt = 0;
/** Title of the "in the background" notification on screen, so it is posted once, not per percent. */
let backgroundTitle: string | null = null;

function clearDismissTimer() {
  if (dismissTimer != null) {
    clearTimeout(dismissTimer);
    dismissTimer = null;
  }
}

function taskTitle(task: DownloadProgressTask): string {
  if (task.contentType === 'audio') {
    return i18n.t('download:notification.downloadingAudio', { name: task.displayName });
  }
  return i18n.t('download:notification.downloadingScripture', { name: task.displayName });
}

function resetProgressSyncState() {
  lastProgressPercent = null;
  lastProgressSyncAt = 0;
  backgroundTitle = null;
}

function shouldThrottleProgressSync(percent: number): boolean {
  if (lastProgressPercent === null) return false;
  if (Math.abs(percent - lastProgressPercent) >= PROGRESS_SYNC_MIN_PERCENT_DELTA) return false;
  return Date.now() - lastProgressSyncAt < PROGRESS_SYNC_MIN_INTERVAL_MS;
}

function buildNotificationContent(active: DownloadProgressTask[]) {
  if (active.length === 0) {
    return null;
  }

  if (active.length === 1) {
    const task = active[0]!;
    const percent = Math.round(task.progress * 100);
    return {
      title: taskTitle(task),
      body: i18n.t('download:notification.progress', { percent }),
      percent,
      data: { taskId: task.id, kind: NOTIFICATION_KIND.progress },
    };
  }

  const averageProgress = active.reduce((sum, task) => sum + task.progress, 0) / active.length;
  const percent = Math.round(averageProgress * 100);

  return {
    title: i18n.t('download:notification.downloadingMultiple', { count: active.length }),
    body: i18n.t('download:notification.progress', { percent }),
    percent,
    data: { taskId: 'multiple', kind: NOTIFICATION_KIND.progress },
  };
}

/**
 * Download notifications are quiet on both platforms: they land in the notification list / tray
 * without a banner or sound. On Android the LOW-importance channel does this; on iOS the passive
 * interruption level (background) and the handler below (foreground) do.
 */
async function presentNotification(content: Notifications.NotificationContentInput) {
  await Notifications.scheduleNotificationAsync({
    identifier: ACTIVE_DOWNLOAD_NOTIFICATION_ID,
    content: {
      ...content,
      sticky: Platform.OS === 'android',
      autoDismiss: false,
      sound: false,
      ...(Platform.OS === 'ios' ? { interruptionLevel: 'passive' } : {}),
    },
    trigger: null,
  });
}

export async function initDownloadNotifications(): Promise<void> {
  if (initialized || Platform.OS === 'web') return;

  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: false,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(DOWNLOAD_CHANNEL_ID, {
      name: i18n.t('download:notification.channelName'),
      importance: Notifications.AndroidImportance.LOW,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
  }

  const { status: existing } = await Notifications.getPermissionsAsync();
  if (existing !== Notifications.PermissionStatus.GRANTED) {
    await Notifications.requestPermissionsAsync();
  }

  if (Platform.OS === 'ios') {
    AppState.addEventListener('change', (state) => {
      // Control Center and the app switcher only make the app inactive; it keeps running.
      if (state === 'inactive' || listActiveDownloadTasks().length === 0) return;
      resetProgressSyncState();
      void syncDownloadNotification();
    });
  }

  initialized = true;
}

export async function syncDownloadNotification(): Promise<void> {
  if (Platform.OS === 'web' || !initialized) return;

  clearDismissTimer();

  const active = listActiveDownloadTasks();
  const content = buildNotificationContent(active);

  if (!content) {
    resetProgressSyncState();
    stopDownloadService();
    await Notifications.dismissNotificationAsync(ACTIVE_DOWNLOAD_NOTIFICATION_ID).catch(() => {});
    return;
  }

  // iOS suspends the app in the background while the transfers go on, so a percentage would freeze.
  if (Platform.OS === 'ios' && AppState.currentState === 'background') {
    if (backgroundTitle === content.title) return;
    backgroundTitle = content.title;
    await presentNotification({
      title: content.title,
      body: i18n.t('download:notification.inBackground'),
      data: content.data,
    });
    return;
  }

  if (shouldThrottleProgressSync(content.percent)) {
    return;
  }

  lastProgressPercent = content.percent;
  lastProgressSyncAt = Date.now();

  // Android: the progress notification belongs to the foreground service, which also keeps the
  // app (and the download) running while the user is in another app.
  if (Platform.OS === 'android') {
    showDownloadService({
      channelId: DOWNLOAD_CHANNEL_ID,
      title: content.title,
      body: content.body,
      percent: content.percent,
    });
    return;
  }

  await presentNotification({
    title: content.title,
    body: content.body,
    data: content.data,
  });
}

export async function showDownloadFinishedNotification(
  task: DownloadProgressTask,
  succeeded: boolean,
): Promise<void> {
  if (Platform.OS === 'web' || !initialized) return;

  clearDismissTimer();

  const title = succeeded
    ? i18n.t('download:notification.complete', { name: task.displayName })
    : i18n.t('download:notification.failed', { name: task.displayName });

  const body = succeeded ? undefined : i18n.t('download:downloadFailedMessage');

  resetProgressSyncState();

  // The finished task is no longer active; stop the Android service once nothing else is downloading.
  if (listActiveDownloadTasks().length === 0) {
    stopDownloadService();
  }

  await presentNotification({
    title,
    body,
    data: { taskId: task.id, kind: NOTIFICATION_KIND.finished },
    ...(Platform.OS === 'android' ? { channelId: DOWNLOAD_CHANNEL_ID } : {}),
  });

  dismissTimer = setTimeout(() => {
    dismissTimer = null;
    void Notifications.dismissNotificationAsync(ACTIVE_DOWNLOAD_NOTIFICATION_ID);
  }, 4000);
}
