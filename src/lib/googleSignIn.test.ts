import test from 'node:test';
import assert from 'node:assert/strict';
import { HttpFinSightApi } from '../api/http';
import {
  GIS_MAX_BUTTON_WIDTH,
  googleButtonWidth,
  readGoogleClientId,
  shouldShowGoogleSignIn,
  submitGoogleCredential,
} from './googleSignIn';

test('shouldShowGoogleSignIn hides the button when the Vite client id is missing', () => {
  assert.equal(
    shouldShowGoogleSignIn({
      clientId: '',
      googleEnabled: true,
      isMockMode: false,
    }),
    false
  );
  assert.equal(
    shouldShowGoogleSignIn({
      clientId: '   ',
      googleEnabled: true,
      isMockMode: false,
    }),
    false
  );
  assert.equal(
    shouldShowGoogleSignIn({
      clientId: undefined,
      googleEnabled: true,
      isMockMode: false,
    }),
    false
  );
});

test('shouldShowGoogleSignIn hides the button when the backend reports google_enabled=false', () => {
  assert.equal(
    shouldShowGoogleSignIn({
      clientId: 'frontend-client-id.apps.googleusercontent.com',
      googleEnabled: false,
      isMockMode: false,
    }),
    false
  );
});

test('shouldShowGoogleSignIn hides the button in mock/demo mode', () => {
  assert.equal(
    shouldShowGoogleSignIn({
      clientId: 'frontend-client-id.apps.googleusercontent.com',
      googleEnabled: true,
      isMockMode: true,
    }),
    false
  );
});

test('shouldShowGoogleSignIn shows the button when client id and backend config allow it', () => {
  assert.equal(
    shouldShowGoogleSignIn({
      clientId: 'frontend-client-id.apps.googleusercontent.com',
      googleEnabled: true,
      isMockMode: false,
    }),
    true
  );
});

test('googleButtonWidth matches the form column up to the GIS 400px maximum', () => {
  assert.equal(googleButtonWidth(396), 396);
  assert.equal(googleButtonWidth(320.9), 320);
  assert.equal(googleButtonWidth(400), GIS_MAX_BUTTON_WIDTH);
  assert.equal(googleButtonWidth(496), GIS_MAX_BUTTON_WIDTH);
  assert.equal(googleButtonWidth(0), 0);
  assert.equal(googleButtonWidth(-12), 0);
  assert.equal(googleButtonWidth(Number.NaN), 0);
});

test('readGoogleClientId trims VITE_GOOGLE_CLIENT_ID', () => {
  assert.equal(readGoogleClientId('  abc.apps.googleusercontent.com  '), 'abc.apps.googleusercontent.com');
  assert.equal(readGoogleClientId(undefined), '');
});

test('submitGoogleCredential posts the Google ID token through the API client', async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const client = new HttpFinSightApi({
    baseUrl: 'http://localhost:8000',
    fetchFn: async (input, init) => {
      calls.push({ url: String(input), init });
      return new Response(
        JSON.stringify({
          user: {
            id: 'user-1',
            email: 'google.user@finsight.dev',
            fullName: 'Google User',
            role: 'Cloud FinOps Engineer',
            mode: 'authenticated',
          },
          mfaRequired: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  const result = await submitGoogleCredential('google-id-token', client);
  assert.equal(result.user?.email, 'google.user@finsight.dev');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init?.method, 'POST');
  assert.equal(calls[0].init?.credentials, 'include');
  assert.equal(new URL(calls[0].url).pathname, '/api/auth/google');
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), { credential: 'google-id-token' });
});

test('submitGoogleCredential returns the MFA challenge from the API client', async () => {
  const client = new HttpFinSightApi({
    baseUrl: 'http://localhost:8000',
    fetchFn: async () =>
      new Response(JSON.stringify({ mfaRequired: true, mfaToken: 'mfa-challenge', user: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  });

  const result = await submitGoogleCredential('google-id-token', client);
  assert.equal(result.mfaRequired, true);
  assert.equal(result.mfaToken, 'mfa-challenge');
});
