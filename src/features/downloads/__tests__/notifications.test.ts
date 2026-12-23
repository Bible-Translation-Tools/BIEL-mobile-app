import * as Notifications from 'expo-notifications';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type AppStateName = 'active' | 'inactive' | 'background';

const { appState, platform, service } = vi.hoisted(() => ({
  appState: {
    currentState: 'active' as string,
    listeners: [] as ((state: string) => void)[],
    addEventListener: (_event: string, listener: (state: string) => void) => {
      appState.listeners.push(listener);
      return { remove: () => {} };
    },
  },
  platform: { OS: 'ios' },
  service: { showDownloadService: vi.fn(), stopDownloadService: vi.fn() },
}));

vi.mock('react-native', () => ({ AppState: appState, Platform: platform }));
vi.mock('../../../../modules/download-service', () => service);
vi.mock('@/i18n', () => ({
  i18n: {
    t: (key: string, options?: { percent?: number; name?: string }) =>
      [key.split('.').at(-1), options?.name ?? options?.percent].filter((v) => v != null).join(' '),
  },
}));
vi.mock('expo-notifications', () => ({
  AndroidImportance: { LOW: 2 },
  AndroidNotificationVisibility: { PUBLIC: 1 },
  PermissionStatus: { GRANTED: 'granted' },
  setNotificationHandler: vi.fn(),
  setNotificationChannelAsync: vi.fn(async () => {}),
  getPermissionsAsync: vi.fn(async () => ({ status: 'granted' })),
  scheduleNotificationAsync: vi.fn(async () => {}),
  dismissNotificationAsync: vi.fn(async () => {}),
}));

const SYNC = {
  languageCode: 'en',
  contentType: 'audio',
  book: { slug: 'EXO', name: 'Exodus' },
} as const;

/** Fresh modules on the given platform, with one Exodus audio download at 8%. */
async function startDownload(os: 'ios' | 'android') {
  platform.OS = os;
  const notifications = await import('@/features/downloads/notifications');
  const registry = await import('@/features/downloads/task-registry');
  await notifications.initDownloadNotifications();
  const task = registry.upsertDownloadTask(SYNC, { status: 'downloading', progress: 0.08 });
  await notifications.syncDownloadNotification();

  const setProgress = async (progress: number) => {
    registry.updateDownloadTaskProgress(task.id, progress);
    await notifications.syncDownloadNotification();
  };
  const finish = async () => {
    const done = registry.upsertDownloadTask(SYNC, { status: 'completed', progress: 1 });
    await notifications.showDownloadFinishedNotification(done, true);
  };
  return { setProgress, finish };
}

function moveTo(state: AppStateName) {
  appState.currentState = state;
  appState.listeners.forEach((listener) => listener(state));
}

const posted = () =>
  vi
    .mocked(Notifications.scheduleNotificationAsync)
    .mock.calls.map(([{ content }]) => content.body ?? content.title);

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  appState.currentState = 'active';
  appState.listeners = [];
});

describe('download notification on iOS', () => {
  it('replaces the percentage with one background message, then restores it', async () => {
    const { setProgress } = await startDownload('ios');

    moveTo('inactive');
    moveTo('background');
    await setProgress(0.5);
    await setProgress(0.9);
    expect(posted()).toEqual(['progress 8', 'inBackground']);

    moveTo('active');
    expect(posted()).toEqual(['progress 8', 'inBackground', 'progress 90']);
  });

  it('shows the finished notification when the download ends in the background', async () => {
    const { finish } = await startDownload('ios');

    moveTo('background');
    await finish();
    moveTo('active');

    expect(posted()).toEqual(['progress 8', 'inBackground', 'complete Exodus']);
    expect(Notifications.dismissNotificationAsync).not.toHaveBeenCalled();
  });
});

describe('download notification on Android', () => {
  it('keeps updating the percentage in the background', async () => {
    const { setProgress } = await startDownload('android');

    moveTo('background');
    await setProgress(0.5);

    expect(service.showDownloadService.mock.calls.map(([options]) => options.percent)).toEqual([
      8, 50,
    ]);
    expect(posted()).toEqual([]);
  });
});
