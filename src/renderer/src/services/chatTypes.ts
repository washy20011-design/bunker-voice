export type ChatWireMessage =
  | {
      type: 'text';
      id: string;
      senderName: string;
      avatarUrl?: string;
      text: string;
      createdAt: number;
    }
  | {
      type: 'blob-start';
      transferId: string;
      id: string;
      kind: 'image' | 'voice' | 'sticker' | 'gif';
      senderName: string;
      avatarUrl?: string;
      name: string;
      mimeType: string;
      size: number;
      totalChunks: number;
      durationMs?: number;
      createdAt: number;
    }
  | {
      type: 'blob-chunk';
      transferId: string;
      index: number;
      dataBase64: string;
    }
  | {
      type: 'blob-abort';
      transferId: string;
      reason?: string;
    }
  | {
      type: 'file-offer';
      transferId: string;
      groupId: string;
      senderName: string;
      avatarUrl?: string;
      name: string;
      size: number;
      mimeType: string;
      createdAt: number;
    }
  | {
      type: 'file-accept';
      transferId: string;
    }
  | {
      type: 'file-cancel';
      transferId: string;
      reason?: string;
    }
  | {
      type: 'file-complete';
      transferId: string;
      totalChunks: number;
    }
  | {
      type: 'gif-url';
      id: string;
      senderName: string;
      avatarUrl?: string;
      name: string;
      url: string;
      createdAt: number;
    }
  | {
      type: 'soundboard-play';
      soundId: string;
      name: string;
      senderName: string;
      hasPayload: boolean;
      mimeType?: string;
      totalChunks?: number;
      transferId?: string;
      timestamp: number;
    }
  | {
      type: 'soundboard-chunk';
      transferId: string;
      index: number;
      dataBase64: string;
    }
  | {
      type: 'soundboard-stop';
      senderName: string;
    }
  | {
      type: 'reaction';
      messageId: string;
      emoji: string;
    }
  | {
      type: 'profile-sync';
      avatarFrame: string;
      bannerColor: string;
      accentColor: string;
      themeId: string;
      customStatus: string;
      bio: string;
      avatarDataUrl?: string;
      avatarMediaKind?: 'none' | 'image' | 'video';
    };

export type PeerProfileSync = {
  avatarFrame: string;
  bannerColor: string;
  accentColor: string;
  themeId: string;
  customStatus: string;
  bio: string;
  avatarDataUrl?: string;
  avatarMediaKind?: 'none' | 'image' | 'video';
};

export type FileTransferStatus =
  | 'awaiting'
  | 'transferring'
  | 'done'
  | 'cancelled'
  | 'error';

export type FileTransferEntry = {
  transferId: string;
  peerId: string;
  peerName: string;
  status: FileTransferStatus;
  bytesTransferred: number;
  totalBytes: number;
  speedBps: number;
  savedFileName?: string;
  savedFileUrl?: string;
  error?: string;
};

type MessageCommon = {
  id: string;
  senderId: string;
  senderName: string;
  avatarUrl?: string;
  isOwn: boolean;
  localOnly?: boolean;
  deliveryStatus?: 'sending' | 'sent' | 'error';
  deliveryError?: string;
  createdAt: number;
  reactions?: Record<string, string[]>;
};

export type ChatMessage =
  | (MessageCommon & {
      kind: 'text';
      text: string;
    })
  | (MessageCommon & {
      kind: 'image';
      name: string;
      size: number;
      mimeType: string;
      objectUrl: string;
    })
  | (MessageCommon & {
      kind: 'sticker';
      name: string;
      size: number;
      mimeType: string;
      objectUrl: string;
    })
  | (MessageCommon & {
      kind: 'gif';
      name: string;
      size: number;
      mimeType: string;
      objectUrl: string;
      isRemoteUrl?: boolean;
    })
  | (MessageCommon & {
      kind: 'voice';
      mimeType: string;
      durationMs: number;
      objectUrl: string;
    })
  | (MessageCommon & {
      kind: 'file';
      groupId: string;
      name: string;
      size: number;
      mimeType: string;
      isVideo: boolean;
      localPreviewUrl?: string;
      direction: 'outgoing' | 'incoming';
      targets: Record<string, FileTransferEntry>;
    });

export type DownloadPreferences = {
  autoAccept: boolean;
  customDir: string;
};

const DOWNLOAD_PREFS_KEY = 'bunker-download-prefs';

export function isVideoMimeOrName(mimeType: string, name: string): boolean {
  if (mimeType.startsWith('video/')) return true;
  return /\.(mp4|webm|mov|m4v|mkv)$/i.test(name);
}

export function loadDownloadPreferences(): DownloadPreferences {
  try {
    const raw = localStorage.getItem(DOWNLOAD_PREFS_KEY);
    if (!raw) return { autoAccept: true, customDir: '' };
    const parsed = JSON.parse(raw) as Partial<DownloadPreferences>;
    return {
      autoAccept: typeof parsed.autoAccept === 'boolean' ? parsed.autoAccept : true,
      customDir: typeof parsed.customDir === 'string' ? parsed.customDir : '',
    };
  } catch {
    return { autoAccept: true, customDir: '' };
  }
}

export function saveDownloadPreferences(prefs: DownloadPreferences): void {
  localStorage.setItem(DOWNLOAD_PREFS_KEY, JSON.stringify(prefs));
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  const units = ['КБ', 'МБ', 'ГБ'];
  let value = bytes / 1024;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function formatSpeed(bytesPerSec: number): string {
  if (bytesPerSec <= 0) return '0.0 МБ/с';
  const mbps = bytesPerSec / (1024 * 1024);
  if (mbps >= 0.1) return `${mbps.toFixed(1)} МБ/с`;
  const kbps = bytesPerSec / 1024;
  return `${kbps.toFixed(0)} КБ/с`;
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${String(sec).padStart(2, '0')}`;
}
