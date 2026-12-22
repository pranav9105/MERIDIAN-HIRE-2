import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const HANDOFF_TTL_MS = 60 * 1000; // 60 seconds, single-use
const MAX_HANDOFFS = 1000;

export const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const GOOGLE_SCOPES = 'openid email profile';
export const OAUTH_STATE_COOKIE = 'oauth_state_nonce';

export interface VerifiedGoogleProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
  picture: string | null;
  nonce?: string;
}

export interface PendingOAuthState {
  nonceHash: string;
  oidcNonce: string;
  codeVerifier: string;
  mode: 'signin' | 'link';
  linkUserId: number | null;
  redirectUri: string;
  expiresAt: number;
}

export interface OAuthHandoffEntry {
  mode: 'signin' | 'link';
  token?: string;
  exp?: number;
  user: Record<string, any>;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __meridianGoogleStates?: Map<string, PendingOAuthState>;
  __meridianGoogleHandoffs?: Map<string, OAuthHandoffEntry>;
};

const pendingStates = (globalStore.__meridianGoogleStates ??= new Map());
const pendingHandoffs = (globalStore.__meridianGoogleHandoffs ??= new Map());

export type GoogleIdTokenVerifier = (
  idToken: string,
  expectedNonce?: string,
) => Promise<VerifiedGoogleProfile>;

let customVerifierForTests: GoogleIdTokenVerifier | null = null;

/**
 * Allows automated tests to plug in a deterministic verifier while keeping
 * production verification strictly backed by google-auth-library OAuth2Client.
 */
export function setGoogleIdTokenVerifier(verifier: GoogleIdTokenVerifier | null): void {
  customVerifierForTests = verifier;
}

export function getGoogleConfig() {
  const clientId = (process.env['GOOGLE_CLIENT_ID'] || '').trim();
  const clientSecret = (process.env['GOOGLE_CLIENT_SECRET'] || '').trim();
  return {
    clientId,
    clientSecret,
    configured: Boolean(clientId && clientSecret),
  };
}

export function getAppUrl(): string {
  const raw = (process.env['APP_URL'] || `http://localhost:${process.env['PORT'] || 3000}`).trim();
  return raw.replace(/\/+$/, '');
}

export function getGoogleRedirectUri(): string {
  return `${getAppUrl()}/auth/callback`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function base64Url(buf: Buffer): string {
  return buf.toString('base64').replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function createPkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = base64Url(crypto.randomBytes(32));
  const codeChallenge = base64Url(crypto.createHash('sha256').update(codeVerifier, 'ascii').digest());
  return { codeVerifier, codeChallenge };
}

export function createGoogleAuthorizationFlow(
  mode: 'signin' | 'link',
  linkUserId: number | null,
): { url: string; stateNonceCookie: string } {
  const { clientId, configured } = getGoogleConfig();
  if (!configured) {
    throw new Error(
      'Google Sign-In is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Settings > Secrets.',
    );
  }

  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldest = pendingStates.keys().next().value;
    if (!oldest) break;
    pendingStates.delete(oldest);
  }

  const state = crypto.randomBytes(32).toString('hex');
  const cookieNonce = crypto.randomBytes(32).toString('hex');
  const oidcNonce = crypto.randomBytes(24).toString('hex');
  const { codeVerifier, codeChallenge } = createPkcePair();
  const redirectUri = getGoogleRedirectUri();

  pendingStates.set(state, {
    nonceHash: sha256Hex(cookieNonce),
    oidcNonce,
    codeVerifier,
    mode,
    linkUserId,
    redirectUri,
    expiresAt: now + STATE_TTL_MS,
  });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: GOOGLE_SCOPES,
    state,
    nonce: oidcNonce,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    prompt: mode === 'link' ? 'select_account' : 'select_account',
    access_type: 'online',
  });

  return {
    url: `${GOOGLE_AUTH_URL}?${params.toString()}`,
    stateNonceCookie: cookieNonce,
  };
}

export function consumeGoogleOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): PendingOAuthState | null {
  if (!incomingState || !cookieNonce) return null;
  const entry = pendingStates.get(incomingState);
  if (!entry) return null;
  pendingStates.delete(incomingState); // Single-use CSRF defense
  if (entry.expiresAt <= Date.now()) return null;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
    return null;
  }
  return entry;
}

export async function exchangeGoogleCodeForIdToken(
  code: string,
  codeVerifier: string,
  redirectUri: string,
): Promise<string> {
  const { clientId, clientSecret, configured } = getGoogleConfig();
  if (!configured) {
    throw new Error('Google OAuth credentials are not configured on the server.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const body = new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: codeVerifier,
    });
    const res = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: controller.signal,
    });

    const payload = (await res.json().catch(() => null)) as
      | { id_token?: string; error?: string; error_description?: string }
      | null;

    if (!res.ok || !payload?.id_token) {
      throw new Error(
        payload?.error_description || payload?.error || 'Failed to exchange Google authorization code.',
      );
    }
    return payload.id_token;
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyGoogleIdToken(
  idToken: string,
  expectedNonce?: string,
): Promise<VerifiedGoogleProfile> {
  if (!idToken || typeof idToken !== 'string' || idToken.split('.').length !== 3) {
    throw new Error('Invalid Google ID token format.');
  }

  if (customVerifierForTests) {
    const profile = await customVerifierForTests(idToken, expectedNonce);
    if (!profile.emailVerified) {
      throw new Error('Google account email must be verified.');
    }
    if (expectedNonce && profile.nonce !== expectedNonce) {
      throw new Error('Google ID token nonce mismatch.');
    }
    return profile;
  }

  const { clientId } = getGoogleConfig();
  if (!clientId) {
    throw new Error('GOOGLE_CLIENT_ID is not configured on the server.');
  }

  const client = new OAuth2Client(clientId);
  const ticket = await client.verifyIdToken({
    idToken,
    audience: clientId,
  });
  const payload = ticket.getPayload();
  if (!payload) {
    throw new Error('Google ID token payload is empty.');
  }

  const issuer = payload.iss;
  if (issuer !== 'https://accounts.google.com' && issuer !== 'accounts.google.com') {
    throw new Error('Invalid Google ID token issuer.');
  }

  if (!payload.sub || !payload.email) {
    throw new Error('Google ID token is missing required profile claims.');
  }

  if (payload.email_verified !== true) {
    throw new Error('Your Google email address must be verified before signing in.');
  }

  if (expectedNonce) {
    if (!payload.nonce || payload.nonce.length !== expectedNonce.length) {
      throw new Error('Google ID token nonce verification failed.');
    }
    const a = Buffer.from(payload.nonce, 'utf8');
    const b = Buffer.from(expectedNonce, 'utf8');
    if (!crypto.timingSafeEqual(a, b)) {
      throw new Error('Google ID token nonce verification failed.');
    }
  }

  const picture =
    payload.picture && /^https:\/\//i.test(payload.picture) ? payload.picture : null;

  return {
    sub: payload.sub,
    email: payload.email.trim().toLowerCase(),
    emailVerified: true,
    name: (payload.name || payload.email.split('@')[0] || 'Meridian User').trim().slice(0, 120),
    picture,
    nonce: payload.nonce,
  };
}

export function createOAuthHandoff(entry: Omit<OAuthHandoffEntry, 'expiresAt'>): string {
  const now = Date.now();
  for (const [k, v] of pendingHandoffs.entries()) {
    if (v.expiresAt <= now) pendingHandoffs.delete(k);
  }
  while (pendingHandoffs.size >= MAX_HANDOFFS) {
    const oldest = pendingHandoffs.keys().next().value;
    if (!oldest) break;
    pendingHandoffs.delete(oldest);
  }
  const code = crypto.randomBytes(32).toString('hex');
  pendingHandoffs.set(code, { ...entry, expiresAt: now + HANDOFF_TTL_MS });
  return code;
}

export function consumeOAuthHandoff(code: string | undefined): OAuthHandoffEntry | null {
  if (!code || typeof code !== 'string') return null;
  const entry = pendingHandoffs.get(code);
  if (!entry) return null;
  pendingHandoffs.delete(code); // Single-use handoff
  if (entry.expiresAt <= Date.now()) return null;
  return entry;
}

export function renderGoogleCallbackHtml(
  success: boolean,
  options: { handoffCode?: string; mode?: 'signin' | 'link'; error?: string } = {},
): string {
  const payload = success
    ? {
        type: 'OAUTH_AUTH_SUCCESS',
        mode: options.mode || 'signin',
        handoffCode: options.handoffCode,
      }
    : {
        type: 'OAUTH_AUTH_ERROR',
        mode: options.mode || 'signin',
        error: options.error || 'Google authentication failed.',
      };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const title = success ? 'Google Sign-In Successful' : 'Google Sign-In Error';
  const heading = success ? 'Connected to Google' : 'Sign-in could not be completed';
  const message = success
    ? 'Returning you to Meridian Hire. This window will close automatically.'
    : options.error || 'You can close this window and try again in Meridian Hire.';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title} — Meridian Hire</title>
    <style>
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
      .card { max-width: 380px; background: #1e293b; border: 1px solid rgba(255,255,255,0.1); border-radius: 12px; padding: 28px; }
      h1 { font-size: 18px; margin: 0 0 8px; }
      p { font-size: 13px; color: #cbd5e1; margin: 0; line-height: 1.5; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>${heading}</h1>
      <p id="status"></p>
    </div>
    <script>
      (function () {
        document.getElementById('status').textContent = ${JSON.stringify(message).replace(/</g, '\\u003c')};
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          setTimeout(function () { window.close(); }, 120);
        } else {
          window.location.href = '/';
        }
      })();
    </script>
  </body>
</html>`;
}
