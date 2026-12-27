export type FinSightApiMode = 'demo' | 'live';

export interface ApiModeInput {
  rawUseMock?: string;
  rawBaseUrl?: string;
  isProd: boolean;
}

export interface ResolvedApiMode {
  mode: FinSightApiMode;
  isMockApiMode: boolean;
  apiBaseUrl: string;
  isMisconfigured: boolean;
  error: string | null;
}

/**
 * Resolve whether FinSight runs in explicit demo (mock) mode or live FastAPI mode.
 *
 * Rules:
 * - VITE_USE_MOCK_API="true"  -> explicit demo mode
 * - VITE_USE_MOCK_API="false" -> explicit live mode (never falls back to mock)
 * - Unrecognized non-empty VITE_USE_MOCK_API -> fail closed to live + configuration error
 * - Unset VITE_USE_MOCK_API + non-empty VITE_API_BASE_URL -> live mode
 * - Unset VITE_USE_MOCK_API + empty VITE_API_BASE_URL:
 *     - Production build (isProd=true) -> NEVER silently fall back to mock; surface configuration error
 *     - Development server (isProd=false) -> default to demo mode for standalone local preview
 */
export function resolveApiMode({ rawUseMock, rawBaseUrl, isProd }: ApiModeInput): ResolvedApiMode {
  const normalizedMock = rawUseMock?.trim().toLowerCase() ?? '';
  const apiBaseUrl = rawBaseUrl?.trim().replace(/\/+$/, '') ?? '';

  if (normalizedMock === 'true') {
    return {
      mode: 'demo',
      isMockApiMode: true,
      apiBaseUrl,
      isMisconfigured: false,
      error: null,
    };
  }

  if (normalizedMock === 'false') {
    return {
      mode: 'live',
      isMockApiMode: false,
      apiBaseUrl,
      isMisconfigured: false,
      error: null,
    };
  }

  if (normalizedMock.length > 0) {
    return {
      mode: 'live',
      isMockApiMode: false,
      apiBaseUrl,
      isMisconfigured: true,
      error: `Invalid VITE_USE_MOCK_API value "${rawUseMock?.trim()}". Set it explicitly to "true" (demo mode) or "false" (live backend mode).`,
    };
  }

  if (apiBaseUrl.length > 0) {
    return {
      mode: 'live',
      isMockApiMode: false,
      apiBaseUrl,
      isMisconfigured: false,
      error: null,
    };
  }

  if (isProd) {
    return {
      mode: 'live',
      isMockApiMode: false,
      apiBaseUrl: '',
      isMisconfigured: true,
      error:
        'FinSight production mode requires explicit API configuration. Set VITE_USE_MOCK_API="true" to deploy the standalone portfolio demo, or set VITE_USE_MOCK_API="false" with VITE_API_BASE_URL (or a same-origin /api proxy) for the live FastAPI backend.',
    };
  }

  return {
    mode: 'demo',
    isMockApiMode: true,
    apiBaseUrl: '',
    isMisconfigured: false,
    error: null,
  };
}
