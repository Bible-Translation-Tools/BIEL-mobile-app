import NetInfo from '@react-native-community/netinfo';
import { useEffect, useRef } from 'react';

import { isOffline } from '@/utils/network';

/**
 * Calls `onChange` each time the device goes offline or comes back online. The first reading
 * only sets the starting state, so launching offline doesn't count as a change.
 */
export function useOnConnectivityChange(onChange: (offline: boolean) => void) {
  const callbackRef = useRef(onChange);

  useEffect(() => {
    callbackRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    let wasOffline: boolean | null = null;
    return NetInfo.addEventListener((state) => {
      const offline = isOffline(state);
      if (wasOffline !== null && wasOffline !== offline) {
        callbackRef.current(offline);
      }
      wasOffline = offline;
    });
  }, []);
}

/**
 * Calls `onReconnect` each time the device goes from offline back to online, so data loaded
 * while offline (local-only lists, failed fetches) can be refreshed from the network.
 */
export function useOnReconnect(onReconnect: () => void) {
  useOnConnectivityChange((offline) => {
    if (!offline) {
      onReconnect();
    }
  });
}
