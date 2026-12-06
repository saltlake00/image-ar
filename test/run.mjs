// 서버 시험: 가짜 구글 + wrangler dev(로컬 D1)를 띄우고 HTTP로 확인한다.
// 실행: npm test   (약 1분)
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startFakeGoogle } from './fake-google.mjs';

const PORT = 8788;
const BASE = `http://127.0.0.1:${PORT}`;
// 시험 DB는 저장소 밖에 둔다. 안에 두면 DB를 건드릴 때마다 wrangler dev가 파일 변경으로 보고 다시 시작한다.
const STATE = fs.mkdtempSync(path.join(os.tmpdir(), 'image-ar-test-')).split(path.sep).join('/');
const VARS = ['GOOGLE_CLIENT_ID:test-client', 'GOOGLE_CLIENT_SECRET:test-secret', 'TEST_GOOGLE_BASE:http://127.0.0.1:8799'];

let pass = 0;
const fails = [];
function check(name, cond, detail = '') {
  if (cond) { pass += 1; console.log(`  ok   ${name}`); }
  else { fails.push(name); console.log(`  FAIL ${name} ${detail}`); }
}
const sh = (cmd) => execSync(cmd, { stdio: ['ignore', 'pipe', 'pipe'] }).toString();
const sql = (q) => sh(`npx wrangler d1 execute image-ar --local --persist-to "${STATE}" --json --command "${q}"`);
const count = (table) => JSON.parse(sql(`SELECT COUNT(*) AS n FROM ${table}`))[0].results[0].n;

// sql()이 execSync로 이 프로세스를 몇 초 멈추는 동안 열어 둔 연결이 만료된다.
// 그 뒤 첫 요청은 끊긴 연결을 다시 써서 ECONNRESET이 나므로(서버는 요청을 받지 못했다) 한 번 다시 보낸다.
async function fetch2(url, init) {
  try { return await fetch(url, init); } catch (e) {
    if (e?.cause?.code !== 'ECONNRESET') throw e;
    return fetch(url, init);
  }
}

// 쿠키를 직접 들고 다니는 작은 브라우저
class Browser {
  jar = {};
  // 로그인한 사용자. 없으면 null
  async me() { return (await (await this.go('/api/me')).json()).user; }
  header() { return Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; '); }
  async go(path, { method = 'GET', body, origin, headers = {} } = {}) {
    const h = { ...headers };
    if (this.header()) h.Cookie = this.header();
    if (origin !== null && method !== 'GET') h.Origin = origin ?? BASE;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    const url = path.startsWith('http') ? path : BASE + path;
    const res = await fetch2(url, { method, headers: h, redirect: 'manual', body: typeof body === 'string' ? body : body === undefined ? undefined : JSON.stringify(body) });
    if (url.startsWith(BASE)) {
      for (const c of res.headers.getSetCookie()) {
        const [pair, ...attrs] = c.split(';');
        const i = pair.indexOf('=');
        const name = pair.slice(0, i); const value = pair.slice(i + 1);
        if (!value || attrs.some((a) => a.trim() === 'Max-Age=0')) delete this.jar[name];
        else this.jar[name] = value;
      }
    }
    return res;
  }
  // 로그인 흐름을 리다이렉트 따라 끝까지
  async login({ mangle } = {}) {
    let res = await this.go('/auth/google');
    let loc = res.headers.get('Location');
    res = await fetch2(loc, { redirect: 'manual' });           // 가짜 구글
    loc = res.headers.get('Location');
    if (mangle) loc = mangle(loc, this);
    return this.go(loc);
  }
}
const card = (over = {}) => ({ baseRevision: 0, name: '카드', createdAt: 1700000000000, meta: { type: 'model', fileName: 'a.glb', size: 1, autoRotate: true, sound: false, lift: 0, features: 120 }, ...over });

async function main() {

  sh(`npx wrangler d1 migrations apply image-ar --local --persist-to "${STATE}"`);
  // .dev.vars* 가 가려지는지 보려는 파일. 서버가 뜬 뒤에 만들면 wrangler가 다시 시작해 연결이 끊긴다.
  fs.writeFileSync('.dev.vars.probe', 'x');
  fs.mkdirSync('.wrangler', { recursive: true });
  fs.writeFileSync('.wrangler/probe.txt', 'x');
  const google = await startFakeGoogle(8799);
  const dev = spawn(`npx wrangler dev --port ${PORT} --persist-to "${STATE}" ${VARS.map((v) => `--var ${v}`).join(' ')}`, { shell: true, stdio: 'ignore' });
  try {
    for (let i = 0; ; i += 1) {
      try { await fetch(BASE + '/'); break; } catch { if (i > 60) throw new Error('wrangler dev가 뜨지 않음'); await new Promise((r) => setTimeout(r, 500)); }
    }

    console.log('정적 파일과 가린 파일');
    check('/ 200', (await fetch2(BASE + '/')).status === 200);
    check('/js/store.js 200', (await fetch2(BASE + '/js/store.js')).status === 200);
    for (const p of ['/server/worker.js', '/server/migrations/0001_init.sql', '/wrangler.jsonc', '/package.json', '/package-lock.json', '/.dev.vars.example', '/.dev.vars.probe', '/test/run.mjs', '/.gitignore', '/.assetsignore', '/node_modules/wrangler/package.json', '/.wrangler/probe.txt']) {
      check(`${p} 404`, (await fetch2(BASE + p)).status === 404);
    }

    console.log('로그인·세션');
    const a = new Browser();
    check('로그인 전 /api/me 200, 사용자 없음', (await a.go('/api/me')).status === 200 && (await a.me()) === null);
    let res = await a.login();
    check('로그인 콜백 302 → /', res.status === 302 && res.headers.get('Location') === '/', `${res.status}`);
    check('세션 쿠키가 생기고 거래 쿠키는 지워짐', Boolean(a.jar['__Host-session']) && !a.jar['__Host-oauth']);
    res = await a.go('/api/me');
    const me = (await res.json()).user;
    check('로그인 뒤 /api/me 200', res.status === 200 && me.email === 'a@example.test');
    check('/api 응답 no-store', res.headers.get('Cache-Control') === 'no-store');
    check('아무 값 쿠키는 사용자 없음', (await (await fetch2(BASE + '/api/me', { headers: { Cookie: '__Host-session=abcdef' } })).json()).user === null);
    check('아무 값 쿠키로 카드 목록 401', (await fetch2(BASE + '/api/cards', { headers: { Cookie: '__Host-session=abcdef' } })).status === 401);

    const old = new Browser(); old.jar = { ...a.jar };
    check('Origin 없는 로그아웃 403', (await a.go('/auth/logout', { method: 'POST', origin: null })).status === 403);
    check('다른 Origin 로그아웃 403', (await a.go('/auth/logout', { method: 'POST', origin: 'https://evil.example' })).status === 403);
    check('거절된 로그아웃 뒤에도 로그인 상태', (await a.me())?.email === 'a@example.test');
    check('로그아웃 200', (await a.go('/auth/logout', { method: 'POST' })).status === 200);
    check('로그아웃 뒤 사용자 없음', (await a.me()) === null);
    check('로그아웃 전에 복사한 쿠키도 사용자 없음, 카드 목록 401', (await old.me()) === null && (await old.go('/api/cards')).status === 401);

    await a.login();
    check('다시 로그인', (await a.me())?.email === 'a@example.test');
    sql('UPDATE sessions SET expires_at = 1');
    check('만료된 세션은 사용자 없음, 카드 목록 401', (await a.me()) === null && (await a.go('/api/cards')).status === 401);
    await a.login();
    check('만료 세션은 다음 로그인 때 지워짐', count('sessions') === 1, `sessions=${count('sessions')}`);

    console.log('로그인 거절');
    const before = { users: count('users'), sessions: count('sessions') };
    const bad = async (name, fn) => {
      const b = new Browser();
      const r = await fn(b);
      check(`${name} → 400, 세션 없음`, r.status === 400 && !b.jar['__Host-session'], `${r.status}`);
    };
    await bad('state가 다른 콜백', (b) => b.login({ mangle: (loc) => loc.replace(/state=[^&]+/, 'state=zzz') }));
    await bad('state가 없는 콜백', (b) => b.login({ mangle: (loc) => loc.replace(/&state=[^&]+/, '') }));
    await bad('거래 쿠키가 없는 콜백', (b) => b.login({ mangle: (loc, br) => { delete br.jar['__Host-oauth']; return loc; } }));
    await bad('다른 브라우저의 거래 쿠키(PKCE·state 불일치)', async (b) => {
      const other = new Browser(); await other.go('/auth/google');
      return b.login({ mangle: (loc, br) => { br.jar['__Host-oauth'] = other.jar['__Host-oauth']; return loc; } });
    });
    for (const [name, t] of [['aud가 다른 토큰', { aud: 'someone-else' }], ['iss가 다른 토큰', { iss: 'https://evil.example' }], ['nonce가 다른 토큰', { nonce: 'nope' }], ['만료된 토큰', { exp: 1 }], ['sub가 없는 토큰', { sub: null }]]) {
      google.setTamper(t);
      await bad(name, (b) => b.login());
    }
    google.setTamper({});
    {
      // 콜백 주소 재사용: 거래 쿠키가 지워졌으므로 거절
      const b = new Browser(); let loc;
      await b.login({ mangle: (l) => { loc = l; return l; } });
      const c = new Browser();
      check('쓴 콜백 주소를 쿠키 없이 다시 열면 400', (await c.go(loc)).status === 400);
    }
    check('거절된 로그인으로 사용자가 늘지 않음', count('users') === before.users, `${count('users')}`);

    console.log('카드와 사용자 격리');
    google.setUser({ sub: 'sub-b', email: 'b@example.test', name: 'B' });
    const b = new Browser(); await b.login();
    check('B 로그인', (await b.me())?.email === 'b@example.test');
    check('로그인 없이 카드 목록 401', (await fetch2(BASE + '/api/cards')).status === 401);

    res = await a.go('/api/cards/c1', { method: 'PUT', body: card({ name: 'A의 카드' }) });
    const a1 = (await res.json()).card;
    check('A 새 카드 201, revision 1', res.status === 201 && a1.revision === 1);
    check('표에 없는 필드는 버림', (await (await a.go('/api/cards/c2', { method: 'PUT', body: card({ meta: { type: 'image', userId: 'x', blob: 'zz' } }) })).json()).card.meta.userId === undefined);
    res = await b.go('/api/cards/c1', { method: 'PUT', body: card({ name: 'B의 카드' }) });
    check('B가 같은 id로 새 카드 201', res.status === 201);
    let listA = (await (await a.go('/api/cards')).json()).cards;
    let listB = (await (await b.go('/api/cards')).json()).cards;
    check('A 목록에 A 카드만', listA.length === 2 && listA.every((c) => c.name !== 'B의 카드'));
    check('B 목록에 B 카드만', listB.length === 1 && listB[0].name === 'B의 카드');

    res = await a.go('/api/cards/c1', { method: 'PUT', body: card({ name: 'A 고침', baseRevision: 1 }) });
    check('A 고치기 200, revision 2', res.status === 200 && (await res.json()).card.revision === 2);
    res = await b.go('/api/cards/c1', { method: 'PUT', body: card({ name: 'B가 A를 노림', baseRevision: 2 }) });
    check('B가 A의 revision으로 고치면 409 (자기 카드는 1)', res.status === 409);
    check('B가 c2(A만 가진 카드)를 지우려 하면 404', (await b.go('/api/cards/c2?baseRevision=1', { method: 'DELETE' })).status === 404);
    listA = (await (await a.go('/api/cards')).json()).cards;
    check('A의 카드는 그대로', listA.find((c) => c.id === 'c1').name === 'A 고침' && !listA.find((c) => c.id === 'c2').deletedAt);

    console.log('충돌·삭제·검증');
    check('옛 revision으로 고치면 409 + 현재 행', await (async () => { const r = await a.go('/api/cards/c1', { method: 'PUT', body: card({ baseRevision: 1 }) }); return r.status === 409 && (await r.json()).current.revision === 2; })());
    check('이미 있는 id에 새 카드(0)면 409', (await a.go('/api/cards/c1', { method: 'PUT', body: card() })).status === 409);
    check('옛 revision으로 지우면 409', (await a.go('/api/cards/c1?baseRevision=1', { method: 'DELETE' })).status === 409);
    check('Origin 없는 PUT 403', (await a.go('/api/cards/c1', { method: 'PUT', origin: null, body: card({ name: 'x', baseRevision: 2 }) })).status === 403);
    check('다른 Origin PUT 403', (await a.go('/api/cards/c1', { method: 'PUT', origin: 'https://evil.example', body: card({ name: 'x', baseRevision: 2 }) })).status === 403);
    check('다른 Origin DELETE 403', (await a.go('/api/cards/c1?baseRevision=2', { method: 'DELETE', origin: 'https://evil.example' })).status === 403);
    check('거절 뒤에도 c1은 revision 2', (await (await a.go('/api/cards')).json()).cards.find((c) => c.id === 'c1').revision === 2);
    res = await a.go('/api/cards/c1?baseRevision=2', { method: 'DELETE' });
    check('지우기 200, 삭제 표시', res.status === 200 && Boolean((await res.json()).card.deletedAt));
    check('다시 지워도 200', (await a.go('/api/cards/c1?baseRevision=2', { method: 'DELETE' })).status === 200);
    check('지운 카드에 온 PUT 409', (await a.go('/api/cards/c1', { method: 'PUT', body: card({ baseRevision: 3 }) })).status === 409);
    check('지운 카드가 목록에 삭제 표시로 남음', Boolean((await (await a.go('/api/cards')).json()).cards.find((c) => c.id === 'c1').deletedAt));
    check('16KB 넘는 본문 413', (await a.go('/api/cards/big', { method: 'PUT', body: card({ pad: 'x'.repeat(17000) }) })).status === 413);
    check('깨진 JSON 400', (await a.go('/api/cards/c9', { method: 'PUT', body: '{nope' })).status === 400);
    for (const [name, over] of [['이름 없음', { name: '' }], ['이름 61자', { name: 'x'.repeat(61) }], ['모르는 종류', { meta: { type: 'exe' } }], ['배율 0', { meta: { type: 'model', size: 0 } }], ['배율 21', { meta: { type: 'model', size: 21 } }], ['sound가 글자', { meta: { type: 'video', sound: 'yes' } }], ['baseRevision 없음', { baseRevision: undefined }]]) {
      check(`${name} 422`, (await a.go('/api/cards/c9', { method: 'PUT', body: card(over) })).status === 422);
    }
    check('이상한 id 400', (await a.go('/api/cards/a%20b', { method: 'PUT', body: card() })).status === 400);
    check('검증에 걸린 카드는 저장되지 않음', !(await (await a.go('/api/cards')).json()).cards.some((c) => c.id === 'c9' || c.id === 'big'));

    console.log('개수 한도');
    sql("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 499) INSERT INTO cards (id,user_id,name,meta,created_at,updated_at) SELECT 'fill'||i, (SELECT id FROM users WHERE google_sub='sub-b'), 'f', '{}', 1, 1 FROM n");
    check('B는 500행이라 새 카드 422', (await b.go('/api/cards/over', { method: 'PUT', body: card() })).status === 422);
    check('A는 영향 없음 201', (await a.go('/api/cards/c3', { method: 'PUT', body: card() })).status === 201);
  } finally {
    google.close();
    fs.rmSync('.dev.vars.probe', { force: true });
    fs.rmSync('.wrangler/probe.txt', { force: true });
    try { execSync(`taskkill /pid ${dev.pid} /T /F`, { stdio: 'ignore' }); } catch { dev.kill(); }
  }
  console.log(`\n통과 ${pass}, 실패 ${fails.length}`);
  if (fails.length) { console.log(fails.map((f) => ` - ${f}`).join('\n')); process.exit(1); }
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(2); });
