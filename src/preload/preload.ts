import { contextBridge, ipcRenderer, webFrame, webUtils } from 'electron';

export interface ScreenSource {
  id: string;
  name: string;
  kind: 'screen' | 'window';
  thumbnailDataUrl: string;
  appIconDataUrl: string | null;
}

export interface ShortcutResult {
  ok: boolean;
  error?: string;
}

export interface GoogleAuthResult {
  ok: boolean;
  idToken?: string;
  accessToken?: string;
  cancelled?: boolean;
  error?: string;
}

export interface SendFileHandle {
  token: string;
  name: string;
  size: number;
  mimeType: string;
}

export interface PickSendFilesResult {
  files: SendFileHandle[];
  rejected: string[];
}

export interface OpenWriteResult {
  ok: boolean;
  fileName?: string;
  fileUrl?: string;
  cancelled?: boolean;
  error?: string;
}

export interface TrayStatePayload {
  mic: boolean;
  gameMode: boolean;
  minimizeToTray: boolean;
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

export interface SoundboardAssetsResult {
  userDir: string;
  bundledDir: string;
  sounds: SoundAssetItem[];
}

export interface BunkerBridge {
  platform: string;
  version: string;
  minimizeWindow: () => void;
  toggleMaximizeWindow: () => void;
  closeWindow: () => void;
  isWindowMaximized: () => Promise<boolean>;
  onMaximizedChange: (listener: (maximized: boolean) => void) => () => void;
  signInWithGoogle: (config: { apiKey: string; authDomain: string; projectId: string; appId: string }) => Promise<GoogleAuthResult>;
  getScreenSources: () => Promise<ScreenSource[]>;
  selectDisplaySource: (sourceId: string, shareAudio: boolean) => Promise<boolean>;
  setMuteShortcut: (accelerator: string) => Promise<ShortcutResult>;
  onToggleMute: (listener: () => void) => () => void;
  syncTrayState: (state: TrayStatePayload) => void;
  trimMemory: () => void;
  checkForUpdates: () => Promise<{ available: boolean; version?: string }>;
  onTrimMemoryRequest: (listener: () => void) => () => void;
  onToggleGameMode: (listener: () => void) => () => void;
  getDefaultDownloadDir: () => Promise<string>;
  pickDownloadDir: () => Promise<string | null>;
  pickSendFiles: () => Promise<PickSendFilesResult>;
  registerSendFile: (file: File) => Promise<{ ok: true; file: SendFileHandle } | { ok: false; error: string }>;
  openReadStream: (token: string) => Promise<string>;
  readFileChunk: (readId: string, offset: number, length: number) => Promise<Uint8Array>;
  closeReadStream: (readId: string) => Promise<void>;
  openWriteStream: (params: {
    transferId: string;
    fileName: string;
    expectedSize: number;
    saveAs: boolean;
    customDir?: string;
  }) => Promise<OpenWriteResult>;
  writeFileChunk: (transferId: string, chunk: Uint8Array) => Promise<number>;
  finishWriteStream: (transferId: string) => Promise<OpenWriteResult>;
  abortWriteStream: (transferId: string) => Promise<void>;
  openReceivedFile: (transferId: string) => Promise<boolean>;
  showReceivedFile: (transferId: string) => Promise<boolean>;
  listStickers: () => Promise<StoredStickerItem[]>;
  saveSticker: (params: { id?: string; name: string; mimeType: string; dataBase64: string }) => Promise<StoredStickerItem>;
  deleteSticker: (id: string) => Promise<boolean>;
  listSoundboardAssets: () => Promise<SoundboardAssetsResult>;
  pickSoundFile: () => Promise<SoundAssetItem | null>;
  openSoundsDir: () => Promise<string>;
}

const api: BunkerBridge = {
  platform: process.platform,
  version: '0.11.3',
  minimizeWindow: () => ipcRenderer.send('bunker:window-minimize'),
  toggleMaximizeWindow: () => ipcRenderer.send('bunker:window-toggle-maximize'),
  closeWindow: () => ipcRenderer.send('bunker:window-close'),
  isWindowMaximized: () => ipcRenderer.invoke('bunker:window-is-maximized') as Promise<boolean>,
  onMaximizedChange: (listener: (maximized: boolean) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, val: boolean) => listener(Boolean(val));
    ipcRenderer.on('bunker:maximized-change', handler);
    return () => {
      ipcRenderer.removeListener('bunker:maximized-change', handler);
    };
  },
  signInWithGoogle: (config) => ipcRenderer.invoke('bunker:sign-in-google', config) as Promise<GoogleAuthResult>,
  getScreenSources: () => ipcRenderer.invoke('bunker:get-screen-sources') as Promise<ScreenSource[]>,
  selectDisplaySource: (sourceId: string, shareAudio: boolean) =>
    ipcRenderer.invoke('bunker:select-display-source', { sourceId, shareAudio }) as Promise<boolean>,
  setMuteShortcut: (accelerator: string) =>
    ipcRenderer.invoke('bunker:set-mute-shortcut', accelerator) as Promise<ShortcutResult>,
  onToggleMute: (listener: () => void) => {
    const handler = () => listener();
    ipcRenderer.on('bunker:toggle-mute', handler);
    return () => {
      ipcRenderer.removeListener('bunker:toggle-mute', handler);
    };
  },
  syncTrayState: (state: TrayStatePayload) => {
    ipcRenderer.send('bunker:sync-tray-state', state);
  },
  trimMemory: () => {
    try {
      webFrame.clearCache();
    } catch {
      // Ignore cache clear failure
    }
    ipcRenderer.send('bunker:trim-memory');
  },
  checkForUpdates: () => ipcRenderer.invoke('bunker:check-updates') as Promise<{ available: boolean; version?: string }>,
  onTrimMemoryRequest: (listener: () => void) => {
    const handler = () => {
      try {
        webFrame.clearCache();
      } catch {
        // Ignore cache clear failure
      }
      listener();
    };
    ipcRenderer.on('bunker:trim-memory-request', handler);
    return () => {
      ipcRenderer.removeListener('bunker:trim-memory-request', handler);
    };
  },
  onToggleGameMode: (listener: () => void) => {
    const handler = () => listener();
    ipcRenderer.on('bunker:toggle-game-mode', handler);
    return () => {
      ipcRenderer.removeListener('bunker:toggle-game-mode', handler);
    };
  },
  getDefaultDownloadDir: () => ipcRenderer.invoke('bunker:get-default-download-dir') as Promise<string>,
  pickDownloadDir: () => ipcRenderer.invoke('bunker:pick-download-dir') as Promise<string | null>,
  pickSendFiles: () => ipcRenderer.invoke('bunker:pick-send-files') as Promise<PickSendFilesResult>,
  registerSendFile: (file: File) => {
    let filePath = '';
    try {
      filePath = webUtils.getPathForFile(file);
    } catch {
      filePath = '';
    }
    return ipcRenderer.invoke('bunker:register-send-file', filePath) as Promise<
      { ok: true; file: SendFileHandle } | { ok: false; error: string }
    >;
  },
  openReadStream: (token: string) => ipcRenderer.invoke('bunker:open-read-stream', token) as Promise<string>,
  readFileChunk: (readId: string, offset: number, length: number) =>
    ipcRenderer.invoke('bunker:read-file-chunk', { readId, offset, length }) as Promise<Uint8Array>,
  closeReadStream: (readId: string) => ipcRenderer.invoke('bunker:close-read-stream', readId) as Promise<void>,
  openWriteStream: (params) => ipcRenderer.invoke('bunker:open-write-stream', params) as Promise<OpenWriteResult>,
  writeFileChunk: (transferId: string, chunk: Uint8Array) =>
    ipcRenderer.invoke('bunker:write-file-chunk', { transferId, chunk }) as Promise<number>,
  finishWriteStream: (transferId: string) =>
    ipcRenderer.invoke('bunker:finish-write-stream', transferId) as Promise<OpenWriteResult>,
  abortWriteStream: (transferId: string) =>
    ipcRenderer.invoke('bunker:abort-write-stream', transferId) as Promise<void>,
  openReceivedFile: (transferId: string) =>
    ipcRenderer.invoke('bunker:open-received-file', transferId) as Promise<boolean>,
  showReceivedFile: (transferId: string) =>
    ipcRenderer.invoke('bunker:show-received-file', transferId) as Promise<boolean>,
  listStickers: () => ipcRenderer.invoke('bunker:list-stickers') as Promise<StoredStickerItem[]>,
  saveSticker: (params) => ipcRenderer.invoke('bunker:save-sticker', params) as Promise<StoredStickerItem>,
  deleteSticker: (id: string) => ipcRenderer.invoke('bunker:delete-sticker', id) as Promise<boolean>,
  listSoundboardAssets: () => ipcRenderer.invoke('bunker:list-soundboard-assets') as Promise<SoundboardAssetsResult>,
  pickSoundFile: () => ipcRenderer.invoke('bunker:pick-sound-file') as Promise<SoundAssetItem | null>,
  openSoundsDir: () => ipcRenderer.invoke('bunker:open-sounds-dir') as Promise<string>,
};

contextBridge.exposeInMainWorld('bunker', api);
