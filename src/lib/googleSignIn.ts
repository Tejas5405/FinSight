import type { FinSightApi } from '../api/client';
import type { LoginResult } from '../types';

export interface GoogleSignInVisibilityInput {
  clientId?: string | null;
  googleEnabled?: boolean | null;
  isMockMode?: boolean;
}

export function readGoogleClientId(raw?: string | null): string {
  const fromArg = typeof raw === 'string' ? raw : undefined;
  const metaEnv =
    (import.meta.env as Record<string, string | undefined> | undefined) || {};
  const value = fromArg ?? metaEnv.VITE_GOOGLE_CLIENT_ID ?? '';
  return value.trim();
}

/** GIS `renderButton` accepts a pixel width up to 400. */
export const GIS_MAX_BUTTON_WIDTH = 400;
export const GIS_LARGE_BUTTON_HEIGHT = 40;

export function googleButtonWidth(containerWidth: number): number {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) {
    return 0;
  }
  return Math.min(Math.floor(containerWidth), GIS_MAX_BUTTON_WIDTH);
}

export function shouldShowGoogleSignIn({
  clientId,
  googleEnabled,
  isMockMode = false,
}: GoogleSignInVisibilityInput): boolean {
  if (isMockMode) return false;
  if (!readGoogleClientId(clientId ?? '')) return false;
  return googleEnabled === true;
}

export async function submitGoogleCredential(
  credential: string,
  api: Pick<FinSightApi, 'loginWithGoogle'>
): Promise<LoginResult> {
  const token = credential.trim();
  if (!token) {
    throw new Error('Google sign-in did not return a credential.');
  }
  if (!api.loginWithGoogle) {
    throw new Error('Google sign-in is not available in this mode.');
  }
  return api.loginWithGoogle(token);
}

const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

let gisLoader: Promise<void> | null = null;

export function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Identity Services requires a browser.'));
  }
  if (window.google?.accounts?.id) {
    return Promise.resolve();
  }
  if (gisLoader) {
    return gisLoader;
  }

  gisLoader = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SCRIPT_SRC}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => reject(new Error('Unable to load Google Identity Services.')),
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoader = null;
      reject(new Error('Unable to load Google Identity Services.'));
    };
    document.head.appendChild(script);
  });

  return gisLoader;
}
