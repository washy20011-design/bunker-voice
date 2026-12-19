import { app, dialog, type BrowserWindow } from 'electron';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const DEFAULT_MANIFEST_URL =
  'https://github.com/washy20011-design/bunker-voice/releases/latest/download/latest.json';

type UpdateManifest = {
  version: string;
  url: string;
  notes?: string;
};

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

function getManifestUrl(): string {
  try {
    const cfgPath = path.join(app.getPath('userData'), 'updater.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { manifestUrl?: string };
      if (parsed.manifestUrl && /^https?:\/\//i.test(parsed.manifestUrl)) {
        return parsed.manifestUrl;
      }
    }
  } catch {
    // ignore malformed local updater config
  }
  return DEFAULT_MANIFEST_URL;
}

function fetchJson(url: string, redirects = 0): Promise<UpdateManifest | null> {
  if (redirects > 5) return Promise.resolve(null);
  return new Promise((resolve) => {
    const client = url.startsWith('https://') ? https : http;
    const req = client.get(url, { timeout: 10000 }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        resolve(fetchJson(res.headers.location, redirects + 1));
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        resolve(null);
        return;
      }
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        raw += chunk;
      });
      res.on('end', () => {
        try {
          const data = JSON.parse(raw) as Partial<UpdateManifest>;
          if (typeof data.version === 'string' && typeof data.url === 'string') {
            resolve({
              version: data.version.trim(),
              url: data.url.trim(),
              notes: typeof data.notes === 'string' ? data.notes.trim() : undefined,
            });
          } else {
            resolve(null);
          }
        } catch {
          resolve(null);
        }
      });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => {
      req.destroy();
      resolve(null);
    });
  });
}

function downloadFile(url: string, destPath: string, redirects = 0): Promise<boolean> {
  if (redirects > 5) return Promise.resolve(false);
  return new Promise((resolve) => {
    const client = url.startsWith('https://') ? https : http;
    const req = client.get(url, { timeout: 120000 }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        resolve(downloadFile(res.headers.location, destPath, redirects + 1));
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        resolve(false);
        return;
      }
      const out = fs.createWriteStream(destPath);
      res.pipe(out);
      out.on('finish', () => {
        out.close(() => resolve(true));
      });
      out.on('error', () => {
        fs.rmSync(destPath, { force: true });
        resolve(false);
      });
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

let checking = false;

export async function checkForUpdates(
  mainWindow: BrowserWindow | null,
  silent = true,
): Promise<{ available: boolean; version?: string }> {
  if (checking) return { available: false };
  checking = true;
  try {
    const current = app.getVersion();
    const manifest = await fetchJson(getManifestUrl());
    if (!manifest) {
      if (!silent && mainWindow) {
        await dialog.showMessageBox(mainWindow, {
          type: 'info',
          title: 'Проверка обновлений',
          message: `У вас установлена версия ${current}.`,
          detail: 'Сервер обновлений сейчас недоступен или ещё не настроен.',
          buttons: ['ОК'],
        });
      }
      return { available: false };
    }

    if (compareSemver(manifest.version, current) <= 0) {
      if (!silent && mainWindow) {
        await dialog.showMessageBox(mainWindow, {
          type: 'info',
          title: 'Обновлений нет',
          message: `У вас уже последняя версия (${current}).`,
          buttons: ['ОК'],
        });
      }
      return { available: false };
    }

    const answer = mainWindow
      ? await dialog.showMessageBox(mainWindow, {
          type: 'question',
          title: 'Обновление Bunker Voice',
          message: `Доступна новая версия ${manifest.version}! Обновить приложение сейчас?`,
          detail: manifest.notes
            ? `${manifest.notes}\n\nТекущая версия: ${current}`
            : `Текущая версия: ${current}. После загрузки установщик запустится автоматически.`,
          buttons: ['Да', 'Нет'],
          defaultId: 0,
          cancelId: 1,
        })
      : await dialog.showMessageBox({
          type: 'question',
          title: 'Обновление Bunker Voice',
          message: `Доступна новая версия ${manifest.version}! Обновить приложение сейчас?`,
          buttons: ['Да', 'Нет'],
          defaultId: 0,
          cancelId: 1,
        });

    if (answer.response !== 0) {
      return { available: true, version: manifest.version };
    }

    const safeVer = manifest.version.replace(/[^0-9a-zA-Z._-]/g, '');
    const dest = path.join(os.tmpdir(), `BunkerVoice-Setup-${safeVer}.exe`);
    const ok = await downloadFile(manifest.url, dest);
    if (!ok) {
      if (mainWindow) {
        await dialog.showMessageBox(mainWindow, {
          type: 'error',
          title: 'Ошибка обновления',
          message: 'Не удалось скачать файл обновления.',
          buttons: ['ОК'],
        });
      }
      return { available: true, version: manifest.version };
    }

    spawn(dest, [], { detached: true, stdio: 'ignore' }).unref();
    app.quit();
    return { available: true, version: manifest.version };
  } finally {
    checking = false;
  }
}

export function startAutoUpdateLoop(getWindow: () => BrowserWindow | null): void {
  setTimeout(() => {
    void checkForUpdates(getWindow(), true);
  }, 5000);
  setInterval(() => {
    void checkForUpdates(getWindow(), true);
  }, 30 * 60 * 1000);
}
