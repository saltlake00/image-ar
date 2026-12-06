// 로컬 시험용 가짜 구글. 동의 화면 없이 바로 코드를 주고, 토큰 요청에서 PKCE와 비밀값을 검사한다.
import http from 'node:http';
import crypto from 'node:crypto';

const b64 = (v) => Buffer.from(v).toString('base64url');

export function startFakeGoogle(port) {
  let next = { sub: 'sub-a', email: 'a@example.test', name: 'A' };
  let tamper = {};
  const codes = new Map();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    if (url.pathname === '/auth') {
      const q = url.searchParams;
      const code = crypto.randomBytes(8).toString('hex');
      codes.set(code, {
        challenge: q.get('code_challenge'), method: q.get('code_challenge_method'),
        nonce: q.get('nonce'), clientId: q.get('client_id'), redirect: q.get('redirect_uri'),
        scope: q.get('scope'), user: next,
      });
      const back = new URL(q.get('redirect_uri'));
      back.searchParams.set('code', code);
      back.searchParams.set('state', q.get('state'));
      res.writeHead(302, { Location: back.toString() }).end();
      return;
    }
    if (url.pathname === '/token' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const p = new URLSearchParams(body);
      const tx = codes.get(p.get('code'));
      codes.delete(p.get('code'));
      const challenge = crypto.createHash('sha256').update(p.get('code_verifier') ?? '').digest('base64url');
      const ok = tx && tx.method === 'S256' && tx.challenge === challenge
        && p.get('client_secret') === 'test-secret' && p.get('client_id') === tx.clientId
        && p.get('redirect_uri') === tx.redirect && tx.scope === 'openid email profile';
      if (!ok) {
        res.writeHead(400, { 'Content-Type': 'application/json' }).end('{"error":"invalid_grant"}');
        return;
      }
      const claims = {
        iss: 'https://accounts.google.com', aud: tx.clientId, nonce: tx.nonce,
        exp: Math.floor(Date.now() / 1000) + 3600, ...tx.user, ...tamper,
      };
      for (const k of Object.keys(claims)) if (claims[k] === null) delete claims[k];
      const idToken = `${b64('{"alg":"none"}')}.${b64(JSON.stringify(claims))}.x`;
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ id_token: idToken }));
      return;
    }
    res.writeHead(404).end();
  });

  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({
    setUser: (u) => { next = u; },
    setTamper: (t) => { tamper = t; },
    close: () => server.close(),
  })));
}

// 직접 실행하면 8799에서 뜬다: node test/fake-google.mjs  (브라우저로 로그인 화면을 볼 때 쓴다)
if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) {
  await startFakeGoogle(8799);
  console.log('가짜 구글: http://127.0.0.1:8799');
}
