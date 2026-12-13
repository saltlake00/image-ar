// 카드 목록 = 기본 제공 카드(config.js) + 사용자가 추가한 카드(IndexedDB)
// 메인 화면, AR, PC 미리보기가 모두 같은 형태로 쓰도록 하나로 맞춰 줍니다.
import { BUILTIN } from './config.js';
import { listCards } from './store.js';

const TYPE_LABEL = { model: '3D 모델', image: '이미지', video: '영상', portal: '포털' };
export const typeLabel = (type) => TYPE_LABEL[type] ?? 'AR';

let urls = [];
function blobUrl(blob) {
  const u = URL.createObjectURL(blob);
  urls.push(u);
  return u;
}

// 사용자 카드의 저장값 → content.js 가 이해하는 콘텐츠 설정
export function userContents(content, src) {
  const size = content.size ?? 1;
  if (content.type === 'model') {
    return [{ type: 'model', src, size, autoRotate: content.autoRotate ? 30 : 0 }];
  }
  const z = content.lift ? 0.18 : 0.01;      // 카드 위로 살짝 띄우기
  if (content.type === 'video') {
    return [{ type: 'video', src, size, sound: !!content.sound, position: [0, 0, z] }];
  }
  return [{ type: 'image', src, size, position: [0, 0, z] }];
}

// 내 키보 카드(js/kibo.js)는 「3D + 능력치」(모델 위에 능력치 패널)를 먼저 보여 주고, 「3D 모델」만 고를 수도 있다
export function userVariants(r, src) {
  const plain = { id: 'default', label: typeLabel(r.content.type), contents: userContents(r.content, src) };
  if (!r.kibo) return [plain];
  const panel = { type: 'kiboPanel', kibo: r.kibo, aspect: r.kibo.aspect, size: 1 };
  return [{ id: 'kibo-panel', label: '3D + 능력치', contents: [...plain.contents, panel] }, plain];
}

/**
 * @returns {Promise<Array<{ id, name, builtin, image, rotation, target?, record?,
 *                           variants: Array<{ id, label, contents }> }>>}
 */
export async function loadLibrary(pack = []) {
  urls.forEach((u) => URL.revokeObjectURL(u));
  urls = [];

  const out = BUILTIN.cards.map((c) => ({
    id: c.id,
    name: c.name,
    builtin: true,
    image: c.image,
    target: c.target,
    rotation: c.rotation ?? 0,
    variants: (c.variants ?? [{ id: 'default', contents: c.contents ?? [] }])
      .map((v) => ({ ...v, label: v.label ?? typeLabel(v.contents.at(0)?.type) })),
  }));

  out.push(...pack);        // 계정 전용 카드 (js/pack.js)

  let records = [];
  try {
    records = await listCards();
  } catch (e) {
    console.warn('저장된 카드를 읽지 못했습니다:', e);
  }
  for (const r of records) {
    out.push({
      id: r.id,
      name: r.name,
      builtin: false,
      image: blobUrl(r.thumb),
      back: r.back ? blobUrl(r.back) : null,       // 내 키보 카드 뒷면(능력치 칸)
      rotation: 0,
      record: r,
      variants: userVariants(r, blobUrl(r.content.blob)),
    });
  }
  return out;
}

// 카드에서 지금 고른 효과 (설정에 저장된 선택 → 없으면 첫 번째)
export function activeVariant(card, settings) {
  const id = settings?.variant?.[card.id];
  return card.variants.find((v) => v.id === id) ?? card.variants.at(0);
}
