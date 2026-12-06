// 카드 묶음 읽기: AR 카드 공방이 만든 zip(cards.json + 카드 PNG + .mind + 모델)을 카드 여러 장으로 바꿉니다.
// 화면·저장소와 분리해 두었습니다(test/bundle.mjs가 돌림). 외부 라이브러리를 쓰지 않습니다.

const baseName = (path) => String(path ?? '').split(/[\\/]/).pop();

/**
 * zip을 풀어 { 파일 이름(폴더 뺌) → Uint8Array }로 돌려줍니다. 저장만 한 것과 deflate 둘 다 읽습니다.
 * @param {ArrayBuffer} buffer
 * @returns {Promise<Map<string, Uint8Array>>}
 */
export async function readZip(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const dec = new TextDecoder();
  let end = -1;
  for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 65557); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error('zip 파일이 아닙니다.');
  const out = new Map();
  let p = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n -= 1) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error('zip 파일이 깨졌습니다.');
    const method = view.getUint16(p + 10, true);
    const size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const local = view.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
    if (name.endsWith('/')) continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = bytes.subarray(start, start + size);
    if (method === 0) out.set(baseName(name), raw);
    else if (method === 8) {
      const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      out.set(baseName(name), new Uint8Array(await new Response(stream).arrayBuffer()));
    } else throw new Error(`${name}: 읽을 수 없는 압축 방식입니다.`);
  }
  return out;
}

/**
 * 고른 파일들(zip, 따로 고른 모델·이미지)에서 만들 카드 목록을 뽑습니다.
 * 모델은 cards.json의 model 값에서 폴더를 뺀 파일 이름으로 zip 안과 같이 고른 파일에서 찾습니다.
 * @param {Array<{ name: string, arrayBuffer: () => Promise<ArrayBuffer> }>} files
 * @returns {Promise<{ cards: Array<{ name, number, target: Uint8Array, targetName, mind: Uint8Array|null,
 *                                    content: Uint8Array, contentName }>,
 *                     skipped: string[] }>}  skipped = 만들지 못한 카드와 까닭
 */
export async function readBundle(files) {
  const pool = new Map();
  const zips = files.filter((f) => /\.zip$/i.test(f.name));
  if (!zips.length) throw new Error('카드 묶음(zip)을 골라 주세요.');
  for (const f of files) {
    if (!/\.zip$/i.test(f.name)) pool.set(f.name, new Uint8Array(await f.arrayBuffer()));
  }
  for (const z of zips) {
    for (const [name, data] of await readZip(await z.arrayBuffer())) pool.set(name, data);
  }
  const listBytes = pool.get('cards.json');
  if (!listBytes) throw new Error('묶음 안에 cards.json이 없습니다. AR 카드 공방의 「전체 만들기」로 만든 zip인지 확인해 주세요.');
  let list;
  try {
    list = JSON.parse(new TextDecoder().decode(listBytes));
  } catch {
    throw new Error('cards.json을 읽지 못했습니다.');
  }
  if (!Array.isArray(list?.cards)) throw new Error('cards.json에 카드 목록이 없습니다.');

  const cards = [];
  const skipped = [];
  for (const c of list.cards) {
    const name = String(c?.name ?? '').trim().slice(0, 30);
    const label = name || `${cards.length + skipped.length + 1}번째 카드`;
    const target = pool.get(baseName(c?.target));
    const contentName = baseName(c?.model);
    const content = contentName ? pool.get(contentName) : null;
    if (!name) skipped.push(`${label}: 이름이 없습니다`);
    else if (!target) skipped.push(`${label}: 카드 이미지 파일(${baseName(c?.target) || '이름 없음'})이 없습니다`);
    else if (!contentName) skipped.push(`${label}: 띄울 모델이 정해지지 않았습니다`);
    else if (!content) skipped.push(`${label}: 모델 파일(${contentName})을 같이 골라 주세요`);
    else {
      cards.push({
        name, number: Number(c.number) || 0, target, targetName: baseName(c.target),
        mind: (c.mind && pool.get(baseName(c.mind))) || null, content, contentName,
      });
    }
  }
  return { cards, skipped };
}
