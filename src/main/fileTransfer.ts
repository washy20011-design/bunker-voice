import { app, BrowserWindow, dialog, ipcMain, protocol, shell } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';

export const MAX_FILE_SIZE_BYTES = 1024 * 1024 * 1024; // 1 GiB
const MAX_READ_CHUNK_BYTES = 65_536;

type SendEntry = {
  filePath: string;
  name: string;
  size: number;
  mimeType: string;
};

type OpenRead = {
  handle: fs.promises.FileHandle;
  size: number;
};

type ActiveWrite = {
  stream: fs.WriteStream;
  tempPath: string;
  finalPath: string;
  allowOverwrite: boolean;
  expectedSize: number;
  bytesWritten: number;
};

const sendEntries = new Map<string, SendEntry>();
const openReads = new Map<string, OpenRead>();
const activeWrites = new Map<string, ActiveWrite>();
const completedFiles = new Map<string, string>();
const approvedDownloadDirs = new Set<string>();

export function getDefaultDownloadDir(): string {
  return join(app.getPath('downloads'), 'Bunker P2P');
}

function sanitizeFileName(raw: string): string {
  const cleaned = basename(raw)
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .trim();
  return cleaned || 'file';
}

function guessMimeType(fileName: string): string {
  const ext = extname(fileName).toLowerCase();
  const map: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.webm': 'video/webm',
    '.mp4': 'video/mp4',
    '.mov': 'video/quicktime',
    '.m4v': 'video/mp4',
    '.mkv': 'video/x-matroska',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.txt': 'text/plain',
    '.json': 'application/json',
    '.pdf': 'application/pdf',
    '.zip': 'application/zip',
    '.7z': 'application/x-7z-compressed',
    '.rar': 'application/vnd.rar',
  };
  return map[ext] ?? 'application/octet-stream';
}

function resolveUniqueFilePath(dir: string, fileName: string): string {
  const ext = extname(fileName);
  const stem = ext ? fileName.slice(0, -ext.length) : fileName;
  let candidate = join(dir, fileName);
  let counter = 1;
  while (fs.existsSync(candidate)) {
    candidate = join(dir, `${stem} (${counter})${ext}`);
    counter += 1;
  }
  return candidate;
}

async function registerSendFilePath(filePath: string): Promise<
  | { ok: true; file: { token: string; name: string; size: number; mimeType: string } }
  | { ok: false; error: string }
> {
  try {
    const stat = await fs.promises.stat(filePath);
    if (!stat.isFile()) {
      return { ok: false, error: 'Можно отправлять только файлы, не папки.' };
    }
    if (stat.size > MAX_FILE_SIZE_BYTES) {
      return { ok: false, error: 'Размер файла превышает лимит 1 ГБ.' };
    }
    const name = sanitizeFileName(filePath);
    const token = randomUUID();
    const mimeType = guessMimeType(name);
    sendEntries.set(token, { filePath, name, size: stat.size, mimeType });
    return { ok: true, file: { token, name, size: stat.size, mimeType } };
  } catch {
    return { ok: false, error: 'Не удалось прочитать выбранный файл.' };
  }
}

async function abortAndDeleteWrite(transferId: string): Promise<void> {
  const session = activeWrites.get(transferId);
  if (!session) return;
  activeWrites.delete(transferId);

  await new Promise<void>((resolveClose) => {
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        resolveClose();
      }
    };
    session.stream.once('close', finish);
    session.stream.destroy();
    setTimeout(finish, 400);
  });

  await fs.promises.unlink(session.tempPath).catch(() => undefined);
}

export function registerFileTransferIpc(
  isTrustedOrigin: (url: string | undefined | null) => boolean,
  getMainWindow: () => BrowserWindow | null,
): void {
  const assertTrusted = (event: Electron.IpcMainInvokeEvent) => {
    if (!isTrustedOrigin(event.senderFrame?.url)) {
      throw new Error('Untrusted origin');
    }
  };

  ipcMain.handle('bunker:get-default-download-dir', (event) => {
    assertTrusted(event);
    const dir = getDefaultDownloadDir();
    approvedDownloadDirs.add(resolve(dir));
    return dir;
  });

  ipcMain.handle('bunker:pick-download-dir', async (event) => {
    assertTrusted(event);
    const win = getMainWindow();
    const res = win
      ? await dialog.showOpenDialog(win, {
          title: 'Выберите папку для загрузок',
          properties: ['openDirectory', 'createDirectory'],
        })
      : await dialog.showOpenDialog({
          title: 'Выберите папку для загрузок',
          properties: ['openDirectory', 'createDirectory'],
        });
    if (res.canceled || res.filePaths.length === 0) return null;
    const picked = resolve(res.filePaths[0]);
    approvedDownloadDirs.add(picked);
    return picked;
  });

  ipcMain.handle('bunker:pick-send-files', async (event) => {
    assertTrusted(event);
    const win = getMainWindow();
    const res = win
      ? await dialog.showOpenDialog(win, {
          title: 'Выберите файлы для отправки (до 1 ГБ)',
          properties: ['openFile', 'multiSelections'],
        })
      : await dialog.showOpenDialog({
          title: 'Выберите файлы для отправки (до 1 ГБ)',
          properties: ['openFile', 'multiSelections'],
        });
    if (res.canceled) {
      return { files: [], rejected: [] as string[] };
    }
    const files: Array<{ token: string; name: string; size: number; mimeType: string }> = [];
    const rejected: string[] = [];
    for (const filePath of res.filePaths) {
      const result = await registerSendFilePath(filePath);
      if (result.ok) files.push(result.file);
      else rejected.push(`${basename(filePath)}: ${result.error}`);
    }
    return { files, rejected };
  });

  ipcMain.handle('bunker:register-send-file', async (event, filePath: unknown) => {
    assertTrusted(event);
    if (typeof filePath !== 'string' || !filePath.trim()) {
      return { ok: false, error: 'Не удалось определить путь к файлу.' };
    }
    return registerSendFilePath(filePath);
  });

  ipcMain.handle('bunker:open-read-stream', async (event, token: unknown) => {
    assertTrusted(event);
    if (typeof token !== 'string') throw new Error('Invalid file token');
    const entry = sendEntries.get(token);
    if (!entry) throw new Error('Файл больше недоступен для чтения.');
    const handle = await fs.promises.open(entry.filePath, 'r');
    const readId = randomUUID();
    openReads.set(readId, { handle, size: entry.size });
    return readId;
  });

  ipcMain.handle(
    'bunker:read-file-chunk',
    async (event, payload: { readId?: unknown; offset?: unknown; length?: unknown }) => {
      assertTrusted(event);
      if (!payload || typeof payload.readId !== 'string') {
        throw new Error('Invalid readId');
      }
      const entry = openReads.get(payload.readId);
      if (!entry) throw new Error('Read stream closed');
      const offset = typeof payload.offset === 'number' && payload.offset >= 0 ? payload.offset : 0;
      const requested =
        typeof payload.length === 'number' && payload.length > 0 ? payload.length : MAX_READ_CHUNK_BYTES;
      const length = Math.min(requested, MAX_READ_CHUNK_BYTES);
      const buffer = Buffer.allocUnsafe(length);
      const { bytesRead } = await entry.handle.read(buffer, 0, length, offset);
      return new Uint8Array(buffer.buffer, buffer.byteOffset, bytesRead);
    },
  );

  ipcMain.handle('bunker:close-read-stream', async (event, readId: unknown) => {
    assertTrusted(event);
    if (typeof readId !== 'string') return;
    const entry = openReads.get(readId);
    if (!entry) return;
    openReads.delete(readId);
    await entry.handle.close().catch(() => undefined);
  });

  ipcMain.handle(
    'bunker:open-write-stream',
    async (
      event,
      payload: {
        transferId?: unknown;
        fileName?: unknown;
        expectedSize?: unknown;
        saveAs?: unknown;
        customDir?: unknown;
      },
    ) => {
      assertTrusted(event);
      if (
        !payload ||
        typeof payload.transferId !== 'string' ||
        !payload.transferId.trim() ||
        typeof payload.fileName !== 'string' ||
        typeof payload.expectedSize !== 'number' ||
        payload.expectedSize < 0 ||
        payload.expectedSize > MAX_FILE_SIZE_BYTES
      ) {
        return { ok: false, error: 'Некорректные параметры принимаемого файла.' };
      }

      const defaultDir = resolve(getDefaultDownloadDir());
      approvedDownloadDirs.add(defaultDir);

      const safeName = sanitizeFileName(payload.fileName);
      const preferredDir =
        typeof payload.customDir === 'string' && approvedDownloadDirs.has(resolve(payload.customDir))
          ? resolve(payload.customDir)
          : defaultDir;

      let finalPath = '';
      if (payload.saveAs) {
        await fs.promises.mkdir(preferredDir, { recursive: true }).catch(() => undefined);
        const win = getMainWindow();
        const saveRes = win
          ? await dialog.showSaveDialog(win, {
              title: 'Сохранить полученный файл как',
              defaultPath: join(preferredDir, safeName),
            })
          : await dialog.showSaveDialog({
              title: 'Сохранить полученный файл как',
              defaultPath: join(preferredDir, safeName),
            });
        if (saveRes.canceled || !saveRes.filePath) {
          return { ok: false, cancelled: true };
        }
        finalPath = saveRes.filePath;
      } else {
        await fs.promises.mkdir(preferredDir, { recursive: true });
        finalPath = resolveUniqueFilePath(preferredDir, safeName);
      }

      const tempPath = `${finalPath}.bunkerpart-${payload.transferId.slice(0, 8)}`;
      const stream = fs.createWriteStream(tempPath);

      try {
        await new Promise<void>((resolveOpen, rejectOpen) => {
          stream.once('open', () => resolveOpen());
          stream.once('error', (err) => rejectOpen(err));
        });
      } catch (err) {
        stream.destroy();
        await fs.promises.unlink(tempPath).catch(() => undefined);
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Не удалось создать файл на диске.',
        };
      }

      activeWrites.set(payload.transferId, {
        stream,
        tempPath,
        finalPath,
        allowOverwrite: Boolean(payload.saveAs),
        expectedSize: payload.expectedSize,
        bytesWritten: 0,
      });

      return { ok: true, fileName: basename(finalPath) };
    },
  );

  ipcMain.handle(
    'bunker:write-file-chunk',
    async (event, payload: { transferId?: unknown; chunk?: unknown }) => {
      assertTrusted(event);
      if (!payload || typeof payload.transferId !== 'string' || !ArrayBuffer.isView(payload.chunk)) {
        throw new Error('Invalid chunk payload');
      }
      const session = activeWrites.get(payload.transferId);
      if (!session) {
        throw new Error('Поток записи уже закрыт.');
      }
      const nextTotal = session.bytesWritten + payload.chunk.byteLength;
      if (nextTotal > session.expectedSize) {
        await abortAndDeleteWrite(payload.transferId);
        throw new Error('Получено больше байт, чем заявленный размер файла.');
      }

      const buf = Buffer.from(payload.chunk.buffer, payload.chunk.byteOffset, payload.chunk.byteLength);
      const canContinue = session.stream.write(buf);
      session.bytesWritten = nextTotal;

      if (!canContinue) {
        await new Promise<void>((resolveDrain, rejectDrain) => {
          const onDrain = () => {
            cleanup();
            resolveDrain();
          };
          const onError = (err: Error) => {
            cleanup();
            rejectDrain(err);
          };
          const cleanup = () => {
            session.stream.off('drain', onDrain);
            session.stream.off('error', onError);
          };
          session.stream.once('drain', onDrain);
          session.stream.once('error', onError);
        });
      }
      return session.bytesWritten;
    },
  );

  ipcMain.handle('bunker:finish-write-stream', async (event, transferId: unknown) => {
    assertTrusted(event);
    if (typeof transferId !== 'string') {
      return { ok: false, error: 'Некорректный ID передачи.' };
    }
    const session = activeWrites.get(transferId);
    if (!session) {
      return { ok: false, error: 'Сессия записи не найдена.' };
    }
    activeWrites.delete(transferId);

    try {
      await new Promise<void>((resolveFinish, rejectFinish) => {
        session.stream.once('finish', () => resolveFinish());
        session.stream.once('error', (err) => rejectFinish(err));
        session.stream.end();
      });

      if (session.bytesWritten !== session.expectedSize) {
        await fs.promises.unlink(session.tempPath).catch(() => undefined);
        return { ok: false, error: 'Файл получен не полностью.' };
      }

      const targetDir = resolve(session.finalPath, '..');
      const finalDest =
        !session.allowOverwrite && fs.existsSync(session.finalPath)
          ? resolveUniqueFilePath(targetDir, basename(session.finalPath))
          : session.finalPath;

      await fs.promises.rename(session.tempPath, finalDest);
      completedFiles.set(transferId, finalDest);
      return {
        ok: true,
        fileName: basename(finalDest),
        fileUrl: `bunker-media://received/${encodeURIComponent(transferId)}`,
      };
    } catch (err) {
      await fs.promises.unlink(session.tempPath).catch(() => undefined);
      return { ok: false, error: err instanceof Error ? err.message : 'Ошибка сохранения файла.' };
    }
  });

  ipcMain.handle('bunker:abort-write-stream', async (event, transferId: unknown) => {
    assertTrusted(event);
    if (typeof transferId !== 'string') return;
    await abortAndDeleteWrite(transferId);
  });

  ipcMain.handle('bunker:open-received-file', async (event, transferId: unknown) => {
    assertTrusted(event);
    if (typeof transferId !== 'string') return false;
    const filePath = completedFiles.get(transferId);
    if (!filePath || !fs.existsSync(filePath)) return false;
    const errMsg = await shell.openPath(filePath);
    return errMsg === '';
  });

  ipcMain.handle('bunker:show-received-file', (event, transferId: unknown) => {
    assertTrusted(event);
    if (typeof transferId !== 'string') return false;
    const filePath = completedFiles.get(transferId);
    if (!filePath || !fs.existsSync(filePath)) return false;
    shell.showItemInFolder(filePath);
    return true;
  });
}

export function registerMediaProtocol(): void {
  protocol.handle('bunker-media', async (request) => {
    try {
      const parsed = new URL(request.url);
      const id = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
      let filePath = '';
      if (parsed.hostname === 'received') {
        filePath = completedFiles.get(id) ?? '';
      } else if (parsed.hostname === 'sent') {
        filePath = sendEntries.get(id)?.filePath ?? '';
      } else {
        return new Response('Not found', { status: 404 });
      }
      if (!filePath || !fs.existsSync(filePath)) {
        return new Response('Not found', { status: 404 });
      }
      const stat = await fs.promises.stat(filePath);
      const mime = guessMimeType(filePath);
      const rangeHeader = request.headers.get('range');

      if (rangeHeader) {
        const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
        if (match) {
          const start = match[1] ? Number(match[1]) : 0;
          const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
          if (start >= 0 && start <= end && end < stat.size) {
            const nodeStream = fs.createReadStream(filePath, { start, end });
            const webStream = Readable.toWeb(nodeStream) as ReadableStream;
            return new Response(webStream, {
              status: 206,
              headers: {
                'Content-Type': mime,
                'Content-Range': `bytes ${start}-${end}/${stat.size}`,
                'Content-Length': String(end - start + 1),
                'Accept-Ranges': 'bytes',
              },
            });
          }
        }
      }

      const nodeStream = fs.createReadStream(filePath);
      const webStream = Readable.toWeb(nodeStream) as ReadableStream;
      return new Response(webStream, {
        status: 200,
        headers: {
          'Content-Type': mime,
          'Content-Length': String(stat.size),
          'Accept-Ranges': 'bytes',
        },
      });
    } catch {
      return new Response('Internal error', { status: 500 });
    }
  });
}

export async function cleanupAllFileStreams(): Promise<void> {
  const readIds = [...openReads.keys()];
  for (const id of readIds) {
    const entry = openReads.get(id);
    openReads.delete(id);
    await entry?.handle.close().catch(() => undefined);
  }
  const writeIds = [...activeWrites.keys()];
  await Promise.allSettled(writeIds.map((id) => abortAndDeleteWrite(id)));
}
