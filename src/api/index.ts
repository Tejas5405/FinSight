import type { FinSightApi } from './client';
import { httpFinSightApi, resolveApiBaseUrl } from './http';
import { mockFinSightApi } from './mock';

const env =
  (typeof import.meta !== 'undefined' &&
    (import.meta as { env?: Record<string, string | undefined> }).env) ||
  {};

const rawUseMock = env.VITE_USE_MOCK_API?.trim().toLowerCase();
const configuredBaseUrl = resolveApiBaseUrl();

/**
 * Use real FastAPI HTTP client when VITE_USE_MOCK_API="false" OR when an explicit
 * API base URL is configured. Default to mockFinSightApi when neither is set so
 * standalone frontend preview runs without a live PostgreSQL/FastAPI process.
 */
export const isMockApiMode: boolean =
  rawUseMock === 'true'
    ? true
    : rawUseMock === 'false'
    ? false
    : configuredBaseUrl.length === 0;

export const finSightApi: FinSightApi = isMockApiMode ? mockFinSightApi : httpFinSightApi;

export { FinSightApiError } from './client';
export type { FinSightApi } from './client';
export { HttpFinSightApi, httpFinSightApi } from './http';
export { mockFinSightApi } from './mock';
