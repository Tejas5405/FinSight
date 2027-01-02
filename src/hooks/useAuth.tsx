import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiModeError, finSightApi, isMockApiMode } from '../api';
import type { AuthUser } from '../types';

export type { AuthUser } from '../types';

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  authError: string | null;
  isMockMode: boolean;
  isAuthenticated: boolean;
  retryAuth: () => void;
  signIn: (
    email: string,
    password: string,
    totpCode?: string
  ) => Promise<{ mfaRequired?: boolean; mfaToken?: string | null } | void>;
  signInWithGoogle: (
    credential: string
  ) => Promise<{ mfaRequired?: boolean; mfaToken?: string | null } | void>;
  completeMfaLogin: (mfaToken: string, totpCode: string) => Promise<void>;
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
  const [isLoading, setIsLoading] = React.useState<boolean>(() => !isMockApiMode && !apiModeError);
  const [authError, setAuthError] = React.useState<string | null>(() => apiModeError);
  const [authCheckNonce, setAuthCheckNonce] = React.useState(0);

  const retryAuth = React.useCallback(() => {
    if (apiModeError) {
      setAuthError(apiModeError);
      setIsLoading(false);
      return;
    }
    setAuthError(null);
    setIsLoading(true);
    setAuthCheckNonce((n) => n + 1);
  }, []);

  React.useEffect(() => {
    if (isMockApiMode) {
      setIsLoading(false);
      return;
    }
    if (apiModeError) {
      setUser(null);
      setAuthError(apiModeError);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const me = await finSightApi.me();
        if (!cancelled) {
          setUser(me);
          setAuthError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setUser(null);
          setAuthError(
            err instanceof Error
              ? err.message
              : 'Unable to verify session with the FinSight backend API.'
          );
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
  }, [authCheckNonce]);

  React.useEffect(() => {
    if (isMockApiMode) return;
    const onUnauthorized = () => {
      setUser((prev) => {
        if (!prev) return prev;
        queryClient.clear();
        return null;
      });
      setAuthError(null);
    };
    window.addEventListener('finsight:unauthorized', onUnauthorized);
    return () => {
      window.removeEventListener('finsight:unauthorized', onUnauthorized);
    };
  }, [queryClient]);

  const signIn = React.useCallback(
    async (email: string, password: string, totpCode?: string) => {
      if (apiModeError) {
        throw new Error(apiModeError);
      }
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail.includes('@') || password.length < 8) {
        throw new Error('Enter a valid email address and password (minimum 8 characters).');
      }

      const res = await finSightApi.login(cleanEmail, password, totpCode);
      if (res.mfaRequired) {
        return { mfaRequired: true, mfaToken: res.mfaToken };
      }
      if (!res.user) {
        throw new Error('Sign-in succeeded without a user profile.');
      }

      if (isMockApiMode) {
        try {
          window.sessionStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(res.user));
        } catch {
          // Ignore storage errors
        }
      }
      setAuthError(null);
      setUser(res.user);
      queryClient.clear();
    },
    [queryClient]
  );

  const signInWithGoogle = React.useCallback(
    async (credential: string) => {
      if (apiModeError) {
        throw new Error(apiModeError);
      }
      if (!finSightApi.loginWithGoogle) {
        throw new Error('Google sign-in is not available in this mode.');
      }
      const { submitGoogleCredential } = await import('../lib/googleSignIn');
      const res = await submitGoogleCredential(credential, finSightApi);
      if (res.mfaRequired) {
        return { mfaRequired: true, mfaToken: res.mfaToken };
      }
      if (!res.user) {
        throw new Error('Google sign-in succeeded without a user profile.');
      }
      setAuthError(null);
      setUser(res.user);
      queryClient.clear();
    },
    [queryClient]
  );

  const completeMfaLogin = React.useCallback(
    async (mfaToken: string, totpCode: string) => {
      if (!finSightApi.completeMfaLogin) {
        throw new Error('MFA login is not available in this mode.');
      }
      const res = await finSightApi.completeMfaLogin(mfaToken, totpCode);
      if (!res.user) {
        throw new Error('MFA verification succeeded without a user profile.');
      }
      setAuthError(null);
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
        if (!finSightApi.register) {
          throw new Error('Self-service registration is not available.');
        }
        const res = await finSightApi.register({
          fullName: cleanName,
          email: cleanEmail,
          password: input.password,
          role: input.role || 'Cloud FinOps Engineer',
        });
        if (!res.user) {
          throw new Error(
            'If this email can be used, the workspace is ready. Sign in if you already have an account.'
          );
        }
        setAuthError(null);
        setUser(res.user);
        queryClient.clear();
        return;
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
      setAuthError(null);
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
    setAuthError(null);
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
    setAuthError(null);
    setUser(null);
    queryClient.clear();
  }, [queryClient]);

  const value = React.useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      authError,
      isMockMode: isMockApiMode,
      isAuthenticated: user !== null,
      retryAuth,
      signIn,
      signInWithGoogle,
      completeMfaLogin,
      signUp,
      enterDemoMode,
      signOut,
    }),
    [user, isLoading, authError, retryAuth, signIn, signInWithGoogle, completeMfaLogin, signUp, enterDemoMode, signOut]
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
