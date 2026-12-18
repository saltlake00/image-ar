// 요청 진입점. /api/*, /auth/*, /private/* 만 여기로 온다(wrangler.jsonc의 run_worker_first).
// 그 밖의 주소는 맞는 정적 파일이 있으면 이 코드를 거치지 않고, 없을 때만 여기로 와서 404가 된다.
import { json, text } from './http.js';
import { startLogin, finishLogin, logout, currentUser } from './auth.js';
import { listCards, putCard, deleteCard } from './cards.js';

async function route(request, env) {
  const { pathname } = new URL(request.url);
  const m = request.method;

  if (pathname === '/auth/google' && m === 'GET') return startLogin(request, env);
  if (pathname === '/auth/google/callback' && m === 'GET') return finishLogin(request, env);
  if (pathname === '/auth/logout' && m === 'POST') return logout(request, env);

  if (pathname.startsWith('/api/')) {
    const user = await currentUser(request, env);
    // 로그인 여부를 묻는 주소는 비로그인도 200이다 (401이면 브라우저 콘솔에 매번 오류가 찍힌다)
    if (pathname === '/api/me' && m === 'GET') return json({ user });
    if (!user) return json({ error: 'login' }, 401);
    if (pathname === '/api/cards' && m === 'GET') return listCards(env, user);
    const card = pathname.match(/^\/api\/cards\/([^/]+)$/);
    if (card && m === 'PUT') return putCard(request, env, user, card[1]);
    if (card && m === 'DELETE') return deleteCard(request, env, user, card[1]);
    return json({ error: 'not-found' }, 404);
  }
  // 계정 전용 카드 파일. 로그인했고 users.pack = 1 인 계정에만 내준다.
  // 이 경로가 run_worker_first에서 빠지면 누구나 받을 수 있게 되므로 test/run.mjs가 401·403을 확인한다.
  if (pathname.startsWith('/private/') && (m === 'GET' || m === 'HEAD')) {
    const user = await currentUser(request, env);
    if (!user) return text('login', 401);
    if (!user.pack) return text('forbidden', 403);
    const res = await env.ASSETS.fetch(request);
    const headers = new Headers(res.headers);
    // no-cache: 브라우저가 저장은 하되 쓸 때마다 서버에 확인받는다. max-age를 주면 로그아웃한 뒤에도 그 기기의 캐시에서 파일이 나온다.
    headers.set('Cache-Control', 'private, no-cache');
    return new Response(res.body, { status: res.status, headers });
  }
  return text('not found', 404);
}

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (err) {
      console.error(err);
      return json({ error: 'server' }, 500);
    }
  },
};
