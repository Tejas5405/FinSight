import * as React from 'react';
import { finSightApi } from '../../api';
import { useTheme } from '../../hooks/useTheme';
import {
  loadGoogleIdentityScript,
  readGoogleClientId,
  shouldShowGoogleSignIn,
} from '../../lib/googleSignIn';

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
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const onCredentialRef = React.useRef(onCredential);
  const initializedClientIdRef = React.useRef<string | null>(null);
  const clientId = readGoogleClientId();
  const [googleEnabled, setGoogleEnabled] = React.useState<boolean | null>(null);
  const [width, setWidth] = React.useState(320);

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
    const node = containerRef.current;
    if (!node) return;
    const updateWidth = () => {
      const next = Math.max(240, Math.min(400, Math.floor(node.clientWidth || 320)));
      setWidth(next);
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);

  React.useEffect(() => {
    if (!visible || disabled) return;
    const node = containerRef.current;
    if (!node) return;
    let cancelled = false;

    void (async () => {
      try {
        await loadGoogleIdentityScript();
        if (cancelled || !containerRef.current || !window.google?.accounts?.id) return;
        containerRef.current.innerHTML = '';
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
        window.google.accounts.id.renderButton(containerRef.current, {
          type: 'standard',
          theme: theme === 'dark' ? 'filled_black' : 'outline',
          size: 'large',
          text: mode === 'signup' ? 'signup_with' : 'signin_with',
          shape: 'rectangular',
          logo_alignment: 'left',
          width,
        });
      } catch {
        if (containerRef.current) {
          containerRef.current.innerHTML = '';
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
      <div
        ref={containerRef}
        className="flex min-h-10 w-full justify-center [&>div]:w-full"
        aria-label={mode === 'signup' ? 'Sign up with Google' : 'Sign in with Google'}
      />
    </div>
  );
}
