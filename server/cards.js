// 카드 메타 API. 파일(타깃 이미지·모델·영상)은 다루지 않는다.
import { json, sameOrigin } from './http.js';

const MAX_BODY = 16 * 1024;
const MAX_ROWS = 500; // 사용자당, 지운 카드 포함
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const TYPES = ['model', 'image', 'video'];

const row = (r) => ({
  id: r.id,
  name: r.name,
  meta: JSON.parse(r.meta),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  deletedAt: r.deleted_at,
  revision: r.revision,
});

const getRow = (env, userId, id) =>
  env.DB.prepare('SELECT * FROM cards WHERE user_id = ? AND id = ?').bind(userId, id).first();

const num = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

// 내 키보 카드의 능력치 한 줄(js/kibo.js wireKibo와 같은 한도). 어긋나면 null.
const str = (v, n) => typeof v === 'string' && v.length <= n;
const strs = (a, max, n) => Array.isArray(a) && a.length <= max && a.every((t) => str(t, n));
function cleanKibo(k) {
  if (!k || typeof k !== 'object' || Array.isArray(k)) return null;
  if (!str(k.name, 60) || !k.name.trim()) return null;
  for (const [f, n] of [['power', 20], ['level', 20], ['skill', 60]]) if (k[f] !== undefined && !str(k[f], n)) return null;
  if (k.tags !== undefined && !strs(k.tags, 10, 30)) return null;
  if (k.traits !== undefined && !strs(k.traits, 4, 60)) return null;
  if (k.stats !== undefined && !(Array.isArray(k.stats) && k.stats.length <= 6
    && k.stats.every((s) => s && str(s.label, 10) && str(s.value, 20) && (s.grade === undefined || str(s.grade, 4))))) return null;
  if (k.aspect !== undefined && !num(k.aspect, 0.2, 5)) return null;
  // 앱이 보내는 순서(js/kibo.js wireKibo) 그대로 담는다
  const out = { name: k.name };
  for (const f of ['power', 'level', 'tags', 'stats', 'skill', 'traits', 'aspect']) {
    if (k[f] === undefined) continue;
    out[f] = f === 'stats'
      ? k.stats.map((s) => ({ label: s.label, value: s.value, ...(s.grade !== undefined ? { grade: s.grade } : {}) }))
      : k[f];
  }
  return out;
}

// 표에 있는 필드만 골라 담는다. 어긋나면 null.
function cleanMeta(m) {
  if (!m || typeof m !== 'object') return null;
  if (!TYPES.includes(m.type)) return null;
  const out = { type: m.type };
  if (m.fileName !== undefined) {
    if (typeof m.fileName !== 'string' || m.fileName.length > 200) return null;
    out.fileName = m.fileName;
  }
  if (m.size !== undefined) {
    if (!num(m.size, 0, 20) || m.size === 0) return null;
    out.size = m.size;
  }
  if (m.lift !== undefined) {
    if (!num(m.lift, -10, 10)) return null;
    out.lift = m.lift;
  }
  for (const k of ['autoRotate', 'sound']) {
    if (m[k] !== undefined) {
      if (typeof m[k] !== 'boolean') return null;
      out[k] = m[k];
    }
  }
  if (m.features !== undefined) {
    if (!Number.isInteger(m.features) || m.features < 0) return null;
    out.features = m.features;
  }
  if (m.kibo !== undefined) {
    out.kibo = cleanKibo(m.kibo);
    if (!out.kibo) return null;
  }
  return out;
}

async function readBody(request) {
  if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BODY) return { tooBig: true };
  const buf = await request.arrayBuffer();
  if (buf.byteLength > MAX_BODY) return { tooBig: true };
  try {
    return { body: JSON.parse(new TextDecoder().decode(buf)) };
  } catch {
    return { bad: true };
  }
}

async function conflict(env, userId, id) {
  const cur = await getRow(env, userId, id);
  return json({ error: 'conflict', current: cur ? row(cur) : null }, 409);
}

export async function listCards(env, user) {
  const { results } = await env.DB.prepare('SELECT * FROM cards WHERE user_id = ? ORDER BY created_at')
    .bind(user.id).all();
  return json({ cards: results.map(row) });
}

export async function putCard(request, env, user, id) {
  if (!sameOrigin(request)) return json({ error: 'origin' }, 403);
  if (!ID.test(id)) return json({ error: 'id' }, 400);
  const { body, tooBig, bad } = await readBody(request);
  if (tooBig) return json({ error: 'too-large' }, 413);
  if (bad || !body || typeof body !== 'object') return json({ error: 'json' }, 400);

  const meta = cleanMeta(body.meta);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!meta || name.length < 1 || name.length > 60) return json({ error: 'invalid' }, 422);
  if (!Number.isInteger(body.baseRevision) || body.baseRevision < 0) return json({ error: 'invalid' }, 422);
  const now = Date.now();
  const createdAt = Number.isInteger(body.createdAt) && body.createdAt > 0 ? body.createdAt : now;

  if (body.baseRevision === 0) {
    // 새 카드: 이미 있으면 충돌, 한도를 넘으면 거절. 개수 확인과 삽입을 한 문장으로 한다.
    const res = await env.DB.prepare(
      `INSERT INTO cards (id, user_id, name, meta, created_at, updated_at, revision)
       SELECT ?, ?, ?, ?, ?, ?, 1 WHERE (SELECT COUNT(*) FROM cards WHERE user_id = ?) < ?
       ON CONFLICT(user_id, id) DO NOTHING`,
    ).bind(id, user.id, name, JSON.stringify(meta), createdAt, now, user.id, MAX_ROWS).run();
    if (res.meta.changes === 1) return json({ card: row(await getRow(env, user.id, id)) }, 201);
    if (await getRow(env, user.id, id)) return conflict(env, user.id, id);
    return json({ error: 'limit' }, 422);
  }

  // 고치기: revision이 같고 지워지지 않았을 때만. 지운 카드를 되살리지 않는다.
  const res = await env.DB.prepare(
    `UPDATE cards SET name = ?, meta = ?, updated_at = ?, revision = revision + 1
     WHERE user_id = ? AND id = ? AND revision = ? AND deleted_at IS NULL`,
  ).bind(name, JSON.stringify(meta), now, user.id, id, body.baseRevision).run();
  if (res.meta.changes !== 1) return conflict(env, user.id, id);
  return json({ card: row(await getRow(env, user.id, id)) });
}

export async function deleteCard(request, env, user, id) {
  if (!sameOrigin(request)) return json({ error: 'origin' }, 403);
  if (!ID.test(id)) return json({ error: 'id' }, 400);
  const base = Number(new URL(request.url).searchParams.get('baseRevision'));
  if (!Number.isInteger(base) || base < 1) return json({ error: 'invalid' }, 422);

  const now = Date.now();
  const res = await env.DB.prepare(
    `UPDATE cards SET deleted_at = ?, updated_at = ?, revision = revision + 1
     WHERE user_id = ? AND id = ? AND revision = ? AND deleted_at IS NULL`,
  ).bind(now, now, user.id, id, base).run();
  if (res.meta.changes === 1) return json({ card: row(await getRow(env, user.id, id)) });

  const cur = await getRow(env, user.id, id);
  if (!cur) return json({ error: 'not-found' }, 404);
  if (cur.deleted_at) return json({ card: row(cur) }); // 이미 지워짐: 다시 보내도 같은 답
  return conflict(env, user.id, id);
}
