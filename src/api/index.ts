import type { FinSightApi } from './client';
import { httpFinSightApi } from './http';
import { mockFinSightApi } from './mock';
import { resolveApiMode } from './mode';

const metaEnv =
  (typeof import.meta !== 'undefined' &&
    (import.meta as { env?: Record<string, string | boolean | undefined> }).env) ||
  {};

const rawUseMock =
  typeof metaEnv.VITE_USE_MOCK_API === 'string' ? metaEnv.VITE_USE_MOCK_API : undefined;
const rawBaseUrl =
  typeof metaEnv.VITE_API_BASE_URL === 'string' ? metaEnv.VITE_API_BASE_URL : undefined;
const isProd = metaEnv.PROD === true || metaEnv.MODE === 'production';

/**
 * Explicit demo vs live mode selection:
 * - Production builds never silently fall back to mockFinSightApi when env vars are unset.
 * - Demo mode requires VITE_USE_MOCK_API="true" in production (local dev defaults to demo).
 */
export const resolvedApiMode = resolveApiMode({ rawUseMock, rawBaseUrl, isProd });
export const isMockApiMode: boolean = resolvedApiMode.isMockApiMode;
export const isApiModeMisconfigured: boolean = resolvedApiMode.isMisconfigured;
export const apiModeError: string | null = resolvedApiMode.error;

export const finSightApi: FinSightApi = isMockApiMode ? mockFinSightApi : httpFinSightApi;

export { FinSightApiError } from './client';
export type { FinSightApi } from './client';
export { HttpFinSightApi, httpFinSightApi } from './http';
export { mockFinSightApi } from './mock';
