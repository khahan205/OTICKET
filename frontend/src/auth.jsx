import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, post } from './api.js';
import { tx } from './i18n.jsx';

const AuthContext = createContext(null);

// Wraps the whole app: any component calls useAuth() to know who is logged in
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false); // false until we know for sure whether the user is logged in

  useEffect(() => {
    api('/auth/me')
      .then((data) => setUser(data.user))
      .catch(() => setUser(null))
      .finally(() => setReady(true));
  }, []);

  const login = useCallback(async (email, password) => {
    const data = await post('/auth/login', { email, password });
    setUser(data.user);
    return data.user;
  }, []);

  const register = useCallback(async (fields) => {
    const data = await post('/auth/register', fields);
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    await post('/auth/logout').catch(() => {});
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, ready, login, register, logout }), [user, ready, login, register, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error(tx('useAuth phải được dùng bên trong <AuthProvider>'));
  return ctx;
}
