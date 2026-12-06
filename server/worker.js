// 요청 진입점. /api/* 와 /auth/* 만 여기로 온다(wrangler.jsonc의 run_worker_first).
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
