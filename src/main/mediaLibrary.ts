import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { basename, extname, join } from 'node:path';

export interface StoredStickerMeta {
  id: string;
  name: string;
  mimeType: string;
  fileName: string;
  createdAt: number;
}

export interface StoredStickerItem {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
  createdAt: number;
}

export interface SoundAssetItem {
  id: string;
  name: string;
  mimeType: string;
  dataBase64: string;
  source: 'builtin-file' | 'user';
}

const SOUND_EXT_TO_MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
};

const STICKER_MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

export function getStickersDir(): string {
  return join(app.getPath('userData'), 'stickers');
}

export function getUserSoundsDir(): string {
  return join(app.getPath('userData'), 'sounds');
}

export function getBundledSoundsDir(): string {
  if (app.isPackaged) {
    return join(process.resourcesPath, 'assets', 'sounds');
  }
  return join(__dirname, '../assets/sounds');
}

function sanitizeBaseName(raw: string): string {
  return (
    raw
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .trim()
      .slice(0, 48) || 'item'
  );
}

async function readStickerIndex(): Promise<StoredStickerMeta[]> {
  const dir = getStickersDir();
  const indexPath = join(dir, 'index.json');
  try {
    const raw = await fs.promises.readFile(indexPath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredStickerMeta[]) : [];
  } catch {
    return [];
  }
}

async function writeStickerIndex(list: StoredStickerMeta[]): Promise<void> {
  const dir = getStickersDir();
  await fs.promises.mkdir(dir, { recursive: true });
  await fs.promises.writeFile(join(dir, 'index.json'), JSON.stringify(list, null, 2), 'utf8');
}

async function scanSoundsFolder(
  dir: string,
  source: 'builtin-file' | 'user',
): Promise<SoundAssetItem[]> {
  const results: SoundAssetItem[] = [];
  let entries: fs.Dirent[] = [];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return results;
  }

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const ext = extname(entry.name).toLowerCase();
    const mimeType = SOUND_EXT_TO_MIME[ext];
    if (!mimeType) continue;
    const fullPath = join(dir, entry.name);
    try {
      const stat = await fs.promises.stat(fullPath);
      if (stat.size <= 0 || stat.size > 10 * 1024 * 1024) continue;
      const buf = await fs.promises.readFile(fullPath);
      const stem = entry.name.slice(0, -ext.length);
      results.push({
        id: source === 'builtin-file' ? stem.toLowerCase() : `user:${entry.name}`,
        name: stem,
        mimeType,
        dataBase64: buf.toString('base64'),
        source,
      });
    } catch {
      // Ignore unreadable sound file
    }
  }
  return results;
}

export function registerMediaLibraryIpc(
  isTrustedOrigin: (url: string | undefined | null) => boolean,
  getMainWindow: () => BrowserWindow | null,
): void {
  const assertTrusted = (event: Electron.IpcMainInvokeEvent) => {
    if (!isTrustedOrigin(event.senderFrame?.url)) {
      throw new Error('Untrusted origin');
    }
  };

  ipcMain.handle('bunker:list-stickers', async (event): Promise<StoredStickerItem[]> => {
    assertTrusted(event);
    const dir = getStickersDir();
    await fs.promises.mkdir(dir, { recursive: true });
    const metas = await readStickerIndex();
    const out: StoredStickerItem[] = [];
    for (const meta of metas) {
      try {
        const buf = await fs.promises.readFile(join(dir, meta.fileName));
        out.push({
          id: meta.id,
          name: meta.name,
          mimeType: meta.mimeType,
          dataUrl: `data:${meta.mimeType};base64,${buf.toString('base64')}`,
          createdAt: meta.createdAt,
        });
      } catch {
        // Ignore missing sticker file
      }
    }
    return out;
  });

  ipcMain.handle(
    'bunker:save-sticker',
    async (
      event,
      payload: { id?: unknown; name?: unknown; mimeType?: unknown; dataBase64?: unknown },
    ): Promise<StoredStickerItem> => {
      assertTrusted(event);
      if (
        !payload ||
        typeof payload.name !== 'string' ||
        typeof payload.mimeType !== 'string' ||
        typeof payload.dataBase64 !== 'string'
      ) {
        throw new Error('Invalid sticker payload');
      }
      const id = typeof payload.id === 'string' && payload.id.trim() ? payload.id.trim() : randomUUID();
      const safeName = sanitizeBaseName(payload.name);
      const mimeType = STICKER_MIME_TO_EXT[payload.mimeType] ? payload.mimeType : 'image/png';
      const ext = STICKER_MIME_TO_EXT[mimeType] ?? '.png';
      const fileName = `${sanitizeBaseName(id)}${ext}`;
      const buf = Buffer.from(payload.dataBase64, 'base64');
      if (buf.byteLength === 0 || buf.byteLength > 8 * 1024 * 1024) {
        throw new Error('Размер стикера должен быть до 8 МБ.');
      }

      const dir = getStickersDir();
      await fs.promises.mkdir(dir, { recursive: true });
      await fs.promises.writeFile(join(dir, fileName), buf);

      const createdAt = Date.now();
      const metas = (await readStickerIndex()).filter((m) => m.id !== id);
      metas.unshift({ id, name: safeName, mimeType, fileName, createdAt });
      await writeStickerIndex(metas);

      return {
        id,
        name: safeName,
        mimeType,
        dataUrl: `data:${mimeType};base64,${buf.toString('base64')}`,
        createdAt,
      };
    },
  );

  ipcMain.handle('bunker:delete-sticker', async (event, id: unknown): Promise<boolean> => {
    assertTrusted(event);
    if (typeof id !== 'string' || !id.trim()) return false;
    const dir = getStickersDir();
    const metas = await readStickerIndex();
    const target = metas.find((m) => m.id === id);
    const next = metas.filter((m) => m.id !== id);
    await writeStickerIndex(next);
    if (target) {
      await fs.promises.unlink(join(dir, target.fileName)).catch(() => undefined);
    }
    return true;
  });

  ipcMain.handle('bunker:list-soundboard-assets', async (event) => {
    assertTrusted(event);
    const userDir = getUserSoundsDir();
    const bundledDir = getBundledSoundsDir();
    await fs.promises.mkdir(userDir, { recursive: true }).catch(() => undefined);
    const [bundled, user] = await Promise.all([
      scanSoundsFolder(bundledDir, 'builtin-file'),
      scanSoundsFolder(userDir, 'user'),
    ]);
    return {
      userDir,
      bundledDir,
      sounds: [...bundled, ...user],
    };
  });

  ipcMain.handle('bunker:pick-sound-file', async (event): Promise<SoundAssetItem | null> => {
    assertTrusted(event);
    const win = getMainWindow();
    const res = win
      ? await dialog.showOpenDialog(win, {
          title: 'Добавить звук в Soundboard',
          filters: [{ name: 'Аудио (.mp3, .wav, .ogg)', extensions: ['mp3', 'wav', 'ogg'] }],
          properties: ['openFile'],
        })
      : await dialog.showOpenDialog({
          title: 'Добавить звук в Soundboard',
          filters: [{ name: 'Аудио (.mp3, .wav, .ogg)', extensions: ['mp3', 'wav', 'ogg'] }],
          properties: ['openFile'],
        });
    if (res.canceled || res.filePaths.length === 0) return null;
    const srcPath = res.filePaths[0];
    const ext = extname(srcPath).toLowerCase();
    const mimeType = SOUND_EXT_TO_MIME[ext];
    if (!mimeType) {
      throw new Error('Поддерживаются только файлы .mp3, .wav и .ogg');
    }
    const stat = await fs.promises.stat(srcPath);
    if (stat.size > 10 * 1024 * 1024) {
      throw new Error('Размер звука не должен превышать 10 МБ');
    }
    const userDir = getUserSoundsDir();
    await fs.promises.mkdir(userDir, { recursive: true });
    const rawName = sanitizeBaseName(basename(srcPath, ext));
    const destName = `${rawName}-${Date.now().toString(36)}${ext}`;
    const destPath = join(userDir, destName);
    const buf = await fs.promises.readFile(srcPath);
    await fs.promises.writeFile(destPath, buf);

    return {
      id: `user:${destName}`,
      name: rawName,
      mimeType,
      dataBase64: buf.toString('base64'),
      source: 'user',
    };
  });

  ipcMain.handle('bunker:open-sounds-dir', async (event): Promise<string> => {
    assertTrusted(event);
    const dir = getUserSoundsDir();
    await fs.promises.mkdir(dir, { recursive: true });
    await shell.openPath(dir);
    return dir;
  });
}
