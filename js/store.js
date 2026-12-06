// 사용자 카드 저장소 (IndexedDB) + 설정 (localStorage)
// 카드 파일(이미지·모델·영상)은 이 기기·이 브라우저에만 남습니다. 서버에는 이름과 설정만 갑니다(js/sync.js).

const DB = 'ar-cards';
const STORE = 'cards';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req?.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

/**
 * 카드 레코드
 * { id, name, created, thumb: Blob(타깃 이미지), mind: Uint8Array(컴파일된 타깃), points, features(특징점 수),
 *   content: { type: 'model'|'image'|'video', blob: Blob, fileName, size, autoRotate, sound, lift },
 *   owner(서버 사용자 id, 없으면 주인 없는 카드), rev(서버 revision, 보낸 적 없으면 0), dirty(보낼 변경이 남음) }
 * owner·rev·dirty는 서버와 맞출 때만 쓴다(js/sync.js). 서버가 없는 곳에서는 생기지 않는다.
 */
export async function listCards() {
  const all = (await tx('readonly', (s) => s.getAll())) ?? [];
  return all.sort((a, b) => a.created - b.created);
}
export const putCard = (card) => tx('readwrite', (s) => s.put(card));
export const deleteCard = (id) => tx('readwrite', (s) => s.delete(id));
export const getCard = (id) => tx('readonly', (s) => s.get(id));

/**
 * 카드 하나를 읽고 고쳐 쓰기를 한 트랜잭션으로 한다. 맞추기가 서버 답을 기다리는 사이
 * 사용자가 같은 카드를 고쳤을 때 그 변경을 덮어쓰지 않으려는 것이다.
 * fn(지금 레코드 또는 undefined) → 새 레코드. 아무것도 돌려주지 않으면 쓰지 않는다.
 */
export async function updateCard(id, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction(STORE, 'readwrite');
      const s = t.objectStore(STORE);
      let out;
      const req = s.get(id);
      req.onsuccess = () => {
        out = fn(req.result);
        if (out) s.put(out);
      };
      t.oncomplete = () => resolve(out);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

// ── 보낼 삭제 ──
// 계정에 있던 카드를 지우면 서버가 받았다고 답할 때까지 여기 남긴다. [{ id, owner, rev }]
const DELETES = 'ar-cards-deletes';
export function loadDeletes() {
  try {
    const list = JSON.parse(localStorage.getItem(DELETES) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
export function saveDeletes(list) {
  try {
    localStorage.setItem(DELETES, JSON.stringify(list));
  } catch { /* 저장이 안 되면 지운 카드가 「다른 기기에 있는 카드」로 다시 보인다 */ }
}

export function newId() {
  return crypto.randomUUID ? crypto.randomUUID() : `c${Date.now()}${Math.random().toString(16).slice(2)}`;
}

// ── 설정 ──
const KEY = 'ar-cards-settings';
export function loadSettings() {
  try {
    return { variant: {}, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return { variant: {} };
  }
}
export function saveSettings(settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch { /* 사생활 보호 모드 등: 저장 안 돼도 동작에는 지장 없음 */ }
}
