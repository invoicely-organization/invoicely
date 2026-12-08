import { useEffect } from 'react';
import { apiBaseUrl } from '../../config';

// INV-221 т. 2: the api sleeps after 15 minutes without requests (the free plan, ADR-013) and wakes for about a minute.
// While the user is in the platform and looks at it, the web asks GET /health every 10 minutes, so the next click
// never waits. A hidden tab asks nothing; when it is shown again after more than 10 minutes, it asks at once. The first
// request of a visit is the one of index.html, sent before the app loads.
export const KEEP_AWAKE_MS = 10 * 60 * 1000;

// The answer is not waited for and not shown; a failure is nothing to tell the user (the next request of the screen
// shows its own error).
function wakeApi(): void {
  void fetch(`${apiBaseUrl}/health`, { mode: 'no-cors', cache: 'no-store' }).catch(() => undefined);
}

// For the frame after login only: the screens without a login send nothing by the clock.
export function useKeepApiAwake(): void {
  useEffect(() => {
    let last = Date.now();
    const send = (): void => {
      last = Date.now();
      wakeApi();
    };
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') send();
    }, KEEP_AWAKE_MS);
    const onVisibility = (): void => {
      if (document.visibilityState === 'visible' && Date.now() - last > KEEP_AWAKE_MS) send();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
}
