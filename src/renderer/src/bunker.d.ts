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
  trimMemory?: () => void;
  onTrimMemoryRequest?: (listener: () => void) => () => void;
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
  checkForUpdates?: () => Promise<{ available: boolean; version?: string }>;
}

declare global {
  interface Window {
    bunker?: BunkerBridge;
  }
}
