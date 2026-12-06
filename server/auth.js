// 구글 로그인(OAuth 인가 코드 흐름 + PKCE)과 세션
import {
  json, text, redirect, readCookie, setCookie, clearCookie,
  b64url, b64urlDecode, randomToken, sha256, sha256Hex, sameOrigin,
} from './http.js';

const SESSION_COOKIE = '__Host-session';
const OAUTH_COOKIE = '__Host-oauth';
const SESSION_SECONDS = 30 * 24 * 60 * 60;
const OAUTH_SECONDS = 300;
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

// 구글 주소는 고정이다. TEST_GOOGLE_BASE는 로컬 시험(.dev.vars)에서만 준다.
function google(env) {
  if (env.TEST_GOOGLE_BASE) {
    return { auth: `${env.TEST_GOOGLE_BASE}/auth`, token: `${env.TEST_GOOGLE_BASE}/token` };
  }
  return {
    auth: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
  };
}

const configured = (env) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
const callbackUrl = (request) => `${new URL(request.url).origin}/auth/google/callback`;

export async function startLogin(request, env) {
  if (!configured(env)) return text('로그인이 아직 설정되지 않았습니다.', 503);

  const state = randomToken(16);
  const verifier = randomToken(32);
  const nonce = randomToken(16);
  const challenge = b64url(await sha256(verifier));

  const url = new URL(google(env).auth);
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: callbackUrl(request),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();

  const tx = b64url(new TextEncoder().encode(JSON.stringify({ state, verifier, nonce })));
  return redirect(url.toString(), [setCookie(OAUTH_COOKIE, tx, OAUTH_SECONDS)]);
}

export async function finishLogin(request, env) {
  // 성공하든 실패하든 로그인 거래 쿠키는 지운다 (한 번만 쓴다)
  const drop = clearCookie(OAUTH_COOKIE);
  const fail = (why) => text(`로그인하지 못했습니다. (${why})`, 400, { 'Set-Cookie': drop });

  if (!configured(env)) return text('로그인이 아직 설정되지 않았습니다.', 503);

  const params = new URL(request.url).searchParams;
  const raw = readCookie(request, OAUTH_COOKIE);
  if (!raw) return fail('로그인 시작 기록이 없음');

  let tx;
  try {
    tx = JSON.parse(new TextDecoder().decode(b64urlDecode(raw)));
  } catch {
    return fail('로그인 시작 기록이 깨짐');
  }
  const state = params.get('state');
  if (!state || !tx.state || state !== tx.state) return fail('state 불일치');
  const code = params.get('code');
  if (!code) return fail('코드 없음');

  let res;
  try {
    res = await fetch(google(env).token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: callbackUrl(request),
        code_verifier: tx.verifier,
      }),
    });
  } catch {
    return fail('구글에 연결하지 못함');
  }
  if (!res.ok) return fail('코드 교환 거절');

  // 서명 검증 생략: 클라이언트 비밀값으로 구글 토큰 엔드포인트에서 직접 받은 응답에 한한다.
  // 이 토큰을 다른 곳으로 넘기지 않는다.
  let claims;
  try {
    const { id_token: idToken } = await res.json();
    claims = JSON.parse(new TextDecoder().decode(b64urlDecode(idToken.split('.')[1])));
  } catch {
    return fail('ID 토큰을 읽지 못함');
  }
  const now = Date.now();
  if (!ISSUERS.includes(claims.iss)) return fail('iss 불일치');
  if (claims.aud !== env.GOOGLE_CLIENT_ID) return fail('aud 불일치');
  if (typeof claims.exp !== 'number' || claims.exp * 1000 <= now) return fail('토큰 만료');
  if (!claims.nonce || claims.nonce !== tx.nonce) return fail('nonce 불일치');
  if (typeof claims.sub !== 'string' || !claims.sub) return fail('sub 없음');

  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : null);
  await env.DB.prepare(
    `INSERT INTO users (id, google_sub, email, name, picture, created_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(google_sub) DO UPDATE SET email = excluded.email, name = excluded.name, picture = excluded.picture`,
  ).bind(crypto.randomUUID(), claims.sub, str(claims.email, 320), str(claims.name, 200), str(claims.picture, 1000), now).run();
  const user = await env.DB.prepare('SELECT id FROM users WHERE google_sub = ?').bind(claims.sub).first();

  const token = randomToken(32);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?').bind(user.id, now),
    env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
      .bind(await sha256Hex(token), user.id, now + SESSION_SECONDS * 1000),
  ]);

  // 돌아갈 주소는 항상 / 다. 인자로 받지 않는다.
  return redirect('/', [drop, setCookie(SESSION_COOKIE, token, SESSION_SECONDS)]);
}

export async function logout(request, env) {
  if (!sameOrigin(request)) return json({ error: 'origin' }, 403);
  const token = readCookie(request, SESSION_COOKIE);
  if (token) {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
  }
  return json({ ok: true }, 200, { 'Set-Cookie': clearCookie(SESSION_COOKIE) });
}

// 세션 쿠키로 사용자를 찾는다. 없거나 만료됐으면 null.
export async function currentUser(request, env) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  return env.DB.prepare(
    `SELECT u.id, u.name, u.email, u.picture, u.pack FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`,
  ).bind(await sha256Hex(token), Date.now()).first();
}
