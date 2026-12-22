import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  consumeGoogleOAuthState,
  consumeOAuthHandoff,
  createGoogleAuthorizationFlow,
  createOAuthHandoff,
  getGoogleRedirectUri,
  setGoogleIdTokenVerifier,
  verifyGoogleIdToken,
} from '../server/googleOAuth.ts';

const TEST_DB_REL = `data/test_google_oauth_${process.pid}.sqlite`;
const TEST_DB_ABS = path.resolve(process.cwd(), TEST_DB_REL);
process.env.DATABASE_PATH = TEST_DB_REL;
process.env.APP_URL = 'https://meridian-test.example.run.app';
process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret-value';

function cleanupFiles() {
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      const f = `${TEST_DB_ABS}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch {
      // ignore
    }
  }
}

async function runUnitAndDbChecks() {
  cleanupFiles();

  // Dynamic imports AFTER setting DATABASE_PATH
  const { db, initSchema } = await import('../server/db.ts');
  const { hashPassword, verifyPassword } = await import('../server/security.ts');
  initSchema();

  try {
    // 1. Redirect URI strictly derived from APP_URL
    assert.equal(
      getGoogleRedirectUri(),
      'https://meridian-test.example.run.app/auth/callback',
      'Redirect URI must come strictly from APP_URL',
    );
    console.log('✓ Redirect URI derived strictly from APP_URL');

    // 2. PKCE + CSRF state + browser-bound nonce cookie (single-use)
    const flow = createGoogleAuthorizationFlow('signin', null);
    assert.ok(flow.url.startsWith('https://accounts.google.com/o/oauth2/v2/auth?'));
    const parsedUrl = new URL(flow.url);
    assert.equal(parsedUrl.searchParams.get('client_id'), process.env.GOOGLE_CLIENT_ID);
    assert.equal(parsedUrl.searchParams.get('redirect_uri'), getGoogleRedirectUri());
    assert.equal(parsedUrl.searchParams.get('code_challenge_method'), 'S256');
    assert.ok(parsedUrl.searchParams.get('nonce'));
    const state = parsedUrl.searchParams.get('state')!;

    // Wrong cookie nonce MUST fail and consume single-use state
    const badAttempt = consumeGoogleOAuthState(state, 'wrong-nonce');
    assert.equal(badAttempt, null, 'Mismatched cookie nonce must be rejected');
    const replayAttempt = consumeGoogleOAuthState(state, flow.stateNonceCookie);
    assert.equal(replayAttempt, null, 'State must be single-use even after failure');

    // Valid flow consumes once and rejects replay
    const flow2 = createGoogleAuthorizationFlow('link', 42);
    const state2 = new URL(flow2.url).searchParams.get('state')!;
    const okState = consumeGoogleOAuthState(state2, flow2.stateNonceCookie);
    assert.ok(okState);
    assert.equal(okState.mode, 'link');
    assert.equal(okState.linkUserId, 42);
    assert.equal(consumeGoogleOAuthState(state2, flow2.stateNonceCookie), null);
    console.log('✓ PKCE S256, OIDC nonce, and single-use CSRF state verified');

    // 3. Single-use handoff exchange prevents replay
    const handoff = createOAuthHandoff({
      mode: 'signin',
      token: 'jwt-placeholder',
      exp: 9999999999,
      user: { id: 1 },
    });
    assert.ok(consumeOAuthHandoff(handoff));
    assert.equal(consumeOAuthHandoff(handoff), null, 'Handoff code must be single-use');
    console.log('✓ Single-use handoff code prevents replay');

    // 4. Reject malformed Google ID tokens
    await assert.rejects(() => verifyGoogleIdToken('not-a-jwt'), /Invalid Google ID token format/);

    // 5. Reject unverified Google emails & nonce mismatches via verifier hook
    setGoogleIdTokenVerifier(async () => ({
      sub: 'g-unverified',
      email: 'unverified@example.com',
      emailVerified: false,
      name: 'Unverified User',
      picture: null,
      nonce: 'abc',
    }));
    await assert.rejects(() => verifyGoogleIdToken('a.b.c', 'abc'), /verified/);

    setGoogleIdTokenVerifier(async () => ({
      sub: 'g-nonce',
      email: 'nonce@example.com',
      emailVerified: true,
      name: 'Nonce User',
      picture: null,
      nonce: 'wrong',
    }));
    await assert.rejects(() => verifyGoogleIdToken('a.b.c', 'expected'), /nonce/i);
    console.log('✓ Invalid format, unverified email, and OIDC nonce mismatch rejected');

    // 6. Database unique constraint on google_sub prevents duplicate links
    const pwHash = hashPassword('StrongPassword@123');
    db.prepare(
      `INSERT INTO users (email, password_hash, full_name, role, google_sub, auth_provider, has_password, email_verified)
       VALUES (?, ?, ?, 'candidate', ?, 'google', 0, 1)`,
    ).run('alice@example.com', pwHash, 'Alice', 'google-sub-123');

    assert.throws(() => {
      db.prepare(
        `INSERT INTO users (email, password_hash, full_name, role, google_sub, auth_provider, has_password, email_verified)
         VALUES (?, ?, ?, 'candidate', ?, 'google', 0, 1)`,
      ).run('bob@example.com', pwHash, 'Bob', 'google-sub-123');
    }, 'Duplicate google_sub must fail unique index');

    // Verify password hashing + login_history auth_method column
    assert.equal(verifyPassword('StrongPassword@123', pwHash), true);
    db.prepare(
      "INSERT INTO login_history (user_id, email, success, user_agent, ip_address, auth_method) VALUES (1, 'alice@example.com', 1, 'Test', '127.0.0.1', 'google')",
    ).run();
    const lh = db.prepare('SELECT auth_method FROM login_history WHERE email = ?').get('alice@example.com') as {
      auth_method: string;
    };
    assert.equal(lh.auth_method, 'google');
    console.log('✓ SQLite google_sub unique constraint and login_history auth_method verified');

    // 7. Missing credentials cleanly disable OAuth URL creation
    delete process.env.GOOGLE_CLIENT_ID;
    assert.throws(() => createGoogleAuthorizationFlow('signin', null), /not configured/);
    console.log('✓ Missing Google credentials fail safely without faking sign-in');

    console.log('\nALL GOOGLE OAUTH UNIT & DB SECURITY CHECKS PASSED');
  } finally {
    setGoogleIdTokenVerifier(null);
    db.close();
    cleanupFiles();
  }
}

runUnitAndDbChecks().catch((err) => {
  console.error('GOOGLE OAUTH TEST FAILED:', err);
  process.exit(1);
});
