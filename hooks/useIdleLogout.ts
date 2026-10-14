import { useEffect, useRef } from 'react';
import { isSessionExpired } from '../utils/security';

const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;
const LAST_ACTIVITY_KEY = 'neolink_last_activity';

/**
 * Signs the user out after `maxIdleMs` without interaction. Used on shared ward
 * computers ("Remember me" unchecked). Activity is shared across tabs through
 * localStorage, so working in one tab keeps the others alive.
 */
export const useIdleLogout = (enabled: boolean, onTimeout: () => void, maxIdleMs = 30 * 60 * 1000) => {
  const onTimeoutRef = useRef(onTimeout);
  onTimeoutRef.current = onTimeout;

  useEffect(() => {
    if (!enabled) return;

    const markActive = () => {
      try {
        localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()));
      } catch {
        /* ignore */
      }
    };
    const lastActivity = () => {
      try {
        return Number(localStorage.getItem(LAST_ACTIVITY_KEY)) || Date.now();
      } catch {
        return Date.now();
      }
    };

    markActive();
    let lastWrite = Date.now();
    const onActivity = () => {
      // Throttle storage writes; scroll fires constantly.
      if (Date.now() - lastWrite > 15_000) {
        lastWrite = Date.now();
        markActive();
      }
    };

    ACTIVITY_EVENTS.forEach((evt) => window.addEventListener(evt, onActivity, { passive: true }));
    const timer = window.setInterval(() => {
      if (isSessionExpired(lastActivity(), maxIdleMs)) {
        window.clearInterval(timer);
        onTimeoutRef.current();
      }
    }, 30_000);

    return () => {
      window.clearInterval(timer);
      ACTIVITY_EVENTS.forEach((evt) => window.removeEventListener(evt, onActivity));
    };
  }, [enabled, maxIdleMs]);
};
