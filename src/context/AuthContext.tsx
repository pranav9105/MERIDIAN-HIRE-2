import React, { createContext, useContext, useState, useCallback } from 'react';
import { api, setAuthToken } from '../services/api.ts';
import type { AuthUser } from '../types.ts';

interface AuthContextValue {
  user: AuthUser | null;
  loginIntroId: number;
  clearLoginIntro: () => void;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (
    fullName: string,
    email: string,
    password: string,
    role?: 'candidate' | 'recruiter',
    companyName?: string,
  ) => Promise<AuthUser>;
  applyGoogleSession: (token: string, googleUser: AuthUser) => AuthUser;
  completeGoogleRole: (role: 'candidate' | 'recruiter', companyName?: string) => Promise<AuthUser>;
  unlinkGoogleAccount: () => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loginIntroId, setLoginIntroId] = useState(0);

  const clearLoginIntro = useCallback(() => {
    setLoginIntroId(0);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.post('/auth/login', { email, password });
    setAuthToken(res.data.token);
    setUser(res.data.user);
    setLoginIntroId((id) => id + 1 || 1);
    return res.data.user as AuthUser;
  }, []);

  const register = useCallback(
    async (
      fullName: string,
      email: string,
      password: string,
      role: 'candidate' | 'recruiter' = 'candidate',
      companyName?: string,
    ) => {
      const res = await api.post('/auth/register', {
        fullName,
        email,
        password,
        role,
        companyName: companyName?.trim() || undefined,
      });
      setAuthToken(res.data.token);
      setUser(res.data.user);
      setLoginIntroId((id) => id + 1 || 1);
      return res.data.user as AuthUser;
    },
    [],
  );

  const applyGoogleSession = useCallback((token: string, googleUser: AuthUser) => {
    setAuthToken(token);
    setUser(googleUser);
    // Defer the cinematic intro until first-time Google users finish choosing their role
    if (!googleUser.needsRoleSelection) {
      setLoginIntroId((id) => id + 1 || 1);
    }
    return googleUser;
  }, []);

  const completeGoogleRole = useCallback(
    async (role: 'candidate' | 'recruiter', companyName?: string) => {
      const res = await api.post('/auth/google/complete-role', {
        role,
        companyName: companyName?.trim() || undefined,
      });
      setAuthToken(res.data.token);
      setUser(res.data.user);
      setLoginIntroId((id) => id + 1 || 1);
      return res.data.user as AuthUser;
    },
    [],
  );

  const unlinkGoogleAccount = useCallback(async () => {
    const res = await api.post('/auth/google/unlink');
    setUser(res.data.user);
    return res.data.user as AuthUser;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // ignore network error on logout
    }
    setAuthToken(null);
    setUser(null);
    setLoginIntroId(0);
  }, []);

  const refreshUser = useCallback(async () => {
    const res = await api.get('/auth/me');
    setUser(res.data.user);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loginIntroId,
        clearLoginIntro,
        login,
        register,
        applyGoogleSession,
        completeGoogleRole,
        unlinkGoogleAccount,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
