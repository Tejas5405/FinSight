import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { finSightApi, isMockApiMode } from '../api';
import type { AuthUser } from '../types';

export type { AuthUser } from '../types';

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  isMockMode: boolean;
  isAuthenticated: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (input: {
    fullName: string;
    email: string;
    password: string;
    role: string;
  }) => Promise<void>;
  enterDemoMode: () => void;
  signOut: () => Promise<void>;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

const DEMO_SESSION_KEY = 'finsight-demo-session';

const DEMO_USER_PROFILE: AuthUser = {
  id: 'demo-user-01',
  email: 'elena.vance@acme-cloud.io',
  fullName: 'Elena Vance',
  role: 'Principal Cloud Architect',
  mode: 'demo',
};

function readPersistedDemoUser(): AuthUser | null {
  if (!isMockApiMode) return null;
  try {
    const raw = window.sessionStorage.getItem(DEMO_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthUser;
    if (parsed && parsed.mode === 'demo' && parsed.email) {
      return parsed;
    }
    return DEMO_USER_PROFILE;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  // Cookie-based HTTP sessions hydrate via GET /api/me; never store JWTs in localStorage/sessionStorage.
  const [user, setUser] = React.useState<AuthUser | null>(() => readPersistedDemoUser());
  const [isLoading, setIsLoading] = React.useState<boolean>(() => !isMockApiMode);

  React.useEffect(() => {
    if (isMockApiMode) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const me = await finSightApi.me();
        if (!cancelled) {
          setUser(me);
        }
      } catch {
        if (!cancelled) {
          setUser(null);
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const signIn = React.useCallback(
    async (email: string, password: string) => {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail.includes('@') || password.length < 8) {
        throw new Error('Enter a valid email address and password (minimum 8 characters).');
      }

      if (!isMockApiMode) {
        const res = await finSightApi.login(cleanEmail, password);
        setUser(res.user);
        queryClient.clear();
        return;
      }

      const res = await finSightApi.login(cleanEmail, password);
      try {
        window.sessionStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(res.user));
      } catch {
        // Ignore storage errors
      }
      setUser(res.user);
      queryClient.clear();
    },
    [queryClient]
  );

  const signUp = React.useCallback(
    async (input: { fullName: string; email: string; password: string; role: string }) => {
      const cleanEmail = input.email.trim().toLowerCase();
      const cleanName = input.fullName.trim();
      if (cleanName.length < 2) {
        throw new Error('Please enter your full name.');
      }
      if (!cleanEmail.includes('@')) {
        throw new Error('Please enter a valid work email.');
      }
      if (input.password.length < 8) {
        throw new Error('Password must be at least 8 characters long.');
      }

      if (!isMockApiMode) {
        throw new Error(
          'Self-service registration is disabled when connected to the FinSight backend. Sign in with an administrator-provisioned or seeded workspace account.'
        );
      }

      await new Promise((r) => setTimeout(r, 250));
      const demoUser: AuthUser = {
        id: 'demo-user-01',
        email: cleanEmail,
        fullName: cleanName,
        role: input.role || 'Cloud FinOps Engineer',
        mode: 'demo',
      };
      try {
        window.sessionStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(demoUser));
      } catch {
        // Ignore storage errors
      }
      setUser(demoUser);
      queryClient.clear();
    },
    [queryClient]
  );

  const enterDemoMode = React.useCallback(() => {
    if (!isMockApiMode) {
      return;
    }
    try {
      window.sessionStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(DEMO_USER_PROFILE));
    } catch {
      // Ignore storage errors
    }
    setUser(DEMO_USER_PROFILE);
    queryClient.clear();
  }, [queryClient]);

  const signOut = React.useCallback(async () => {
    try {
      window.sessionStorage.removeItem(DEMO_SESSION_KEY);
    } catch {
      // Ignore storage errors
    }
    if (!isMockApiMode && finSightApi.logout) {
      try {
        await finSightApi.logout();
      } catch {
        // Proceed with local sign-out state cleanup
      }
    }
    setUser(null);
    queryClient.clear();
  }, [queryClient]);

  const value = React.useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      isMockMode: isMockApiMode,
      isAuthenticated: user !== null,
      signIn,
      signUp,
      enterDemoMode,
      signOut,
    }),
    [user, isLoading, signIn, signUp, enterDemoMode, signOut]
  );

  return React.createElement(AuthContext.Provider, { value }, children);
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
