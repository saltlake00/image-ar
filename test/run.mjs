// 서버 시험: 가짜 구글 + wrangler dev(로컬 D1)를 띄우고 HTTP로 확인한다.
// 앱의 카드 맞추기(js/sync.js)도 메모리 저장소를 끼워 같은 서버를 상대로 돌린다.
// 실행: npm test   (약 1분)
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startFakeGoogle } from './fake-google.mjs';
import { syncCards, adoptCards } from '../js/sync.js';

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

// ── 카드 맞추기 시험 도구: 기기 한 대 = 메모리 저장소 하나 (js/store.js와 같은 모양) ──
function device(tag) {
  const cards = new Map(); let deletes = []; let n = 0;
  const copy = (x) => (x === undefined ? undefined : structuredClone(x));
  const store = {
    listCards: async () => [...cards.values()].map(copy),
    getCard: async (id) => copy(cards.get(id)),
    putCard: async (c) => { cards.set(c.id, copy(c)); },
    deleteCard: async (id) => { cards.delete(id); },
    updateCard: async (id, fn) => { const out = fn(copy(cards.get(id))); if (out) cards.set(out.id, copy(out)); return out; },
    loadDeletes: () => copy(deletes),
    saveDeletes: (list) => { deletes = copy(list); },
    newId: () => `${tag}-new${n += 1}`,
  };
  return {
    store, cards,
    get deletes() { return deletes; },
    get: (id) => cards.get(id),
    add: (id, name, over = {}) => cards.set(id, { id, name, created: 1700000000000, features: 100, content: { type: 'image', fileName: 'a.png', size: 1, autoRotate: false, sound: false, lift: true }, ...over }),
    // 앱에서 이름을 고치고 지울 때 main.js가 하는 일
    rename: (id, name) => { const c = cards.get(id); c.name = name; if (c.owner) c.dirty = true; },
    remove: (id) => { const c = cards.get(id); if (c.owner) deletes.push({ id, owner: c.owner, rev: c.rev ?? 0 }); cards.delete(id); },
  };
}
// 로그인한 브라우저로 요청하는 함수. down이 참이면 서버에 닿지 못한 것처럼 던진다.
function apiOf(browser, net = { down: false }) {
  return async (method, p, body) => {
    if (net.down) throw new TypeError('Failed to fetch');
    const res = await browser.go(`/${p}`, { method, body });
    let data = null;
    try { data = await res.json(); } catch { /* 본문 없음 */ }
    return { status: res.status, body: data };
  };
}
const serverCards = async (browser) => (await (await browser.go('/api/cards')).json()).cards;

async function syncTests(google) {
  google.setUser({ sub: 'sub-s', email: 's@example.test', name: 'S' });
  const s = new Browser(); await s.login();
  const S = await s.me();
  google.setUser({ sub: 'sub-t', email: 't@example.test', name: 'T' });
  const t = new Browser(); await t.login();
  const T = await t.me();
  const net = { down: false };
  const asS = (d) => syncCards({ user: S, store: d.store, api: apiOf(s, net) });
  const asT = (d) => syncCards({ user: T, store: d.store, api: apiOf(t, net) });

  console.log('카드 맞추기: 묻지 않고 올리지 않음');
  const d1 = device('d1');
  d1.add('k1', '첫 카드');
  let r = await asS(d1);
  check('맞추기만 하면 서버 카드 0장', (await serverCards(s)).length === 0 && r.ok);
  check('주인 없는 카드는 그대로 주인 없음', d1.get('k1').owner === undefined && d1.get('k1').dirty === undefined);

  console.log('카드 맞추기: 계정에 넣기');
  await adoptCards({ user: S, store: d1.store });
  check('넣기만 하고 맞추기 전에는 서버 0장, dirty', (await serverCards(s)).length === 0 && d1.get('k1').dirty === true && d1.get('k1').owner === S.id);
  r = await asS(d1);
  let rows = await serverCards(s);
  check('맞춘 뒤 서버에 1장, 이름 같음', rows.length === 1 && rows[0].id === 'k1' && rows[0].name === '첫 카드' && rows[0].meta.lift === 1, JSON.stringify(rows));
  check('기기 카드 owner=S, rev 1, dirty 거짓', d1.get('k1').owner === S.id && d1.get('k1').rev === 1 && d1.get('k1').dirty === false && r.ok);
  r = await asS(d1);
  check('다시 맞춰도 revision 1 그대로', (await serverCards(s))[0].revision === 1 && r.changed === false);

  console.log('카드 맞추기: 계정 전환');
  const snap = JSON.stringify(d1.get('k1'));
  r = await asT(d1);
  check('T로 맞추면 T 서버 0장', (await serverCards(t)).length === 0);
  check('S의 카드는 기기에서 그대로', JSON.stringify(d1.get('k1')) === snap);
  check('T에게 「다른 기기에 있는 카드」로도 안 보임', r.remoteOnly.length === 0);
  d1.rename('k1', 'T일 때 고친 이름');
  d1.add('k2', '지울 카드', { owner: S.id, rev: 0, dirty: true });
  r = await asT(d1);
  check('T인 동안 S 카드의 변경은 안 나감', (await serverCards(t)).length === 0 && (await serverCards(s))[0].name === '첫 카드' && d1.get('k1').dirty === true);
  r = await asS(d1);
  rows = await serverCards(s);
  check('S로 돌아오면 올라감', rows.find((c) => c.id === 'k1').name === 'T일 때 고친 이름' && rows.find((c) => c.id === 'k1').revision === 2 && rows.some((c) => c.id === 'k2') && r.ok);

  console.log('카드 맞추기: 오프라인 뒤 재시도');
  d1.rename('k1', '오프라인에서 고침');
  d1.remove('k2');
  net.down = true;
  r = await asS(d1);
  check('닿지 못하면 ok 거짓, 보낼 것 2건', r.ok === false && r.waiting === 2 && r.remoteOnly === null, JSON.stringify(r));
  check('dirty와 보낼 삭제가 남음', d1.get('k1').dirty === true && d1.get('k1').rev === 2 && d1.deletes.length === 1);
  rows = await serverCards(s);
  check('서버는 그대로', rows.find((c) => c.id === 'k1').name === 'T일 때 고친 이름' && !rows.find((c) => c.id === 'k2').deletedAt);
  net.down = false;
  r = await asS(d1);
  rows = await serverCards(s);
  check('다시 맞추면 이름과 삭제 표시가 서버에', rows.find((c) => c.id === 'k1').name === '오프라인에서 고침' && Boolean(rows.find((c) => c.id === 'k2').deletedAt));
  check('dirty 거짓, 보낼 삭제 0건, ok', d1.get('k1').dirty === false && d1.get('k1').rev === 3 && d1.deletes.length === 0 && r.ok && r.waiting === 0);
  check('지운 카드는 「다른 기기에 있는 카드」에 없음', r.remoteOnly.length === 0);

  console.log('카드 맞추기: 두 기기 동시 수정');
  const d2 = device('d2');
  d2.cards.set('k1', structuredClone(d1.get('k1')));       // 같은 카드를 가진 둘째 기기
  d1.rename('k1', '기기1이 먼저');
  d2.rename('k1', '기기2가 늦게');
  await asS(d1);
  r = await asS(d2);
  rows = await serverCards(s);
  check('먼저 보낸 쪽이 서버에 남음', rows.find((c) => c.id === 'k1').name === '기기1이 먼저' && rows.find((c) => c.id === 'k1').revision === 4);
  check('늦은 쪽은 서버 이름으로 덮임, rev 같음, dirty 거짓', d2.get('k1').name === '기기1이 먼저' && d2.get('k1').rev === 4 && d2.get('k1').dirty === false && r.overwritten.length === 1, JSON.stringify(d2.get('k1')));
  d2.rename('k1', '기기2가 이번엔 먼저');
  await asS(d2);
  r = await asS(d1);
  check('고치지 않은 기기는 서버 것을 받음', d1.get('k1').name === '기기2가 이번엔 먼저' && d1.get('k1').rev === 5 && r.overwritten.length === 0);

  console.log('카드 맞추기: 옛 rev 삭제');
  d1.add('k3', '셋째', { owner: S.id, rev: 0, dirty: true });
  await asS(d1);
  d2.cards.set('k3', structuredClone(d1.get('k3')));
  d1.rename('k3', '셋째 고침');
  await asS(d1);
  d2.remove('k3');
  r = await asS(d2);
  rows = await serverCards(s);
  check('다른 기기가 고친 카드는 지워지지 않음', !rows.find((c) => c.id === 'k3').deletedAt && rows.find((c) => c.id === 'k3').name === '셋째 고침');
  check('보낼 삭제는 비고 「다른 기기에 있는 카드」로 나옴', d2.deletes.length === 0 && r.remoteOnly.some((c) => c.id === 'k3' && c.name === '셋째 고침') && !d2.get('k3'), JSON.stringify(r));

  console.log('카드 맞추기: 한쪽 삭제, 한쪽 수정');
  d1.remove('k1');
  await asS(d1);
  d2.rename('k1', '지워진 줄 모르고 고침');
  r = await asS(d2);
  rows = await serverCards(s);
  const kept = [...d2.cards.values()].find((c) => c.name === '지워진 줄 모르고 고침');
  check('서버의 삭제 표시는 그대로', Boolean(rows.find((c) => c.id === 'k1').deletedAt));
  check('기기 카드는 남고 주인이 빔', Boolean(kept) && kept.owner === undefined && kept.id !== 'k1' && !d2.get('k1') && r.orphaned.length === 1, JSON.stringify([...d2.cards.values()]));
  const before = rows.length;
  r = await asS(d2);
  check('주인 없는 카드는 다시 올라가지 않음', (await serverCards(s)).length === before);
  await adoptCards({ user: S, store: d2.store });
  r = await asS(d2);
  rows = await serverCards(s);
  check('다시 넣으면 새 id로 올라감', rows.some((c) => c.id === kept.id && !c.deletedAt && c.name === '지워진 줄 모르고 고침') && d2.get(kept.id).rev === 1 && r.ok, JSON.stringify(r));

  console.log('카드 맞추기: 다른 기기에 있는 카드');
  const d3 = device('d3');
  r = await asS(d3);
  const live = rows.filter((c) => !c.deletedAt).map((c) => c.name).sort();
  check('빈 기기는 서버의 살아 있는 카드 이름만 받음', JSON.stringify(r.remoteOnly.map((c) => c.name).sort()) === JSON.stringify(live) && live.length === 2, JSON.stringify(r.remoteOnly));
  check('기기 저장소에는 아무것도 안 들어감', d3.cards.size === 0 && r.ok);
  check('지운 카드는 목록에 없음', !r.remoteOnly.some((c) => c.id === 'k1' || c.id === 'k2'));

  console.log('카드 맞추기: 내 키보 카드의 능력치 줄');
  const KIBO = { name: '별빛 팬텀플라이', power: '13013', level: '70', tags: ['화력', '귀염둥이'],
    stats: [{ label: '체력', value: '10046', grade: 'D' }, { label: '공격', value: '886', grade: 'S' }],
    skill: '미혹의 바람', traits: ['거침없는 기세'], aspect: 1000 / 700 };
  const kd = device('kd');
  kd.add('kibo1', '별빛 팬텀플라이', { kibo: KIBO, owner: S.id, rev: 0, dirty: true, content: { type: 'model', fileName: '01_팬텀플라이_대기.glb', size: 1, autoRotate: true, sound: true, lift: false } });
  r = await asS(kd);
  rows = await serverCards(s);
  const up = rows.find((c) => c.id === 'kibo1');
  check('능력치 줄이 계정에 올라감', r.ok && JSON.stringify(up?.meta.kibo) === JSON.stringify(KIBO), JSON.stringify(up?.meta));
  const ke = device('ke');
  r = await asS(ke);
  const got = r.remoteOnly.find((c) => c.id === 'kibo1');
  check('다른 기기는 능력치 줄과 revision을 받음', got?.kibo?.name === KIBO.name && got.kibo.stats.length === 2 && got.revision === up.revision);
  check('키보가 아닌 카드는 kibo null', r.remoteOnly.filter((c) => c.id !== 'kibo1').every((c) => c.kibo === null));
  // 다시 만든 카드(같은 id, 서버 revision, dirty 거짓)는 다시 올라가지 않는다
  ke.add('kibo1', '별빛 팬텀플라이', { kibo: KIBO, owner: S.id, rev: got.revision, dirty: false, content: { type: 'model', fileName: '01_팬텀플라이_대기.glb', size: 1, autoRotate: true, sound: true, lift: false } });
  r = await asS(ke);
  check('다시 만든 카드는 다시 올리지 않음', r.ok && (await serverCards(s)).find((c) => c.id === 'kibo1').revision === up.revision && !r.remoteOnly.some((c) => c.id === 'kibo1'));
  // 줄을 싣기 전에 계정에 넣은 카드는 한 번 더 보내 줄을 싣는다
  const kf = device('kf');
  kf.add('kibo2', '옛 키보 카드', { owner: S.id, rev: 0, dirty: true });
  await asS(kf);
  kf.get('kibo2').kibo = { ...KIBO, name: '옛 키보 카드' };
  r = await asS(kf);
  check('줄 없이 올라간 카드에 줄을 채움', r.ok && (await serverCards(s)).find((c) => c.id === 'kibo2')?.meta.kibo?.name === '옛 키보 카드');
  const badKibo = (kibo) => s.go('/api/cards/kbad', { method: 'PUT', body: { name: 'x', createdAt: 1, baseRevision: 0, meta: { type: 'model', kibo } } });
  check('이름 없는 키보 줄은 422', (await badKibo({ power: '1' })).status === 422);
  check('능력치가 7칸이면 422', (await badKibo({ name: 'a', stats: Array(7).fill({ label: 'a', value: '1' }) })).status === 422);
  check('긴 글은 422', (await badKibo({ name: 'a', skill: 'x'.repeat(61) })).status === 422);

  console.log('카드 맞추기: 로그인이 풀림');
  await s.go('/auth/logout', { method: 'POST' });
  d1.rename('k3', '로그아웃 뒤 고침');
  r = await asS(d1);
  check('401이면 auth 거짓, 변경은 남음', r.auth === false && r.ok === false && d1.get('k3').dirty === true);
}

async function main() {

  sh(`npx wrangler d1 migrations apply image-ar --local --persist-to "${STATE}"`);
  // .dev.vars* 가 가려지는지 보려는 파일. 서버가 뜬 뒤에 만들면 wrangler가 다시 시작해 연결이 끊긴다.
  fs.writeFileSync('.dev.vars.probe', 'x');
  fs.mkdirSync('.wrangler', { recursive: true });
  fs.writeFileSync('.wrangler/probe.txt', 'x');
  // 계정 전용 파일 시험용. 진짜 묶음이 private/에 있어도 이 파일만 만들고 지운다.
  fs.mkdirSync('private', { recursive: true });
  fs.writeFileSync('private/__probe.txt', 'secret');
  const google = await startFakeGoogle(8799);
  const dev = spawn(`npx wrangler dev --port ${PORT} --persist-to "${STATE}" ${VARS.map((v) => `--var ${v}`).join(' ')}`, { shell: true, stdio: 'ignore' });
  try {
    for (let i = 0; ; i += 1) {
      try { await fetch(BASE + '/'); break; } catch { if (i > 60) throw new Error('wrangler dev가 뜨지 않음'); await new Promise((r) => setTimeout(r, 500)); }
    }

    console.log('정적 파일과 가린 파일');
    check('/ 200', (await fetch2(BASE + '/')).status === 200);
    check('/js/store.js 200', (await fetch2(BASE + '/js/store.js')).status === 200);
    for (const p of ['/server/worker.js', '/tools/card-generator/app.js', '/tools/card-generator/build.mjs', '/tools/card-generator/index.html', '/server/migrations/0001_init.sql', '/wrangler.jsonc', '/package.json', '/package-lock.json', '/.dev.vars.example', '/.dev.vars.probe', '/test/run.mjs', '/.gitignore', '/.assetsignore', '/node_modules/wrangler/package.json', '/.wrangler/probe.txt']) {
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

    console.log('계정 전용 파일');
    {
      const p = '/private/__probe.txt';
      check('비로그인은 401', (await new Browser().go(p)).status === 401);
      const u = new Browser(); await u.login();
      check('허용되지 않은 계정은 403', (await u.go(p)).status === 403);
      check('허용되지 않은 계정의 /api/me는 pack 0', (await u.me()).pack === 0);
      sql('UPDATE users SET pack = 1');
      const res = await u.go(p);
      check('허용된 계정은 200과 내용', res.status === 200 && (await res.text()) === 'secret');
      check('허용된 계정 응답은 쓸 때마다 서버 확인을 받음', res.headers.get('Cache-Control') === 'private, no-cache');
      check('허용된 계정의 /api/me는 pack 1', (await u.me()).pack === 1);
      check('없는 파일은 404', (await u.go('/private/none.txt')).status === 404);
      check('허용된 뒤에도 비로그인은 401', (await new Browser().go(p)).status === 401);
      check('POST는 404', (await u.go(p, { method: 'POST' })).status === 404);
    }

    await syncTests(google);
  } finally {
    fs.rmSync('private/__probe.txt', { force: true });
    try { fs.rmdirSync('private'); } catch { /* 진짜 묶음이 들어 있으면 둔다 */ }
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
