// 사용자 카드 저장소 (IndexedDB) + 설정 (localStorage)
// 서버가 없으므로 "카드 추가"로 넣은 카드는 이 기기·이 브라우저에만 남습니다.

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
 *   content: { type: 'model'|'image'|'video', blob: Blob, fileName, size, autoRotate, sound, lift } }
 */
export async function listCards() {
  const all = (await tx('readonly', (s) => s.getAll())) ?? [];
  return all.sort((a, b) => a.created - b.created);
}
export const putCard = (card) => tx('readwrite', (s) => s.put(card));
export const deleteCard = (id) => tx('readwrite', (s) => s.delete(id));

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
