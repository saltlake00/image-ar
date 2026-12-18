// 계정 영역: 로그인 상태를 물어보고 로그인·로그아웃 버튼을 그린다.
// 서버가 없는 곳(GitHub Pages, python -m http.server)에서는 아무것도 보이지 않는다.

const box = document.getElementById('account');

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function showLogin() {
  box.replaceChildren(el('a', { className: 'account-btn', href: 'auth/google', textContent: '구글로 로그인' }));
  box.hidden = false;
}

function showUser(user) {
  const label = user.name || user.email || '로그인됨';
  const out = el('button', { className: 'account-btn', type: 'button', textContent: '로그아웃' });
  out.addEventListener('click', async () => {
    out.disabled = true;
    try {
      const res = await fetch('auth/logout', { method: 'POST' });
      if (!res.ok) throw new Error(String(res.status));
      currentUser = null;
      showLogin();
      tell();
    } catch {
      out.disabled = false;
      out.textContent = '다시 시도';
    }
  });
  const parts = [];
  if (user.picture) {
    parts.push(el('img', { className: 'account-pic', src: user.picture, alt: '', referrerPolicy: 'no-referrer' }));
  }
  parts.push(el('span', { className: 'account-name', textContent: label, title: user.email ?? '' }), out);
  box.replaceChildren(...parts);
  box.hidden = false;
}

/** 지금 로그인한 사용자 { id, name, email, picture }. 없으면 null. */
export let currentUser = null;

// 로그인 상태가 바뀌면 알릴 곳 (main.js가 카드 맞추기를 건다)
const listeners = [];
const tell = () => listeners.forEach((fn) => fn(currentUser));
export function onAccountChange(fn) { listeners.push(fn); }

export async function initAccount() {
  currentUser = null;
  if (!box) return null;
  // GitHub Pages에는 서버가 없다. 물어보면 콘솔에 404만 남으므로 묻지 않는다.
  if (location.hostname.endsWith('.github.io')) return null;
  let res;
  try {
    res = await fetch('api/me', { headers: { Accept: 'application/json' } });
  } catch {
    return null; // 네트워크 오류: 계정 영역을 숨긴 채 둔다. 카드는 건드리지 않는다.
  }
  if (res.status !== 200) return null; // 404(서버 없음)·5xx: 숨긴 채 둔다
  try {
    currentUser = (await res.json()).user ?? null;
  } catch {
    return null; // JSON이 아님: 서버가 아닌 무언가가 답했다
  }
  if (currentUser) showUser(currentUser);
  else showLogin();
  return currentUser;
}

/** 처음 물어본 결과. 서버가 없는 곳에서는 null로 끝난다. */
export const accountReady = initAccount();

/** 서버가 로그인이 풀렸다고 답했을 때 다시 물어보고 화면을 고친다. */
export async function recheckAccount() {
  await initAccount();
  if (!currentUser && !box.hidden) showLogin();
  tell();
  return currentUser;
}
