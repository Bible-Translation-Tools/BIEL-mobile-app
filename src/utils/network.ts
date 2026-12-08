import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';

/** Offline only when NetInfo says so, not while it is still unknown. */
export function isOffline(state: Pick<NetInfoState, 'isConnected' | 'isInternetReachable'>) {
  return state.isConnected === false || state.isInternetReachable === false;
}

/** Whether the device is offline right now. Unknown or failed checks count as online. */
export async function isDeviceOffline(): Promise<boolean> {
  try {
    return isOffline(await NetInfo.fetch());
  } catch {
    return false;
  }
}
