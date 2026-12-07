// 키보 도감: 계정 전용 카드(종류) 하나하나를 「본 적 없음 → 스캔함 → 내 카드 있음」으로 보여 준다.
// 포켓몬 GO 도감처럼 본 것과 가진 것을 나누고, 전체 중 몇 종을 만났는지 진행도를 보인다.
// 화면·저장소를 직접 쓰지 않으므로 test/dex.mjs가 그대로 돌린다.
import { findSpecies } from './kibo.js';

const KEY = 'ar-dex';

/** 본 기록 { [종류 카드 id]: { first: 처음 본 때(ms), count: 인식된 횟수 } } */
export function loadSeen(storage = globalThis.localStorage) {
  try {
    const v = JSON.parse(storage?.getItem(KEY) ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}

/**
 * 인식된 카드를 도감에 적는다. 종류 카드 자체이거나, 내 키보 카드면 그 종류로 적는다.
 * @returns {{ species: object, first: boolean } | null}  도감에 없는 카드면 null
 */
export function markSeen(card, species, storage = globalThis.localStorage, now = Date.now()) {
  const sp = speciesOf(card, species);
  if (!sp) return null;
  const seen = loadSeen(storage);
  const cur = seen[sp.id];
  seen[sp.id] = { first: cur?.first ?? now, count: (cur?.count ?? 0) + 1 };
  try { storage?.setItem(KEY, JSON.stringify(seen)); } catch { /* 저장이 안 되면 이번만 */ }
  return { species: sp, first: !cur };
}

/** 카드 → 도감의 종류 카드. 종류 카드면 그대로, 내 키보 카드면 이름으로 찾는다. */
export function speciesOf(card, species) {
  if (!card) return null;
  if (card.pack) return species.find((s) => s.id === card.id) ?? null;
  const kibo = card.record?.kibo;
  return kibo ? findSpecies(kibo.name, species) : null;
}

const powerOf = (k) => Number(String(k?.power ?? '').replace(/\D/g, '')) || 0;

/**
 * 도감 칸 목록과 요약.
 * @param {Array} species  계정 전용 카드(pack) 목록
 * @param {Array} cards    전체 카드 목록(js/cards.js loadLibrary)
 * @param {object} seen    loadSeen() 결과
 */
export function dexEntries(species, cards, seen) {
  const mine = cards.filter((c) => c.record?.kibo);
  const entries = [...species]
    .sort((a, b) => (a.number ?? 1e9) - (b.number ?? 1e9) || a.name.localeCompare(b.name, 'ko'))
    .map((sp, i) => {
      const owned = mine.filter((c) => findSpecies(c.record.kibo.name, species) === sp);
      const best = owned.reduce((b, c) => (!b || powerOf(c.record.kibo) > powerOf(b.record.kibo) ? c : b), null);
      return {
        card: sp,
        number: sp.number ?? i + 1,
        seen: Boolean(seen[sp.id]) || owned.length > 0,
        scans: seen[sp.id]?.count ?? 0,
        owned,
        best,
      };
    });
  return {
    entries,
    total: entries.length,
    seen: entries.filter((e) => e.seen).length,
    owned: entries.filter((e) => e.owned.length).length,
  };
}
