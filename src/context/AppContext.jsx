import React, { createContext, useCallback, useEffect, useRef, useState } from 'react';
import api, { setOnUnauthorized } from '../services/apiClient.js';
import translate from '../utils/i18n.js';
import { DEFAULT_CARE_TIMEZONE } from '../utils/dates.js';

export const AppContext = createContext(null);

export function applyAppearancePreferences(prefs = {}) {
  const root = document.documentElement;

  if (prefs.theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }

  if (prefs.fontSize === 'large') {
    root.style.fontSize = '17px';
  } else if (prefs.fontSize === 'xl') {
    root.style.fontSize = '19px';
  } else {
    root.style.fontSize = '16px';
  }

  if (prefs.highContrast) {
    root.classList.add('high-contrast');
  } else {
    root.classList.remove('high-contrast');
  }
}

export const AppProvider = ({ children }) => {
  const [currentUser, setCurrentUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [toasts, setToasts] = useState([]);
  const [activeFamilyId, setActiveFamilyId] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const [syncVersion, setSyncVersion] = useState(0);
  const [lastSyncEvent, setLastSyncEvent] = useState(null);
  const [sseConnected, setSseConnected] = useState(false);

  const seenEventIdsRef = useRef(new Set());
  const lastEventIdRef = useRef(null);

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (message, type = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, message, type }]);
      setTimeout(() => {
        removeToast(id);
      }, 4800);
    },
    [removeToast]
  );

  // Apply user accessibility & appearance preferences to document
  useEffect(() => {
    applyAppearancePreferences(currentUser?.preferences || {});
  }, [currentUser]);

  const refreshUnreadCount = useCallback(async () => {
    if (!currentUser) {
      setUnreadCount(0);
      return;
    }
    try {
      const res = await api.get('/notifications?unreadOnly=true', { skipAuthRedirect: true });
      setUnreadCount(res.data?.unreadCount || 0);
    } catch {
      // Ignore background count error
    }
  }, [currentUser]);

  const refreshUser = useCallback(async () => {
    try {
      const res = await api.get('/users/me', { skipAuthRedirect: true });
      const user = res.data?.user || null;
      setCurrentUser(user);
      if (user?.role === 'FAMILY_MEMBER' && user.familyProfile?.id) {
        setActiveFamilyId(user.familyProfile.id);
      }
      return user;
    } catch {
      setCurrentUser(null);
      return null;
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    setOnUnauthorized(() => {
      setCurrentUser(null);
    });
    refreshUser();
  }, [refreshUser]);

  // Authenticated Server-Sent Events (SSE) real-time synchronization + missed-event recovery
  useEffect(() => {
    if (!currentUser?.id) {
      setUnreadCount(0);
      setSseConnected(false);
      return undefined;
    }

    refreshUnreadCount();

    let closed = false;
    let source = null;
    let reconnectTimer = null;

    const connectSse = () => {
      if (closed || typeof window === 'undefined' || typeof EventSource === 'undefined') return;
      const base = import.meta.env.VITE_API_BASE_URL || '/api';
      const url = lastEventIdRef.current
        ? `${base}/events?lastEventId=${encodeURIComponent(lastEventIdRef.current)}`
        : `${base}/events`;

      try {
        source = new EventSource(url, { withCredentials: true });
      } catch {
        setSseConnected(false);
        return;
      }

      source.addEventListener('connected', () => {
        setSseConnected(true);
      });

      source.addEventListener('care-sync', (evt) => {
        try {
          const parsed = JSON.parse(evt.data);
          if (parsed?.id) {
            if (seenEventIdsRef.current.has(parsed.id)) return;
            seenEventIdsRef.current.add(parsed.id);
            if (seenEventIdsRef.current.size > 300) {
              const firstKey = seenEventIdsRef.current.values().next().value;
              seenEventIdsRef.current.delete(firstKey);
            }
            lastEventIdRef.current = parsed.id;
          }

          setLastSyncEvent(parsed);
          setSyncVersion((v) => v + 1);
          refreshUnreadCount();

          // Avoid duplicate confirmation toast for the user who initiated the action
          const isActor = parsed.actorUserId && parsed.actorUserId === currentUser.id;
          const inAppAlertsEnabled = currentUser?.preferences?.inAppAlerts !== false;
          if (
            inAppAlertsEnabled &&
            parsed.title &&
            (!isActor || parsed.notifyActor)
          ) {
            addToast(
              parsed.message ? `${parsed.title}: ${parsed.message}` : parsed.title,
              parsed.toastType || 'info'
            );
          }
        } catch {
          // Ignore malformed event payload
        }
      });

      source.onerror = () => {
        setSseConnected(false);
        if (source) {
          source.close();
          source = null;
        }
        if (!closed && !reconnectTimer) {
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            connectSse();
          }, 4000);
        }
      };
    };

    connectSse();

    // Fallback polling when SSE is unavailable or recovering
    const fallbackTimer = setInterval(() => {
      refreshUnreadCount();
      if (!source || source.readyState !== 1) {
        setSyncVersion((v) => v + 1);
      }
    }, 30000);

    return () => {
      closed = true;
      setSseConnected(false);
      clearInterval(fallbackTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (source) source.close();
    };
  }, [currentUser?.id, currentUser?.preferences?.inAppAlerts, refreshUnreadCount, addToast]);

  const login = async (email, password) => {
    const res = await api.post('/auth/login', { email, password }, { skipAuthRedirect: true });
    const user = res.data.user;
    setCurrentUser(user);
    if (user?.role === 'FAMILY_MEMBER' && user.familyProfile?.id) {
      setActiveFamilyId(user.familyProfile.id);
    } else {
      setActiveFamilyId('');
    }
    addToast(`Welcome back, ${user.name}`, 'success');
    return user;
  };

  const register = async (payload) => {
    const res = await api.post('/auth/register', payload, { skipAuthRedirect: true });
    const user = res.data.user;
    setCurrentUser(user);
    if (user?.familyProfile?.id) {
      setActiveFamilyId(user.familyProfile.id);
    }
    addToast('Family account created successfully.', 'success');
    return user;
  };

  const acceptInvite = async (payload) => {
    const res = await api.post('/auth/accept-invite', payload, { skipAuthRedirect: true });
    const user = res.data.user;
    setCurrentUser(user);
    if (user?.familyProfile?.id) {
      setActiveFamilyId(user.familyProfile.id);
    }
    addToast('Invitation accepted. Welcome to Parivaar Saathi!', 'success');
    return user;
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout', {}, { skipAuthRedirect: true });
    } catch {
      // Clear client state even if network call fails
    }
    lastEventIdRef.current = null;
    seenEventIdsRef.current.clear();
    setCurrentUser(null);
    setActiveFamilyId('');
    setUnreadCount(0);
    setSseConnected(false);
    addToast('Signed out safely.', 'info');
  };

  const language = currentUser?.preferences?.language || 'en-IN';
  const careTimezone = currentUser?.preferences?.timezone || DEFAULT_CARE_TIMEZONE;
  const t = useCallback((key, fallback) => translate(language, key, fallback), [language]);

  const value = {
    currentUser,
    setCurrentUser,
    authLoading,
    toasts,
    addToast,
    removeToast,
    activeFamilyId,
    setActiveFamilyId,
    unreadCount,
    refreshUnreadCount,
    syncVersion,
    lastSyncEvent,
    sseConnected,
    refreshUser,
    login,
    register,
    acceptInvite,
    logout,
    language,
    careTimezone,
    t,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};
