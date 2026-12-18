// 계정 전용 카드: 서버의 private/ 폴더에 둔 카드 묶음(AR 카드 공방 zip을 푼 것)을 허용된 계정에만 보여 줍니다.
// 파일은 로그인 확인을 거쳐야 내려오므로(server/worker.js) 저장소에도, 로그인하지 않은 방문자에게도 나가지 않습니다.

const DIR = 'private/';
const baseName = (path) => String(path ?? '').split(/[\\/]/).pop();
const url = (name) => DIR + encodeURIComponent(baseName(name));

/**
 * cards.json의 카드 → 목록에 넣을 카드. 이미지·인식 데이터·모델 가운데 하나라도 없으면 뺍니다.
 * @param {{ cards?: Array<{ name, number, target, mind, model }> }} list
 */
export function packCards(list) {
  const out = [];
  for (const c of Array.isArray(list?.cards) ? list.cards : []) {
    const name = String(c?.name ?? '').trim();
    if (!name || !c.target || !c.mind || !c.model) continue;
    out.push({
      id: `pack-${baseName(c.target)}`,
      name,
      builtin: false,
      pack: true,
      number: Number.isFinite(Number(c.number)) ? Number(c.number) : null,
      image: url(c.target),
      mindSrc: url(c.mind),
      rotation: 0,
      variants: [{ id: 'default', label: '3D 모델', contents: [{ type: 'model', src: url(c.model), size: 1, autoRotate: 30 }] }],
    });
  }
  return out;
}

/** 로그인한 계정이 볼 수 있는 계정 전용 카드. 볼 수 없거나 묶음이 없으면 빈 배열. */
export async function loadPack(user) {
  if (!user?.pack) return [];
  try {
    const res = await fetch(`${DIR}cards.json`, { headers: { Accept: 'application/json' } });
    if (!res.ok) return [];
    return packCards(await res.json());
  } catch {
    return [];
  }
}

// 인식 데이터는 스캔을 시작할 때 받고, 한 번 받은 것은 다시 받지 않습니다.
const minds = new Map();
export function packMind(card) {
  if (!minds.has(card.mindSrc)) {
    const job = fetch(card.mindSrc).then((res) => {
      if (!res.ok) throw new Error(`${card.name} 카드의 인식 데이터를 내려받지 못했습니다.`);
      return res.arrayBuffer();
    });
    job.catch(() => minds.delete(card.mindSrc));
    minds.set(card.mindSrc, job);
  }
  return minds.get(card.mindSrc);
}
