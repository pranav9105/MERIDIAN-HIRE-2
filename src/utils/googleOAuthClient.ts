import { api, extractApiError } from '../services/api.ts';
import type { AuthUser } from '../types.ts';

export interface GooglePopupResult {
  mode: 'signin' | 'link';
  token?: string;
  user: AuthUser;
}

/**
 * Opens Google's official OAuth 2.0 authorization URL directly in a popup window
 * from a user click gesture (avoiding iframe blocking and popup blockers),
 * strictly verifies same-origin postMessage events from that exact popup handle,
 * and exchanges the single-use handoff code for the application's session payload.
 */
export async function launchGoogleOAuthPopup(
  mode: 'signin' | 'link',
): Promise<GooglePopupResult | null> {
  // Open a blank popup synchronously inside the click handler so browsers never block it.
  const width = 520;
  const height = 640;
  const left = Math.max(0, window.screenX + (window.outerWidth - width) / 2);
  const top = Math.max(0, window.screenY + (window.outerHeight - height) / 2);
  const popup = window.open(
    'about:blank',
    'meridian_google_oauth',
    `popup=yes,width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`,
  );

  if (!popup) {
    throw new Error('Pop-ups were blocked by your browser. Please allow pop-ups and try again.');
  }

  let authUrl: string;
  try {
    const res =
      mode === 'link'
        ? await api.post('/auth/google/link-url', {}, { withCredentials: true })
        : await api.get('/auth/google/url', { withCredentials: true });
    authUrl = res.data?.url;
    if (!authUrl || !authUrl.startsWith('https://accounts.google.com/')) {
      throw new Error('Invalid Google authorization URL returned by the server.');
    }
  } catch (err) {
    try {
      popup.close();
    } catch {
      // ignore close error
    }
    throw new Error(extractApiError(err));
  }

  // Navigate the popup directly to Google's authorization page (never a container route).
  popup.location.replace(authUrl);

  return await new Promise<GooglePopupResult | null>((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      window.removeEventListener('message', handleMessage);
      window.clearInterval(pollTimer);
      window.clearTimeout(timeoutTimer);
    };

    const handleMessage = async (event: MessageEvent) => {
      // Strict exact same-origin and exact popup window verification
      if (event.origin !== window.location.origin) return;
      if (event.source !== popup) return;

      const data = event.data as
        | { type?: string; handoffCode?: string; error?: string }
        | undefined;
      if (!data?.type) return;

      if (data.type === 'OAUTH_AUTH_ERROR') {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(data.error || 'Google sign-in failed.'));
        return;
      }

      if (data.type === 'OAUTH_AUTH_SUCCESS') {
        if (settled) return;
        settled = true;
        cleanup();
        if (!data.handoffCode) {
          reject(new Error('Missing verification code from Google sign-in callback.'));
          return;
        }
        try {
          const exchanged = await api.post('/auth/google/exchange', {
            handoffCode: data.handoffCode,
          });
          resolve({
            mode: exchanged.data.mode,
            token: exchanged.data.token,
            user: exchanged.data.user as AuthUser,
          });
        } catch (err) {
          reject(new Error(extractApiError(err)));
        }
      }
    };

    const pollTimer = window.setInterval(() => {
      if (popup.closed && !settled) {
        settled = true;
        cleanup();
        resolve(null); // User closed popup manually
      }
    }, 400);

    const timeoutTimer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        try {
          popup.close();
        } catch {
          // ignore
        }
        reject(new Error('Google sign-in timed out. Please try again.'));
      }
    }, 5 * 60 * 1000);

    window.addEventListener('message', handleMessage);
  });
}
