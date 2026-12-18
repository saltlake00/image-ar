// 기기의 카드 글자 정보(이름·설정)를 서버와 맞춘다. 파일은 다루지 않는다.
// 화면·IndexedDB·fetch를 직접 쓰지 않는다. 저장소와 요청 함수를 받아서 쓰므로 test/run.mjs가 메모리 저장소로 돌린다.
//
// store: { listCards, getCard, putCard, deleteCard, updateCard, loadDeletes, saveDeletes, newId } (js/store.js와 같은 모양)
// api(method, path, body) → { status, body }. 서버에 닿지 못하면 던진다.

import { wireKibo } from './kibo.js';

const AUTH = Symbol('로그인이 풀림');

/** 기기 레코드 → 서버에 보내는 글자 정보. 서버 검증(server/cards.js)에 걸리는 값은 싣지 않는다. */
export function toWire(r) {
  const c = r.content ?? {};
  const meta = { type: c.type, autoRotate: !!c.autoRotate, sound: !!c.sound };
  if (typeof c.fileName === 'string') meta.fileName = c.fileName.slice(0, 200);
  if (typeof c.size === 'number' && c.size > 0 && c.size <= 20) meta.size = c.size;
  meta.lift = c.lift ? 1 : 0;        // 앱은 켬·끔, 서버는 수로 받는다
  if (Number.isInteger(r.features) && r.features >= 0) meta.features = r.features;
  const kibo = wireKibo(r.kibo);     // 내 키보 카드: 다른 기기가 이 줄로 카드를 다시 만든다
  if (kibo) meta.kibo = kibo;
  return { name: String(r.name ?? '').trim().slice(0, 60) || '카드', createdAt: r.created, meta };
}

// 서버 행 → 기기 레코드. 종류·파일 이름·특징점 수는 이 기기의 파일을 설명하는 값이라 덮어쓰지 않는다.
function applyRemote(r, row) {
  const m = row.meta ?? {};
  const content = { ...r.content };
  if (typeof m.size === 'number') content.size = m.size;
  if (typeof m.autoRotate === 'boolean') content.autoRotate = m.autoRotate;
  if (typeof m.sound === 'boolean') content.sound = m.sound;
  if (typeof m.lift === 'number') content.lift = m.lift > 0;
  return { ...r, name: row.name, created: row.createdAt || r.created, content };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** 주인 없는 카드를 이 계정 것으로 표시한다. 보내는 것은 다음 syncCards가 한다. */
export async function adoptCards({ user, store }) {
  let n = 0;
  for (const c of await store.listCards()) {
    if (c.owner) continue;
    await store.updateCard(c.id, (cur) => (cur && !cur.owner ? { ...cur, owner: user.id, rev: 0, dirty: true } : undefined));
    n += 1;
  }
  return n;
}

/**
 * @returns {{ ok, auth, changed, remoteOnly, waiting, orphaned, overwritten }}
 *   ok          서버와 다 맞았다
 *   auth        거짓이면 서버가 로그인이 풀렸다고 답했다
 *   changed     기기 카드가 바뀌었다(목록을 다시 그려야 한다)
 *   remoteOnly  서버에만 있는 카드 [{ id, name, revision, createdAt, kibo }]. 서버에 닿지 못했으면 null
 *               kibo가 있으면 내 키보 카드라서 이 기기에서 다시 만들 수 있다
 *   waiting     아직 보내지 못한 변경·삭제 수
 *   orphaned    서버에서 지워져 주인 없는 카드로 돌린 카드 이름
 *   overwritten 충돌이 나서 서버 것으로 덮어쓴 카드 이름
 */
export async function syncCards({ user, store, api }) {
  const out = { ok: false, auth: true, changed: false, remoteOnly: null, waiting: 0, orphaned: [], overwritten: [] };
  const mine = (r) => r.owner === user.id;
  const myDeletes = () => store.loadDeletes().filter((d) => d.owner === user.id);
  const call = async (method, path, body) => {
    const r = await api(method, path, body);
    if (r.status === 401) throw AUTH;
    if (r.status >= 500) throw new Error(`서버 오류 ${r.status}`);
    return r;
  };
  const path = (id) => `api/cards/${encodeURIComponent(id)}`;

  // 서버에서 지워진 카드: 파일이 여기 있으므로 지우지 않고 주인 없는 카드로 돌린다.
  // id를 새로 준다. 옛 id는 서버에 삭제 표시로 남아 있어 다시 계정에 넣을 때 막힌다.
  const orphan = async (id) => {
    const cur = await store.getCard(id);
    if (!cur || !mine(cur)) return;
    const { owner, rev, dirty, ...rest } = cur;
    await store.putCard({ ...rest, id: store.newId() });
    await store.deleteCard(id);
    out.orphaned.push(cur.name);
    out.changed = true;
  };
  const take = async (id, row) => {
    await store.updateCard(id, (cur) => (cur && mine(cur) ? { ...applyRemote(cur, row), rev: row.revision, dirty: false } : undefined));
    out.changed = true;
  };

  let failed = 0;
  try {
    const list = await call('GET', 'api/cards');
    if (list.status !== 200 || !Array.isArray(list.body?.cards)) throw new Error('카드 목록을 읽지 못함');
    const remote = new Map(list.body.cards.map((c) => [c.id, c]));

    // 1. 보낼 삭제
    for (const d of myDeletes()) {
      const row = remote.get(d.id);
      let done = !row || Boolean(row.deletedAt);      // 서버에 간 적이 없거나 이미 지워졌다
      if (!done) {
        // rev 0은 올린 답을 받기 전에 지운 카드다. 서버 행은 이 기기가 올린 것이므로 그 revision으로 지운다.
        const r = await call('DELETE', `${path(d.id)}?baseRevision=${d.rev > 0 ? d.rev : row.revision}`);
        if (r.status === 200) { remote.set(d.id, r.body.card); done = true; }
        else if (r.status === 404) { remote.delete(d.id); done = true; }
        else if (r.status === 409) {
          // 다른 기기가 그사이 고쳤다. 지우지 않고 서버 것을 남긴다(「다른 기기에 있는 카드」로 보인다).
          if (r.body?.current) remote.set(d.id, r.body.current); else remote.delete(d.id);
          done = true;
        }
      }
      if (done) store.saveDeletes(store.loadDeletes().filter((x) => !(x.id === d.id && x.owner === d.owner)));
    }

    // 2. 이 계정이 주인인 기기 카드
    for (const snap of (await store.listCards()).filter(mine)) {
      const row = remote.get(snap.id);
      if (row?.deletedAt) { await orphan(snap.id); continue; }
      // 키보 줄을 올리기 전에 계정에 넣은 카드는 한 번 더 보내 줄을 싣는다
      const needsKibo = Boolean(snap.kibo && row && !row.meta?.kibo);
      if (row && !snap.dirty && snap.rev > 0 && !needsKibo) {
        if (snap.rev !== row.revision) await take(snap.id, row);   // 다른 기기가 고친 것을 받는다
        continue;
      }
      const wire = toWire(snap);
      const r = await call('PUT', path(snap.id), { ...wire, baseRevision: row ? (snap.rev ?? 0) : 0 });
      if (r.status === 200 || r.status === 201) {
        const saved = r.body.card;
        remote.set(snap.id, saved);
        // 답을 기다리는 사이 사용자가 또 고쳤으면 dirty를 남긴다.
        await store.updateCard(snap.id, (cur) => (cur && mine(cur) ? { ...cur, rev: saved.revision, dirty: !same(toWire(cur), wire) } : undefined));
        out.changed = true;
      } else if (r.status === 409 && r.body?.current) {
        const cur = r.body.current;
        remote.set(snap.id, cur);
        if (cur.deletedAt) await orphan(snap.id);
        else { await take(snap.id, cur); out.overwritten.push(cur.name); }
      } else {
        failed += 1;    // 한도(500장)나 검증에 걸렸다. dirty로 남는다.
      }
    }

    // 3. 서버에만 있는 카드: 기기 저장소에 넣지 않고 이름만 돌려준다.
    const here = new Set((await store.listCards()).filter(mine).map((c) => c.id));
    const going = new Set(myDeletes().map((d) => d.id));
    out.remoteOnly = [...remote.values()]
      .filter((c) => !c.deletedAt && !here.has(c.id) && !going.has(c.id))
      .map((c) => ({ id: c.id, name: c.name, revision: c.revision, createdAt: c.createdAt, kibo: c.meta?.kibo ?? null }));
  } catch (e) {
    if (e === AUTH) out.auth = false;
    failed += 1;
  }
  out.waiting = (await store.listCards()).filter((c) => mine(c) && c.dirty).length + myDeletes().length;
  out.ok = failed === 0 && out.waiting === 0;
  return out;
}
