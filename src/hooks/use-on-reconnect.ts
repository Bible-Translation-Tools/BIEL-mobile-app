import NetInfo from '@react-native-community/netinfo';
import { useEffect, useRef } from 'react';

import { isOffline } from '@/utils/network';

/**
 * Calls `onReconnect` each time the device goes from offline back to online, so data loaded
 * while offline (local-only lists, failed fetches) can be refreshed from the network.
 */
export function useOnReconnect(onReconnect: () => void) {
  const callbackRef = useRef(onReconnect);

  useEffect(() => {
    callbackRef.current = onReconnect;
  }, [onReconnect]);

  useEffect(() => {
    let wasOffline = false;
    return NetInfo.addEventListener((state) => {
      const offline = isOffline(state);
      if (wasOffline && !offline) {
        callbackRef.current();
      }
      wasOffline = offline;
    });
  }, []);
}
