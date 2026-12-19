import {
  app,
  BrowserWindow,
  desktopCapturer,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  protocol,
  session,
  Tray,
} from 'electron';
import { join } from 'node:path';
import fs from 'node:fs';
import { cleanupAllFileStreams, registerFileTransferIpc, registerMediaProtocol } from './fileTransfer';
import { registerMediaLibraryIpc } from './mediaLibrary';
import { startGoogleOAuthFlow } from './googleAuth';
import { checkForUpdates, startAutoUpdateLoop } from './updater';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'bunker-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

const development = !app.isPackaged;
const devOrigin = 'http://127.0.0.1:5173';
const isSmokeTest = process.argv.includes('--smoke-test');

// Aggressive Chromium low-memory flags (safe for WebRTC voice/video)
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=160 --expose-gc');
app.commandLine.appendSwitch(
  'disable-features',
  'SpareRendererForSitePerProcess,BackForwardCache,CalculateNativeWinOcclusion',
);
app.commandLine.appendSwitch('renderer-process-limit', '1');
app.commandLine.appendSwitch('disk-cache-size', '16777216');
app.commandLine.appendSwitch('media-cache-size', '8388608');

function trimProcessMemory(): void {
  try {
    void session.defaultSession.clearCache().catch(() => undefined);
    void session.defaultSession.clearHostResolverCache().catch(() => undefined);
    const maybeGc = (global as unknown as { gc?: () => void }).gc;
    if (typeof maybeGc === 'function') maybeGc();
  } catch {
    // Ignore memory trim errors
  }
}

type DisplaySelection = {
  sourceId: string;
  shareAudio: boolean;
  expiresAt: number;
};

type TrayState = {
  mic: boolean;
  gameMode: boolean;
  minimizeToTray: boolean;
};

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let pendingDisplaySelection: DisplaySelection | null = null;
let currentMuteShortcut: string | null = null;
let isQuitting = false;
const trayState: TrayState = {
  mic: true,
  gameMode: false,
  minimizeToTray: true,
};

function isTrustedOrigin(urlString: string | undefined | null): boolean {
  if (!urlString) return false;
  try {
    const parsed = new URL(urlString);
    return development ? parsed.origin === devOrigin : parsed.protocol === 'file:';
  } catch {
    return false;
  }
}

function loadAppIcon() {
  const iconPath = join(__dirname, '../build/icon.png');
  return nativeImage.createFromPath(iconPath);
}

function showAndFocusMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function rebuildTrayMenu(): void {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    {
      label: 'Открыть окно',
      click: () => showAndFocusMainWindow(),
    },
    {
      label: trayState.mic ? 'Микрофон: Вкл (Выключить)' : 'Микрофон: Выкл (Включить)',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('bunker:toggle-mute');
        }
      },
    },
    {
      label: 'Игровой режим',
      type: 'checkbox',
      checked: trayState.gameMode,
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('bunker:toggle-game-mode');
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Выход',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function createTray(): void {
  if (tray) return;
  const icon = loadAppIcon();
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
  tray.setToolTip('Bunker Voice');
  tray.on('click', () => showAndFocusMainWindow());
  tray.on('double-click', () => showAndFocusMainWindow());
  rebuildTrayMenu();
}

function registerMuteShortcut(accelerator: string): { ok: boolean; error?: string } {
  if (currentMuteShortcut) {
    globalShortcut.unregister(currentMuteShortcut);
    currentMuteShortcut = null;
  }

  const clean = accelerator.trim();
  if (!clean) {
    return { ok: true };
  }

  try {
    const ok = globalShortcut.register(clean, () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('bunker:toggle-mute');
      }
    });
    if (!ok) {
      return {
        ok: false,
        error: 'Комбинация уже занята другим приложением или не поддерживается ОС.',
      };
    }
    currentMuteShortcut = clean;
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Некорректная комбинация клавиш для глобального хоткея.',
    };
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('bunker:get-screen-sources', async (event) => {
    if (!isTrustedOrigin(event.senderFrame?.url)) {
      throw new Error('Untrusted origin');
    }
    const sources = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 320, height: 180 },
      fetchWindowIcons: true,
    });
    return sources.map((source) => ({
      id: source.id,
      name: source.name,
      kind: source.id.startsWith('screen:') ? 'screen' : 'window',
      thumbnailDataUrl: source.thumbnail.toDataURL(),
      appIconDataUrl: source.appIcon && !source.appIcon.isEmpty() ? source.appIcon.toDataURL() : null,
    }));
  });

  ipcMain.handle(
    'bunker:select-display-source',
    (event, payload: { sourceId?: unknown; shareAudio?: unknown }) => {
      if (!isTrustedOrigin(event.senderFrame?.url)) {
        throw new Error('Untrusted origin');
      }
      if (!payload || typeof payload.sourceId !== 'string' || !payload.sourceId.trim() || payload.sourceId.length > 128) {
        throw new Error('Invalid display source ID');
      }
      pendingDisplaySelection = {
        sourceId: payload.sourceId,
        shareAudio: Boolean(payload.shareAudio),
        expiresAt: Date.now() + 15_000,
      };
      return true;
    },
  );

  ipcMain.handle('bunker:set-mute-shortcut', (event, accelerator: unknown) => {
    if (!isTrustedOrigin(event.senderFrame?.url)) {
      throw new Error('Untrusted origin');
    }
    if (typeof accelerator !== 'string' || accelerator.length > 64) {
      return { ok: false, error: 'Некорректный формат хоткея.' };
    }
    return registerMuteShortcut(accelerator);
  });

  ipcMain.handle('bunker:sign-in-google', async (event, config: unknown) => {
    if (!isTrustedOrigin(event.senderFrame?.url)) {
      throw new Error('Untrusted origin');
    }
    const c = config as Record<string, unknown> | null;
    if (
      !c ||
      typeof c.apiKey !== 'string' ||
      typeof c.authDomain !== 'string' ||
      typeof c.projectId !== 'string' ||
      typeof c.appId !== 'string'
    ) {
      return { ok: false, error: 'Некорректная конфигурация Firebase.' };
    }
    return startGoogleOAuthFlow(() => mainWindow, {
      apiKey: c.apiKey,
      authDomain: c.authDomain,
      projectId: c.projectId,
      appId: c.appId,
    });
  });

  ipcMain.on('bunker:sync-tray-state', (event, payload: Partial<TrayState>) => {
    if (!isTrustedOrigin(event.senderFrame?.url)) return;
    if (!payload || typeof payload !== 'object') return;
    const prevGameMode = trayState.gameMode;
    if (typeof payload.mic === 'boolean') trayState.mic = payload.mic;
    if (typeof payload.gameMode === 'boolean') trayState.gameMode = payload.gameMode;
    if (typeof payload.minimizeToTray === 'boolean') trayState.minimizeToTray = payload.minimizeToTray;
    rebuildTrayMenu();
    if (!prevGameMode && trayState.gameMode) {
      trimProcessMemory();
    }
  });

  ipcMain.on('bunker:trim-memory', (event) => {
    if (!isTrustedOrigin(event.senderFrame?.url)) return;
    trimProcessMemory();
  });

  ipcMain.on('bunker:window-minimize', (event) => {
    if (!isTrustedOrigin(event.senderFrame?.url)) return;
    mainWindow?.minimize();
  });

  ipcMain.on('bunker:window-toggle-maximize', (event) => {
    if (!isTrustedOrigin(event.senderFrame?.url)) return;
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });

  ipcMain.on('bunker:window-close', (event) => {
    if (!isTrustedOrigin(event.senderFrame?.url)) return;
    mainWindow?.close();
  });

  ipcMain.handle('bunker:window-is-maximized', (event) => {
    if (!isTrustedOrigin(event.senderFrame?.url)) return false;
    return mainWindow?.isMaximized() ?? false;
  });
}

function createWindow(): void {
  const icon = loadAppIcon();
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#121214',
    frame: false,
    icon: icon.isEmpty() ? undefined : icon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow = window;

  window.on('maximize', () => {
    if (!window.isDestroyed()) window.webContents.send('bunker:maximized-change', true);
  });
  window.on('unmaximize', () => {
    if (!window.isDestroyed()) window.webContents.send('bunker:maximized-change', false);
  });

  window.on('close', (event) => {
    if (!isQuitting && trayState.minimizeToTray && !isSmokeTest) {
      event.preventDefault();
      window.hide();
      window.webContents.setBackgroundThrottling(true);
      trimProcessMemory();
    }
  });

  window.on('minimize', () => {
    if (!window.isDestroyed()) {
      window.webContents.setBackgroundThrottling(true);
      window.webContents.send('bunker:trim-memory-request');
    }
    trimProcessMemory();
  });

  window.on('hide', () => {
    if (!window.isDestroyed()) {
      window.webContents.setBackgroundThrottling(true);
      window.webContents.send('bunker:trim-memory-request');
    }
    trimProcessMemory();
  });

  window.on('closed', () => {
    if (mainWindow === window) {
      mainWindow = null;
    }
  });

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isTrustedOrigin(targetUrl)) {
      event.preventDefault();
    }
  });

  window.webContents.on('did-fail-load', (_e, code, desc, url) => {
    const msg = `did-fail-load (${code}): ${desc} [${url}]`;
    try {
      fs.appendFileSync(join(app.getPath('userData'), 'startup.log'), `[${new Date().toISOString()}] ${msg}\n`);
    } catch {}
    if (!isSmokeTest && !window.isDestroyed()) {
      void window.loadURL(
        `data:text/html;charset=utf-8,${encodeURIComponent(
          `<body style="margin:0;background:#121214;color:#f2f3f5;font-family:Segoe UI,sans-serif;display:grid;place-items:center;height:100vh"><div style="max-width:520px;padding:24px;background:#1a1b1e;border:1px solid #3c3f46;border-radius:12px"><h2 style="margin:0 0 8px;color:#ff8e90">Не удалось загрузить интерфейс</h2><p style="color:#b5bac1">${msg}</p></div></body>`,
        )}`,
      );
    }
  });

  window.webContents.on('render-process-gone', (_e, details) => {
    try {
      fs.appendFileSync(
        join(app.getPath('userData'), 'startup.log'),
        `[${new Date().toISOString()}] render-process-gone: ${details.reason} (${details.exitCode})\n`,
      );
    } catch {}
  });

  if (development) {
    window.webContents.on('before-input-event', (_event, input) => {
      if (input.type === 'keyDown' && input.key === 'F12') {
        window.webContents.toggleDevTools();
      }
    });
    void window.loadURL(devOrigin);
    if (process.env.BUNKER_DEVTOOLS === '1') {
      window.webContents.openDevTools({ mode: 'detach' });
    }
  } else {
    void window.loadFile(join(__dirname, '../dist/index.html'));
  }

  if (isSmokeTest) {
    const errors: string[] = [];
    window.webContents.on('console-message', (_e, level, message) => {
      if (level >= 3) errors.push(`console-error: ${message}`);
    });
    window.webContents.on('did-fail-load', (_e, code, desc) => {
      errors.push(`did-fail-load: ${code} ${desc}`);
    });
    window.webContents.once('did-finish-load', () => {
      setTimeout(() => {
        void window.webContents
          .executeJavaScript(
            `(async () => {
              const shell = document.querySelector('.app-shell');
              const sidebar = document.querySelector('.sidebar');
              const panel = document.querySelector('.main-panel');
              const rect = shell?.getBoundingClientRect();
              const sources = window.bunker?.getScreenSources ? await window.bunker.getScreenSources() : [];
              const shortcutRes = window.bunker?.setMuteShortcut ? await window.bunker.setMuteShortcut('') : { ok: false };
              const dlDir = window.bunker?.getDefaultDownloadDir ? await window.bunker.getDefaultDownloadDir() : '';
              return {
                hasShell: Boolean(shell),
                hasSidebar: Boolean(sidebar),
                hasPanel: Boolean(panel),
                hasBridge:
                  typeof window.bunker === 'object' &&
                  typeof window.bunker?.version === 'string' && window.bunker.version.length > 0 &&
                  typeof window.bunker?.signInWithGoogle === 'function' &&
                  typeof window.bunker?.minimizeWindow === 'function' &&
                  typeof window.bunker?.getScreenSources === 'function' &&
                  typeof window.bunker?.selectDisplaySource === 'function' &&
                  typeof window.bunker?.setMuteShortcut === 'function' &&
                  typeof window.bunker?.onToggleMute === 'function' &&
                  typeof window.bunker?.syncTrayState === 'function' &&
                  typeof window.bunker?.onToggleGameMode === 'function' &&
                  typeof window.bunker?.openReadStream === 'function' &&
                  typeof window.bunker?.readFileChunk === 'function' &&
                  typeof window.bunker?.openWriteStream === 'function' &&
                  typeof window.bunker?.writeFileChunk === 'function' &&
                  typeof window.bunker?.finishWriteStream === 'function' &&
                  typeof window.bunker?.abortWriteStream === 'function',
                shortcutOk: Boolean(shortcutRes?.ok),
                hasDownloadDir: typeof dlDir === 'string' && dlDir.length > 0,
                screenSourceCount: Array.isArray(sources) ? sources.length : 0,
                hasContent: document.body.innerText.includes('Игровая'),
                width: Math.round(rect?.width ?? 0),
                height: Math.round(rect?.height ?? 0),
              };
            })()`,
          )
          .then((result) => {
            const hasIcon = !loadAppIcon().isEmpty();
            const hasTray = Boolean(tray);
            const payload = { ...result, hasIcon, hasTray, errors };
            console.log('SMOKE_RESULT', JSON.stringify(payload));
            try {
              fs.writeFileSync(join(app.getPath('userData'), 'smoke-result.json'), JSON.stringify(payload, null, 2));
            } catch {}
            tray?.destroy();
            tray = null;
            const ok =
              result.hasShell &&
              result.hasSidebar &&
              result.hasPanel &&
              result.hasBridge &&
              result.shortcutOk &&
              result.hasDownloadDir &&
              result.screenSourceCount > 0 &&
              result.hasContent &&
              result.width > 0 &&
              result.height > 0 &&
              hasIcon &&
              hasTray &&
              errors.length === 0;
            app.exit(ok ? 0 : 1);
          })
          .catch((err) => {
            console.error('SMOKE_FAIL', err);
            tray?.destroy();
            tray = null;
            app.exit(1);
          });
      }, 600);
    });
  }
}

if (!isSmokeTest) {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
  } else {
    app.on('second-instance', () => {
      showAndFocusMainWindow();
    });
  }
}

app.whenReady().then(() => {
  registerMediaProtocol();
  registerIpcHandlers();
  registerFileTransferIpc(isTrustedOrigin, () => mainWindow);
  registerMediaLibraryIpc(isTrustedOrigin, () => mainWindow);
  createTray();

  session.defaultSession.setPermissionRequestHandler((contents, permission, callback) => {
    callback(isTrustedOrigin(contents.getURL()) && ['media', 'display-capture'].includes(permission));
  });

  session.defaultSession.setPermissionCheckHandler((contents, permission) => {
    return isTrustedOrigin(contents?.getURL()) && ['media', 'display-capture'].includes(permission);
  });

  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    const originUrl = request.frame?.url || request.securityOrigin;
    const isFileTrusted = !development && request.securityOrigin === 'file://';
    if (!isTrustedOrigin(originUrl) && !isFileTrusted) {
      callback({});
      return;
    }

    const selection =
      pendingDisplaySelection && pendingDisplaySelection.expiresAt >= Date.now()
        ? pendingDisplaySelection
        : null;
    pendingDisplaySelection = null;

    void desktopCapturer
      .getSources({ types: ['screen', 'window'], thumbnailSize: { width: 1, height: 1 } })
      .then((sources) => {
        const matched = (selection ? sources.find((s) => s.id === selection.sourceId) : undefined) ?? sources[0];
        if (!matched) {
          callback({});
          return;
        }
        const streams: Electron.Streams = { video: matched };
        if (request.audioRequested && (selection?.shareAudio ?? false) && process.platform === 'win32') {
          streams.audio = 'loopback';
        }
        callback(streams);
      })
      .catch(() => callback({}));
  });

  ipcMain.handle('bunker:check-updates', async () => {
    return checkForUpdates(mainWindow, false);
  });

  createWindow();
  startAutoUpdateLoop(() => mainWindow);
  app.on('activate', () => {
    showAndFocusMainWindow();
  });
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  tray?.destroy();
  tray = null;
  void cleanupAllFileStreams();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && (!trayState.minimizeToTray || isQuitting)) {
    app.quit();
  }
});
