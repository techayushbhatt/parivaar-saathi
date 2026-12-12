import React, { createContext, useCallback, useEffect, useState } from 'react';
import api, { setOnUnauthorized } from '../services/apiClient.js';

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

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (message, type = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, message, type }]);
      setTimeout(() => {
        removeToast(id);
      }, 4500);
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

  useEffect(() => {
    if (currentUser) {
      refreshUnreadCount();
    } else {
      setUnreadCount(0);
    }
  }, [currentUser, refreshUnreadCount]);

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
    addToast('Invitation accepted. Welcome to Parivaar Saathi!', 'success');
    return user;
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout', {}, { skipAuthRedirect: true });
    } catch {
      // Clear client state even if network call fails
    }
    setCurrentUser(null);
    setActiveFamilyId('');
    setUnreadCount(0);
    addToast('Signed out safely.', 'info');
  };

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
    refreshUser,
    login,
    register,
    acceptInvite,
    logout,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};
