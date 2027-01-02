import * as React from 'react';
import { finSightApi } from '../../api';
import { useTheme } from '../../hooks/useTheme';
import {
  GIS_LARGE_BUTTON_HEIGHT,
  googleButtonWidth,
  loadGoogleIdentityScript,
  readGoogleClientId,
  shouldShowGoogleSignIn,
} from '../../lib/googleSignIn';

const RESIZE_DEBOUNCE_MS = 100;

export function GoogleSignInButton({
  mode,
  disabled,
  isMockMode = false,
  onCredential,
}: Readonly<{
  mode: 'signin' | 'signup';
  disabled?: boolean;
  isMockMode?: boolean;
  onCredential: (credential: string) => Promise<void> | void;
}>) {
  const { theme } = useTheme();
  const measureRef = React.useRef<HTMLDivElement | null>(null);
  const buttonRef = React.useRef<HTMLDivElement | null>(null);
  const onCredentialRef = React.useRef(onCredential);
  const initializedClientIdRef = React.useRef<string | null>(null);
  const clientId = readGoogleClientId();
  const [googleEnabled, setGoogleEnabled] = React.useState<boolean | null>(null);
  const [width, setWidth] = React.useState(0);

  React.useEffect(() => {
    onCredentialRef.current = onCredential;
  }, [onCredential]);

  React.useEffect(() => {
    let cancelled = false;
    if (isMockMode || !clientId || !finSightApi.getAuthConfig) {
      setGoogleEnabled(false);
      return;
    }
    void (async () => {
      try {
        const config = await finSightApi.getAuthConfig?.();
        if (!cancelled) {
          setGoogleEnabled(Boolean(config?.google_enabled));
        }
      } catch {
        if (!cancelled) {
          setGoogleEnabled(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [clientId, isMockMode]);

  const visible = shouldShowGoogleSignIn({
    clientId,
    googleEnabled,
    isMockMode,
  });

  React.useEffect(() => {
    const node = measureRef.current;
    if (!visible || !node) return;

    let debounceTimer: number | undefined;
    const updateWidth = () => {
      const next = googleButtonWidth(node.getBoundingClientRect().width);
      setWidth((current) => (current === next ? current : next));
    };

    updateWidth();
    const observer = new ResizeObserver(() => {
      window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(updateWidth, RESIZE_DEBOUNCE_MS);
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
      window.clearTimeout(debounceTimer);
    };
  }, [visible]);

  React.useEffect(() => {
    if (!visible || disabled || width <= 0) return;
    const node = buttonRef.current;
    if (!node) return;
    let cancelled = false;

    void (async () => {
      try {
        await loadGoogleIdentityScript();
        if (cancelled || !buttonRef.current || !window.google?.accounts?.id) return;
        buttonRef.current.innerHTML = '';
        if (initializedClientIdRef.current !== clientId) {
          window.google.accounts.id.initialize({
            client_id: clientId,
            auto_select: false,
            cancel_on_tap_outside: true,
            ux_mode: 'popup',
            callback: (response) => {
              const credential = response.credential?.trim();
              if (!credential) return;
              void onCredentialRef.current(credential);
            },
          });
          initializedClientIdRef.current = clientId;
        }
        window.google.accounts.id.renderButton(buttonRef.current, {
          type: 'standard',
          theme: theme === 'dark' ? 'filled_black' : 'outline',
          size: 'large',
          text: mode === 'signup' ? 'signup_with' : 'signin_with',
          shape: 'rectangular',
          logo_alignment: 'left',
          width,
        });
      } catch {
        if (buttonRef.current) {
          buttonRef.current.innerHTML = '';
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [clientId, disabled, mode, theme, visible, width]);

  if (!visible) {
    return null;
  }

  return (
    <div className="space-y-3">
      <div className="relative py-1">
        <div className="absolute inset-0 flex items-center">
          <span className="w-full border-t border-fs-border-subtle" />
        </div>
        <div className="relative flex justify-center text-[11px]">
          <span className="bg-fs-surface px-2.5 text-fs-ink-muted">or continue with Google</span>
        </div>
      </div>
      {/* GIS caps renderButton at 400px. The wrapper stays full form width up to that cap so the button can match Sign In. */}
      <div className="mx-auto w-full max-w-[400px]">
        <div
          ref={measureRef}
          className="flex w-full items-center justify-center"
          style={{ height: GIS_LARGE_BUTTON_HEIGHT }}
        >
          <div
            ref={buttonRef}
            className="flex h-10 w-full items-center justify-center [&>div]:h-10"
            aria-label={mode === 'signup' ? 'Sign up with Google' : 'Sign in with Google'}
          />
        </div>
      </div>
    </div>
  );
}
