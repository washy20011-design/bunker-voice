import { BrowserWindow, shell } from 'electron';
import http from 'node:http';

export type FirebaseWebConfig = {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
};

export type GoogleAuthResult =
  | { ok: true; idToken?: string; accessToken?: string }
  | { ok: false; cancelled?: boolean; error?: string };

function buildAuthHtml(webConfig: FirebaseWebConfig): string {
  const safeConfigJson = JSON.stringify(webConfig).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <title>Вход через Google — Bunker P2P</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: #121214;
      color: #f2f3f5;
      font-family: 'Segoe UI', system-ui, sans-serif;
    }
    .card {
      width: min(420px, 92vw);
      padding: 28px;
      border-radius: 14px;
      background: #1a1a1e;
      border: 1px solid #2c2d33;
      text-align: center;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.55);
    }
    h1 { margin: 0 0 8px; font-size: 20px; }
    p { margin: 0 0 20px; color: #b5bac1; font-size: 14px; line-height: 1.5; }
    button {
      width: 100%;
      padding: 12px 16px;
      border-radius: 8px;
      border: 0;
      background: #5865f2;
      color: #fff;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
    }
    button:hover { background: #4752c4; }
    button:disabled { opacity: 0.6; cursor: wait; }
    .err {
      margin-top: 14px;
      padding: 10px 12px;
      border-radius: 8px;
      background: rgba(242, 63, 66, 0.14);
      border: 1px solid rgba(242, 63, 66, 0.35);
      color: #ff8e90;
      font-size: 13px;
      display: none;
    }
    .ok {
      margin-top: 14px;
      padding: 10px 12px;
      border-radius: 8px;
      background: rgba(35, 165, 90, 0.16);
      border: 1px solid rgba(35, 165, 90, 0.4);
      color: #6ee7a4;
      font-size: 13px;
      display: none;
    }
  </style>
  <script src="https://www.gstatic.com/firebasejs/11.1.0/firebase-app-compat.js"></script>
  <script src="https://www.gstatic.com/firebasejs/11.1.0/firebase-auth-compat.js"></script>
</head>
<body>
  <div class="card">
    <h1>Вход через Google</h1>
    <p id="subtitle">Нажмите кнопку ниже, чтобы авторизоваться в Bunker P2P через свой аккаунт Google.</p>
    <button id="loginBtn" type="button">Продолжить с Google</button>
    <div id="okBox" class="ok"></div>
    <div id="errBox" class="err"></div>
  </div>
  <script>
    const cfg = ${safeConfigJson};
    firebase.initializeApp(cfg);
    const btn = document.getElementById('loginBtn');
    const okBox = document.getElementById('okBox');
    const errBox = document.getElementById('errBox');
    const subtitle = document.getElementById('subtitle');

    function showError(msg) {
      errBox.textContent = msg;
      errBox.style.display = 'block';
    }

    async function doGoogleLogin() {
      btn.disabled = true;
      errBox.style.display = 'none';
      try {
        const provider = new firebase.auth.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const result = await firebase.auth().signInWithPopup(provider);
        const cred = result.credential;
        if (!cred || (!cred.idToken && !cred.accessToken)) {
          throw new Error('Google не вернул токен авторизации.');
        }
        await fetch('/callback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            idToken: cred.idToken || '',
            accessToken: cred.accessToken || ''
          })
        });
        btn.style.display = 'none';
        subtitle.textContent = 'Аккаунт успешно привязан к Bunker P2P.';
        okBox.textContent = 'Вход выполнен! Вы можете закрыть эту вкладку браузера.';
        okBox.style.display = 'block';
      } catch (err) {
        btn.disabled = false;
        const msg = err && err.code === 'auth/operation-not-allowed'
          ? 'В Firebase Console (Authentication -> Sign-in method) нужно включить провайдер Google.'
          : (err && err.message ? err.message : String(err));
        showError(msg);
      }
    }

    btn.addEventListener('click', doGoogleLogin);
  </script>
</body>
</html>`;
}

let activeAuthClose: (() => void) | null = null;

export function startGoogleOAuthFlow(
  getMainWindow: () => BrowserWindow | null,
  webConfig: FirebaseWebConfig,
): Promise<GoogleAuthResult> {
  if (activeAuthClose) {
    activeAuthClose();
    activeAuthClose = null;
  }

  return new Promise<GoogleAuthResult>((resolve) => {
    let settled = false;
    const finish = (res: GoogleAuthResult) => {
      if (settled) return;
      settled = true;
      activeAuthClose = null;
      clearTimeout(timeout);
      try {
        server.close();
      } catch {}
      const win = getMainWindow();
      if (win && !win.isDestroyed()) {
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
      }
      resolve(res);
    };

    const server = http.createServer((req, res) => {
      if (req.method === 'GET' && req.url?.startsWith('/auth')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(buildAuthHtml(webConfig));
        return;
      }

      if (req.method === 'POST' && req.url === '/callback') {
        let body = '';
        req.on('data', (chunk) => {
          body += String(chunk);
          if (body.length > 65_536) req.destroy();
        });
        req.on('end', () => {
          try {
            const parsed = JSON.parse(body) as { idToken?: string; accessToken?: string };
            if (!parsed.idToken && !parsed.accessToken) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ ok: false }));
              finish({ ok: false, error: 'Не получен токен Google.' });
              return;
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true }));
            finish({
              ok: true,
              idToken: parsed.idToken || undefined,
              accessToken: parsed.accessToken || undefined,
            });
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false }));
            finish({ ok: false, error: 'Ошибка обработки ответа Google.' });
          }
        });
        return;
      }

      res.writeHead(404);
      res.end('Not found');
    });

    const timeout = setTimeout(() => {
      finish({ ok: false, cancelled: true, error: 'Время ожидания входа через Google истекло.' });
    }, 180_000);

    activeAuthClose = () => {
      finish({ ok: false, cancelled: true });
    };

    server.on('error', (err) => {
      finish({ ok: false, error: err.message });
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        finish({ ok: false, error: 'Не удалось запустить локальный сервер авторизации.' });
        return;
      }
      const authUrl = `http://localhost:${addr.port}/auth`;
      void shell.openExternal(authUrl).catch((err) => {
        finish({ ok: false, error: err instanceof Error ? err.message : 'Не удалось открыть браузер.' });
      });
    });
  });
}
