import type { SendFileHandle } from '../bunker';
import {
  isVideoMimeOrName,
  type ChatMessage,
  type ChatWireMessage,
  type DownloadPreferences,
  type FileTransferEntry,
  type PeerProfileSync,
} from './chatTypes';
import type { VoiceRoom } from './webrtc';

const BLOB_CHUNK_BYTES = 24_576; // 24 KB raw -> ~32 KB base64 JSON over 'chat' channel
const FILE_STALL_TIMEOUT_MS = 15_000;

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

type OutgoingFileTask = {
  transferId: string;
  groupId: string;
  peerId: string;
  token?: string;
  webFile?: File;
  size: number;
  cancelled: boolean;
  readId?: string;
};

type IncomingFileTask = {
  transferId: string;
  groupId: string;
  peerId: string;
  name: string;
  mimeType: string;
  size: number;
  mode: 'electron' | 'memory';
  accepted: boolean;
  cancelled: boolean;
  finalizing: boolean;
  bytesWritten: number;
  receivedChunks: number;
  expectedTotalChunks: number | null;
  completedAnnounced: boolean;
  lastTickAt: number;
  lastTickBytes: number;
  speedBps: number;
  writeChain: Promise<void>;
  memoryChunks: Uint8Array[];
  stallTimer?: number;
};

type IncomingBlobAssembly = {
  id: string;
  peerId: string;
  senderName: string;
  avatarUrl?: string;
  kind: 'image' | 'voice' | 'sticker' | 'gif';
  name: string;
  mimeType: string;
  size: number;
  totalChunks: number;
  durationMs?: number;
  createdAt: number;
  chunks: Array<Uint8Array | undefined>;
  received: number;
};

type IncomingSoundAssembly = {
  soundId: string;
  name: string;
  senderName: string;
  mimeType: string;
  totalChunks: number;
  chunks: Array<Uint8Array | undefined>;
  received: number;
};

type ManagerCallbacks = {
  getRoom: () => VoiceRoom | undefined;
  getDownloadPrefs: () => DownloadPreferences;
  getLocalName: () => string;
  getLocalAvatarUrl?: () => string;
  onAddMessage: (msg: ChatMessage) => void;
  onUpdateMessage: (id: string, patch: Partial<ChatMessage>) => void;
  onUpdateFileTarget: (groupId: string, peerId: string, patch: Partial<FileTransferEntry>) => void;
  onSoundboardPlay?: (sound: {
    soundId: string;
    name: string;
    senderName: string;
    bytes?: Uint8Array;
    mimeType?: string;
  }) => void;
  onSoundboardStop?: (senderName: string) => void;
  onPeerProfile?: (peerId: string, profile: PeerProfileSync) => void;
  onNotifyError: (text: string) => void;
};

export class P2PTransferManager {
  private outgoingFiles = new Map<string, OutgoingFileTask>();
  private incomingFiles = new Map<string, IncomingFileTask>();
  private incomingBlobs = new Map<string, IncomingBlobAssembly>();
  private incomingSounds = new Map<string, IncomingSoundAssembly>();
  private objectUrls = new Set<string>();

  constructor(private callbacks: ManagerCallbacks) {}

  async sendTextMessage(text: string): Promise<boolean> {
    const room = this.callbacks.getRoom();
    const trimmed = text.trim();
    if (!trimmed) return false;
    if (!room) {
      this.callbacks.onNotifyError('Войдите в комнату, чтобы отправлять сообщения.');
      return false;
    }

    const id = crypto.randomUUID();
    const createdAt = Date.now();
    const senderName = this.callbacks.getLocalName();
    const avatarUrl = this.callbacks.getLocalAvatarUrl?.() || undefined;
    const activePeers = room.getAllActivePeers();

    if (activePeers.length === 0) {
      this.callbacks.onAddMessage({
        id,
        kind: 'text',
        senderId: room.peerId,
        senderName,
        avatarUrl,
        isOwn: true,
        text: trimmed,
        deliveryStatus: 'error',
        deliveryError: 'В комнате нет собеседников — сообщение не отправлено',
        createdAt,
      });
      return false;
    }

    const readyNow = room.getChatReadyPeers();
    const wire: ChatWireMessage = {
      type: 'text',
      id,
      senderName,
      avatarUrl,
      text: trimmed,
      createdAt,
    };

    const queuedOrSent = room.broadcastChat(wire, { queueIfConnecting: true });
    this.callbacks.onAddMessage({
      id,
      kind: 'text',
      senderId: room.peerId,
      senderName,
      avatarUrl,
      isOwn: true,
      text: trimmed,
      deliveryStatus: readyNow.length > 0 ? 'sent' : queuedOrSent.length > 0 ? 'sending' : 'error',
      deliveryError: queuedOrSent.length === 0 ? 'Канал передачи (chat) закрыт' : undefined,
      createdAt,
    });

    if (readyNow.length === 0 && queuedOrSent.length > 0) {
      const opened = await room.waitForAnyChatOpen(10_000);
      if (opened.length > 0) {
        this.callbacks.onUpdateMessage(id, { deliveryStatus: 'sent', deliveryError: undefined });
        return true;
      }
      this.callbacks.onUpdateMessage(id, {
        deliveryStatus: 'error',
        deliveryError: 'Канал P2P (chat) ещё не готов — проверьте соединение с собеседником',
      });
      return false;
    }

    return queuedOrSent.length > 0;
  }

  async sendBlobMessage(
    blob: Blob,
    kind: 'image' | 'voice' | 'sticker' | 'gif',
    name: string,
    durationMs?: number,
  ): Promise<boolean> {
    const room = this.callbacks.getRoom();
    if (!room) {
      this.callbacks.onNotifyError('Войдите в комнату, чтобы отправлять медиа.');
      return false;
    }

    const bytes = new Uint8Array(await blob.arrayBuffer());
    const id = crypto.randomUUID();
    const transferId = crypto.randomUUID();
    const createdAt = Date.now();
    const senderName = this.callbacks.getLocalName();
    const avatarUrl = this.callbacks.getLocalAvatarUrl?.() || undefined;
    const mimeType =
      blob.type ||
      (kind === 'voice' ? 'audio/webm;codecs=opus' : kind === 'gif' ? 'image/gif' : 'image/png');
    const totalChunks = Math.max(1, Math.ceil(bytes.byteLength / BLOB_CHUNK_BYTES));

    const objectUrl = URL.createObjectURL(blob);
    this.objectUrls.add(objectUrl);

    const activePeers = room.getAllActivePeers();
    const initialStatus: 'sending' | 'error' = activePeers.length > 0 ? 'sending' : 'error';
    const initialError =
      activePeers.length === 0 ? 'В комнате нет собеседников — отправка невозможна' : undefined;

    if (kind === 'image' || kind === 'sticker' || kind === 'gif') {
      this.callbacks.onAddMessage({
        id,
        kind,
        senderId: room.peerId,
        senderName,
        avatarUrl,
        isOwn: true,
        name,
        size: bytes.byteLength,
        mimeType,
        objectUrl,
        deliveryStatus: initialStatus,
        deliveryError: initialError,
        createdAt,
      });
    } else {
      this.callbacks.onAddMessage({
        id,
        kind: 'voice',
        senderId: room.peerId,
        senderName,
        avatarUrl,
        isOwn: true,
        mimeType,
        durationMs: durationMs ?? 0,
        objectUrl,
        deliveryStatus: initialStatus,
        deliveryError: initialError,
        createdAt,
      });
    }

    if (activePeers.length === 0) {
      return false;
    }

    const readyPeers = await room.waitForAnyChatOpen(10_000);
    if (readyPeers.length === 0) {
      this.callbacks.onUpdateMessage(id, {
        deliveryStatus: 'error',
        deliveryError: 'Канал P2P (chat) ещё не готов — не удалось отправить',
      });
      return false;
    }

    const startPayload: ChatWireMessage = {
      type: 'blob-start',
      transferId,
      id,
      kind,
      senderName,
      avatarUrl,
      name,
      mimeType,
      size: bytes.byteLength,
      totalChunks,
      durationMs,
      createdAt,
    };

    const targetPeerIds = readyPeers
      .map((p) => p.id)
      .filter((peerId) => room.sendChatToPeer(peerId, startPayload, { queueIfConnecting: false }));

    if (targetPeerIds.length === 0) {
      this.callbacks.onUpdateMessage(id, {
        deliveryStatus: 'error',
        deliveryError: 'Канал P2P (chat) закрылся перед началом отправки',
      });
      return false;
    }

    const aliveTargets = new Set(targetPeerIds);
    for (let index = 0; index < totalChunks; index += 1) {
      const start = index * BLOB_CHUNK_BYTES;
      const slice = bytes.subarray(start, Math.min(bytes.byteLength, start + BLOB_CHUNK_BYTES));
      const chunkPayload: ChatWireMessage = {
        type: 'blob-chunk',
        transferId,
        index,
        dataBase64: uint8ToBase64(slice),
      };

      for (const peerId of [...aliveTargets]) {
        const bufferOk = await room.waitForChatBufferLow(peerId);
        if (!bufferOk || !room.sendChatToPeer(peerId, chunkPayload, { queueIfConnecting: false })) {
          aliveTargets.delete(peerId);
        }
      }

      if (aliveTargets.size === 0) {
        this.callbacks.onUpdateMessage(id, {
          deliveryStatus: 'error',
          deliveryError: 'Передача сорвалась: канал P2P (chat) закрылся',
        });
        return false;
      }

      if (index % 8 === 7) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    this.callbacks.onUpdateMessage(id, { deliveryStatus: 'sent', deliveryError: undefined });
    return true;
  }

  async sendGifUrl(url: string, name = 'GIF'): Promise<boolean> {
    const room = this.callbacks.getRoom();
    const cleanUrl = url.trim();
    if (!cleanUrl) return false;
    if (!room) {
      this.callbacks.onNotifyError('Войдите в комнату, чтобы отправлять GIF.');
      return false;
    }

    const id = crypto.randomUUID();
    const createdAt = Date.now();
    const senderName = this.callbacks.getLocalName();
    const avatarUrl = this.callbacks.getLocalAvatarUrl?.() || undefined;
    const activePeers = room.getAllActivePeers();

    if (activePeers.length === 0) {
      this.callbacks.onAddMessage({
        id,
        kind: 'gif',
        senderId: room.peerId,
        senderName,
        avatarUrl,
        isOwn: true,
        name,
        size: 0,
        mimeType: 'image/gif',
        objectUrl: cleanUrl,
        isRemoteUrl: true,
        deliveryStatus: 'error',
        deliveryError: 'В комнате нет собеседников — GIF не отправлен',
        createdAt,
      });
      return false;
    }

    const readyNow = room.getChatReadyPeers();
    const queuedOrSent = room.broadcastChat(
      {
        type: 'gif-url',
        id,
        senderName,
        avatarUrl,
        name,
        url: cleanUrl,
        createdAt,
      },
      { queueIfConnecting: true },
    );

    this.callbacks.onAddMessage({
      id,
      kind: 'gif',
      senderId: room.peerId,
      senderName,
      avatarUrl,
      isOwn: true,
      name,
      size: 0,
      mimeType: 'image/gif',
      objectUrl: cleanUrl,
      isRemoteUrl: true,
      deliveryStatus: readyNow.length > 0 ? 'sent' : queuedOrSent.length > 0 ? 'sending' : 'error',
      deliveryError: queuedOrSent.length === 0 ? 'Канал передачи (chat) закрыт' : undefined,
      createdAt,
    });

    if (readyNow.length === 0 && queuedOrSent.length > 0) {
      const opened = await room.waitForAnyChatOpen(10_000);
      this.callbacks.onUpdateMessage(id, {
        deliveryStatus: opened.length > 0 ? 'sent' : 'error',
        deliveryError: opened.length > 0 ? undefined : 'Канал P2P (chat) ещё не готов',
      });
      return opened.length > 0;
    }
    return queuedOrSent.length > 0;
  }

  async sendSoundboardTrigger(
    soundId: string,
    name: string,
    payload?: { bytes: Uint8Array; mimeType: string },
  ): Promise<void> {
    const room = this.callbacks.getRoom();
    if (!room) return;
    const readyPeers = room.getChatReadyPeers();
    if (readyPeers.length === 0) return;

    const senderName = this.callbacks.getLocalName();
    if (!payload) {
      room.broadcastChat(
        {
          type: 'soundboard-play',
          soundId,
          name,
          senderName,
          hasPayload: false,
          timestamp: Date.now(),
        },
        { queueIfConnecting: false },
      );
      return;
    }

    const transferId = crypto.randomUUID();
    const totalChunks = Math.max(1, Math.ceil(payload.bytes.byteLength / BLOB_CHUNK_BYTES));
    const targetPeerIds = readyPeers
      .map((p) => p.id)
      .filter((peerId) =>
        room.sendChatToPeer(
          peerId,
          {
            type: 'soundboard-play',
            soundId,
            name,
            senderName,
            hasPayload: true,
            mimeType: payload.mimeType,
            totalChunks,
            transferId,
            timestamp: Date.now(),
          },
          { queueIfConnecting: false },
        ),
      );

    for (let index = 0; index < totalChunks; index += 1) {
      const start = index * BLOB_CHUNK_BYTES;
      const slice = payload.bytes.subarray(start, Math.min(payload.bytes.byteLength, start + BLOB_CHUNK_BYTES));
      const chunkMsg: ChatWireMessage = {
        type: 'soundboard-chunk',
        transferId,
        index,
        dataBase64: uint8ToBase64(slice),
      };
      for (const peerId of targetPeerIds) {
        const ok = await room.waitForChatBufferLow(peerId);
        if (ok) room.sendChatToPeer(peerId, chunkMsg, { queueIfConnecting: false });
      }
    }
  }

  sendSoundboardStop(): void {
    const room = this.callbacks.getRoom();
    if (!room) return;
    room.broadcastChat(
      {
        type: 'soundboard-stop',
        senderName: this.callbacks.getLocalName(),
      },
      { queueIfConnecting: false },
    );
  }

  broadcastProfile(profile: PeerProfileSync, targetPeerId?: string): void {
    const room = this.callbacks.getRoom();
    if (!room) return;
    // Cap inline avatar data URL so it fits safely in a single chat channel frame
    const compactAvatar =
      profile.avatarDataUrl && profile.avatarDataUrl.length <= 160_000
        ? profile.avatarDataUrl
        : undefined;
    const payload: ChatWireMessage = {
      type: 'profile-sync',
      avatarFrame: profile.avatarFrame,
      bannerColor: profile.bannerColor,
      accentColor: profile.accentColor,
      themeId: profile.themeId,
      customStatus: profile.customStatus.slice(0, 80),
      bio: profile.bio.slice(0, 240),
      avatarDataUrl: compactAvatar,
      avatarMediaKind: compactAvatar ? profile.avatarMediaKind : undefined,
    };
    if (targetPeerId) {
      room.sendChatToPeer(targetPeerId, payload, { queueIfConnecting: true });
    } else {
      room.broadcastChat(payload, { queueIfConnecting: true });
    }
  }

  offerFile(file: SendFileHandle): boolean {
    return this.offerFileInternal({
      kind: 'electron',
      handle: file,
      name: file.name,
      size: file.size,
      mimeType: file.mimeType,
      localPreviewUrl: isVideoMimeOrName(file.mimeType, file.name)
        ? `bunker-media://sent/${encodeURIComponent(file.token)}`
        : undefined,
    });
  }

  offerWebFile(file: File): boolean {
    const mimeType = file.type || 'application/octet-stream';
    const isVideo = isVideoMimeOrName(mimeType, file.name);
    let localPreviewUrl: string | undefined;
    if (isVideo) {
      localPreviewUrl = URL.createObjectURL(file);
      this.objectUrls.add(localPreviewUrl);
    }
    return this.offerFileInternal({
      kind: 'web',
      webFile: file,
      name: file.name,
      size: file.size,
      mimeType,
      localPreviewUrl,
    });
  }

  private offerFileInternal(
    source:
      | {
          kind: 'electron';
          handle: SendFileHandle;
          name: string;
          size: number;
          mimeType: string;
          localPreviewUrl?: string;
        }
      | {
          kind: 'web';
          webFile: File;
          name: string;
          size: number;
          mimeType: string;
          localPreviewUrl?: string;
        },
  ): boolean {
    const room = this.callbacks.getRoom();
    if (!room) {
      this.callbacks.onNotifyError('Войдите в комнату, чтобы отправлять файлы.');
      return false;
    }

    const activePeers = room.getAllActivePeers();
    const groupId = crypto.randomUUID();
    const createdAt = Date.now();
    const senderName = this.callbacks.getLocalName();
    const avatarUrl = this.callbacks.getLocalAvatarUrl?.() || undefined;
    const isVideo = isVideoMimeOrName(source.mimeType, source.name);

    if (activePeers.length === 0) {
      this.callbacks.onAddMessage({
        id: groupId,
        groupId,
        kind: 'file',
        senderId: room.peerId,
        senderName,
        avatarUrl,
        isOwn: true,
        name: source.name,
        size: source.size,
        mimeType: source.mimeType,
        isVideo,
        localPreviewUrl: source.localPreviewUrl,
        createdAt,
        direction: 'outgoing',
        targets: {
          none: {
            transferId: crypto.randomUUID(),
            peerId: 'none',
            peerName: 'Нет собеседников',
            status: 'error',
            bytesTransferred: 0,
            totalBytes: source.size,
            speedBps: 0,
            error: 'В комнате нет подключённых участников для передачи файла',
          },
        },
      });
      return false;
    }

    const targets: Record<string, FileTransferEntry> = {};
    const pendingOffers: Array<{ peerId: string; transferId: string; queued: boolean }> = [];

    for (const peer of activePeers) {
      const transferId = crypto.randomUUID();
      const queued = room.sendChatToPeer(
        peer.id,
        {
          type: 'file-offer',
          transferId,
          groupId,
          senderName,
          avatarUrl,
          name: source.name,
          size: source.size,
          mimeType: source.mimeType,
          createdAt,
        },
        { queueIfConnecting: true },
      );

      targets[peer.id] = {
        transferId,
        peerId: peer.id,
        peerName: peer.name,
        status: queued ? 'awaiting' : 'error',
        bytesTransferred: 0,
        totalBytes: source.size,
        speedBps: 0,
        error: queued ? undefined : 'Канал P2P (chat) закрыт',
      };

      if (queued) {
        this.outgoingFiles.set(transferId, {
          transferId,
          groupId,
          peerId: peer.id,
          token: source.kind === 'electron' ? source.handle.token : undefined,
          webFile: source.kind === 'web' ? source.webFile : undefined,
          size: source.size,
          cancelled: false,
        });
        pendingOffers.push({ peerId: peer.id, transferId, queued });
      }
    }

    this.callbacks.onAddMessage({
      id: groupId,
      groupId,
      kind: 'file',
      senderId: room.peerId,
      senderName,
      avatarUrl,
      isOwn: true,
      name: source.name,
      size: source.size,
      mimeType: source.mimeType,
      isVideo,
      localPreviewUrl: source.localPreviewUrl,
      createdAt,
      direction: 'outgoing',
      targets,
    });

    // Verify channels that were still connecting actually open
    for (const offer of pendingOffers) {
      void room.waitForChatOpen(offer.peerId, 10_000).then((ok) => {
        if (ok) return;
        const out = this.outgoingFiles.get(offer.transferId);
        if (!out || out.cancelled) return;
        out.cancelled = true;
        this.outgoingFiles.delete(offer.transferId);
        this.callbacks.onUpdateFileTarget(groupId, offer.peerId, {
          status: 'error',
          speedBps: 0,
          error: 'Канал P2P (chat) не открылся — не удалось предложить файл',
        });
      });
    }

    return true;
  }

  async acceptIncomingFile(groupId: string, peerId: string, transferId: string, saveAs: boolean): Promise<void> {
    const task = this.incomingFiles.get(transferId);
    const room = this.callbacks.getRoom();
    if (!task || !room || task.accepted || task.cancelled) return;

    if (window.bunker?.openWriteStream) {
      const prefs = this.callbacks.getDownloadPrefs();
      const openRes = await window.bunker.openWriteStream({
        transferId,
        fileName: task.name,
        expectedSize: task.size,
        saveAs,
        customDir: prefs.customDir || undefined,
      });

      if (!openRes.ok) {
        if (openRes.cancelled) {
          this.cancelTransfer(groupId, peerId, transferId, 'Сохранение отменено');
        } else {
          task.cancelled = true;
          this.incomingFiles.delete(transferId);
          room.sendChatToPeer(peerId, { type: 'file-cancel', transferId, reason: openRes.error });
          this.callbacks.onUpdateFileTarget(groupId, peerId, {
            status: 'error',
            error: openRes.error ?? 'Не удалось открыть файл для записи.',
          });
        }
        return;
      }

      task.mode = 'electron';
      task.accepted = true;
      task.lastTickAt = performance.now();
      this.callbacks.onUpdateFileTarget(groupId, peerId, {
        status: 'transferring',
        savedFileName: openRes.fileName,
      });
      room.sendChatToPeer(peerId, { type: 'file-accept', transferId });
      return;
    }

    // Web / Android fallback (memory chunks -> Blob download / inline preview)
    if (task.size > 250 * 1024 * 1024) {
      task.cancelled = true;
      this.incomingFiles.delete(transferId);
      room.sendChatToPeer(peerId, {
        type: 'file-cancel',
        transferId,
        reason: 'Файл больше 250 МБ требует потоковой записи на диск',
      });
      this.callbacks.onUpdateFileTarget(groupId, peerId, {
        status: 'error',
        error: 'Файлы больше 250 МБ поддерживаются только в нативном приложении.',
      });
      return;
    }

    task.mode = 'memory';
    task.accepted = true;
    task.lastTickAt = performance.now();
    this.callbacks.onUpdateFileTarget(groupId, peerId, {
      status: 'transferring',
      savedFileName: task.name,
    });
    room.sendChatToPeer(peerId, { type: 'file-accept', transferId });
  }

  cancelTransfer(groupId: string, peerId: string, transferId: string, reason = 'Отменено пользователем'): void {
    const room = this.callbacks.getRoom();
    const out = this.outgoingFiles.get(transferId);
    if (out) {
      out.cancelled = true;
      this.outgoingFiles.delete(transferId);
      if (out.readId) {
        void window.bunker?.closeReadStream(out.readId);
      }
      room?.sendChatToPeer(peerId, { type: 'file-cancel', transferId, reason });
      this.callbacks.onUpdateFileTarget(groupId, peerId, {
        status: 'cancelled',
        speedBps: 0,
        error: reason,
      });
      return;
    }

    const inc = this.incomingFiles.get(transferId);
    if (inc) {
      inc.cancelled = true;
      window.clearTimeout(inc.stallTimer);
      inc.memoryChunks.length = 0;
      this.incomingFiles.delete(transferId);
      if (inc.mode === 'electron') {
        void window.bunker?.abortWriteStream(transferId);
      }
      room?.sendChatToPeer(peerId, { type: 'file-cancel', transferId, reason });
      this.callbacks.onUpdateFileTarget(groupId, peerId, {
        status: 'cancelled',
        speedBps: 0,
        error: reason,
      });
    }
  }

  handleChatMessage(peerId: string, message: ChatWireMessage): void {
    switch (message.type) {
      case 'text': {
        this.callbacks.onAddMessage({
          id: message.id,
          kind: 'text',
          senderId: peerId,
          senderName: message.senderName,
          avatarUrl: message.avatarUrl,
          isOwn: false,
          text: message.text,
          createdAt: message.createdAt,
        });
        break;
      }
      case 'blob-start': {
        this.incomingBlobs.set(message.transferId, {
          id: message.id,
          peerId,
          senderName: message.senderName,
          avatarUrl: message.avatarUrl,
          kind: message.kind,
          name: message.name,
          mimeType: message.mimeType,
          size: message.size,
          totalChunks: message.totalChunks,
          durationMs: message.durationMs,
          createdAt: message.createdAt,
          chunks: new Array<Uint8Array | undefined>(message.totalChunks),
          received: 0,
        });
        break;
      }
      case 'blob-chunk': {
        const asm = this.incomingBlobs.get(message.transferId);
        if (!asm || message.index < 0 || message.index >= asm.totalChunks) return;
        if (!asm.chunks[message.index]) {
          asm.chunks[message.index] = base64ToUint8(message.dataBase64);
          asm.received += 1;
        }
        if (asm.received === asm.totalChunks) {
          this.incomingBlobs.delete(message.transferId);
          const parts = asm.chunks.map((c) => c ?? new Uint8Array(0));
          const blob = new Blob(parts, { type: asm.mimeType });
          const objectUrl = URL.createObjectURL(blob);
          this.objectUrls.add(objectUrl);
          if (asm.kind === 'image' || asm.kind === 'sticker' || asm.kind === 'gif') {
            this.callbacks.onAddMessage({
              id: asm.id,
              kind: asm.kind,
              senderId: asm.peerId,
              senderName: asm.senderName,
              avatarUrl: asm.avatarUrl,
              isOwn: false,
              name: asm.name,
              size: asm.size,
              mimeType: asm.mimeType,
              objectUrl,
              createdAt: asm.createdAt,
            });
          } else {
            this.callbacks.onAddMessage({
              id: asm.id,
              kind: 'voice',
              senderId: asm.peerId,
              senderName: asm.senderName,
              avatarUrl: asm.avatarUrl,
              isOwn: false,
              mimeType: asm.mimeType,
              durationMs: asm.durationMs ?? 0,
              objectUrl,
              createdAt: asm.createdAt,
            });
          }
        }
        break;
      }
      case 'gif-url': {
        this.callbacks.onAddMessage({
          id: message.id,
          kind: 'gif',
          senderId: peerId,
          senderName: message.senderName,
          avatarUrl: message.avatarUrl,
          isOwn: false,
          name: message.name,
          size: 0,
          mimeType: 'image/gif',
          objectUrl: message.url,
          isRemoteUrl: true,
          createdAt: message.createdAt,
        });
        break;
      }
      case 'soundboard-play': {
        if (!message.hasPayload) {
          this.callbacks.onSoundboardPlay?.({
            soundId: message.soundId,
            name: message.name,
            senderName: message.senderName,
          });
        } else if (message.transferId && message.totalChunks) {
          this.incomingSounds.set(message.transferId, {
            soundId: message.soundId,
            name: message.name,
            senderName: message.senderName,
            mimeType: message.mimeType || 'audio/mpeg',
            totalChunks: message.totalChunks,
            chunks: new Array<Uint8Array | undefined>(message.totalChunks),
            received: 0,
          });
        }
        break;
      }
      case 'soundboard-chunk': {
        const asm = this.incomingSounds.get(message.transferId);
        if (!asm || message.index < 0 || message.index >= asm.totalChunks) return;
        if (!asm.chunks[message.index]) {
          asm.chunks[message.index] = base64ToUint8(message.dataBase64);
          asm.received += 1;
        }
        if (asm.received === asm.totalChunks) {
          this.incomingSounds.delete(message.transferId);
          const totalLen = asm.chunks.reduce((acc, c) => acc + (c?.byteLength ?? 0), 0);
          const merged = new Uint8Array(totalLen);
          let pos = 0;
          for (const part of asm.chunks) {
            if (part) {
              merged.set(part, pos);
              pos += part.byteLength;
            }
          }
          this.callbacks.onSoundboardPlay?.({
            soundId: asm.soundId,
            name: asm.name,
            senderName: asm.senderName,
            bytes: merged,
            mimeType: asm.mimeType,
          });
        }
        break;
      }
      case 'soundboard-stop': {
        this.callbacks.onSoundboardStop?.(message.senderName);
        break;
      }
      case 'profile-sync': {
        this.callbacks.onPeerProfile?.(peerId, {
          avatarFrame: message.avatarFrame,
          bannerColor: message.bannerColor,
          accentColor: message.accentColor,
          themeId: message.themeId,
          customStatus: message.customStatus,
          bio: message.bio,
          avatarDataUrl: message.avatarDataUrl,
          avatarMediaKind: message.avatarMediaKind,
        });
        break;
      }
      case 'blob-abort': {
        const asm = this.incomingBlobs.get(message.transferId);
        if (asm) {
          this.incomingBlobs.delete(message.transferId);
          this.callbacks.onNotifyError(
            `Не удалось получить ${asm.kind === 'voice' ? 'голосовое сообщение' : 'изображение'} от ${asm.senderName}: ${message.reason ?? 'передача прервана'}`,
          );
        }
        break;
      }
      case 'file-offer': {
        const isVideo = isVideoMimeOrName(message.mimeType, message.name);
        const task: IncomingFileTask = {
          transferId: message.transferId,
          groupId: message.groupId,
          peerId,
          name: message.name,
          mimeType: message.mimeType,
          size: message.size,
          mode: window.bunker?.openWriteStream ? 'electron' : 'memory',
          accepted: false,
          cancelled: false,
          finalizing: false,
          bytesWritten: 0,
          receivedChunks: 0,
          expectedTotalChunks: null,
          completedAnnounced: false,
          lastTickAt: performance.now(),
          lastTickBytes: 0,
          speedBps: 0,
          writeChain: Promise.resolve(),
          memoryChunks: [],
        };
        this.incomingFiles.set(message.transferId, task);

        this.callbacks.onAddMessage({
          id: message.groupId,
          groupId: message.groupId,
          kind: 'file',
          senderId: peerId,
          senderName: message.senderName,
          avatarUrl: message.avatarUrl,
          isOwn: false,
          name: message.name,
          size: message.size,
          mimeType: message.mimeType,
          isVideo,
          createdAt: message.createdAt,
          direction: 'incoming',
          targets: {
            [peerId]: {
              transferId: message.transferId,
              peerId,
              peerName: message.senderName,
              status: 'awaiting',
              bytesTransferred: 0,
              totalBytes: message.size,
              speedBps: 0,
            },
          },
        });

        if (this.callbacks.getDownloadPrefs().autoAccept) {
          void this.acceptIncomingFile(message.groupId, peerId, message.transferId, false);
        }
        break;
      }
      case 'file-accept': {
        const out = this.outgoingFiles.get(message.transferId);
        if (out && !out.cancelled) {
          void this.streamOutgoingFile(out);
        }
        break;
      }
      case 'file-cancel': {
        const out = this.outgoingFiles.get(message.transferId);
        if (out) {
          out.cancelled = true;
          this.outgoingFiles.delete(message.transferId);
          if (out.readId) void window.bunker?.closeReadStream(out.readId);
          this.callbacks.onUpdateFileTarget(out.groupId, out.peerId, {
            status: 'cancelled',
            speedBps: 0,
            error: message.reason ?? 'Отменено получателем',
          });
        }
        const inc = this.incomingFiles.get(message.transferId);
        if (inc) {
          inc.cancelled = true;
          window.clearTimeout(inc.stallTimer);
          inc.memoryChunks.length = 0;
          this.incomingFiles.delete(message.transferId);
          if (inc.mode === 'electron') {
            void window.bunker?.abortWriteStream(message.transferId);
          }
          this.callbacks.onUpdateFileTarget(inc.groupId, inc.peerId, {
            status: 'cancelled',
            speedBps: 0,
            error: message.reason ?? 'Отменено отправителем',
          });
        }
        break;
      }
      case 'file-complete': {
        const inc = this.incomingFiles.get(message.transferId);
        if (!inc || inc.cancelled) return;
        inc.completedAnnounced = true;
        inc.expectedTotalChunks = message.totalChunks;
        this.tryFinalizeIncomingFile(inc);
        break;
      }
    }
  }

  private tryFinalizeIncomingFile(inc: IncomingFileTask): void {
    if (inc.cancelled || inc.finalizing) return;
    if (!inc.completedAnnounced || inc.expectedTotalChunks === null) return;

    if (inc.receivedChunks < inc.expectedTotalChunks) {
      // 'file-complete' arrived via 'chat' channel slightly ahead of trailing chunks on 'files' channel
      if (inc.stallTimer === undefined) {
        inc.stallTimer = window.setTimeout(() => {
          if (inc.cancelled || inc.finalizing) return;
          inc.cancelled = true;
          inc.memoryChunks.length = 0;
          this.incomingFiles.delete(inc.transferId);
          if (inc.mode === 'electron') {
            void window.bunker?.abortWriteStream(inc.transferId);
          }
          this.callbacks.onUpdateFileTarget(inc.groupId, inc.peerId, {
            status: 'error',
            speedBps: 0,
            error: 'Передача файла оборвалась: часть чанков не получена.',
          });
        }, FILE_STALL_TIMEOUT_MS);
      }
      return;
    }

    inc.finalizing = true;
    window.clearTimeout(inc.stallTimer);
    inc.stallTimer = undefined;

    inc.writeChain = inc.writeChain.then(async () => {
      if (inc.cancelled) return;
      this.incomingFiles.delete(inc.transferId);

      if (inc.mode === 'electron') {
        const finishRes = await window.bunker?.finishWriteStream(inc.transferId);
        if (finishRes?.ok) {
          this.callbacks.onUpdateFileTarget(inc.groupId, inc.peerId, {
            status: 'done',
            bytesTransferred: inc.size,
            speedBps: 0,
            savedFileName: finishRes.fileName,
            savedFileUrl: finishRes.fileUrl,
          });
        } else {
          this.callbacks.onUpdateFileTarget(inc.groupId, inc.peerId, {
            status: 'error',
            speedBps: 0,
            error: finishRes?.error ?? 'Ошибка финализации файла.',
          });
        }
        return;
      }

      // Memory fallback finalization
      const parts = inc.memoryChunks.splice(0);
      const blob = new Blob(parts, { type: inc.mimeType || 'application/octet-stream' });
      if (blob.size !== inc.size) {
        this.callbacks.onUpdateFileTarget(inc.groupId, inc.peerId, {
          status: 'error',
          speedBps: 0,
          error: 'Файл получен не полностью.',
        });
        return;
      }
      const url = URL.createObjectURL(blob);
      this.objectUrls.add(url);
      this.callbacks.onUpdateFileTarget(inc.groupId, inc.peerId, {
        status: 'done',
        bytesTransferred: inc.size,
        speedBps: 0,
        savedFileName: inc.name,
        savedFileUrl: url,
      });
    });
  }

  handleFileChunk(peerId: string, transferId: string, _seq: number, chunk: Uint8Array): void {
    const inc = this.incomingFiles.get(transferId);
    if (!inc || inc.peerId !== peerId || inc.cancelled || !inc.accepted) return;

    const copy = new Uint8Array(chunk.byteLength);
    copy.set(chunk);
    inc.receivedChunks += 1;

    inc.writeChain = inc.writeChain
      .then(async () => {
        if (inc.cancelled) return;
        let written = inc.bytesWritten;
        if (inc.mode === 'electron') {
          if (!window.bunker?.writeFileChunk) return;
          written = await window.bunker.writeFileChunk(transferId, copy);
        } else {
          inc.memoryChunks.push(copy);
          written += copy.byteLength;
        }
        inc.bytesWritten = written;

        const now = performance.now();
        const elapsedMs = now - inc.lastTickAt;
        if (elapsedMs >= 160 || written >= inc.size) {
          const deltaBytes = written - inc.lastTickBytes;
          const instantSpeed = elapsedMs > 0 ? (deltaBytes * 1000) / elapsedMs : 0;
          inc.speedBps = inc.speedBps ? inc.speedBps * 0.65 + instantSpeed * 0.35 : instantSpeed;
          inc.lastTickAt = now;
          inc.lastTickBytes = written;
          this.callbacks.onUpdateFileTarget(inc.groupId, inc.peerId, {
            status: 'transferring',
            bytesTransferred: written,
            speedBps: inc.speedBps,
          });
        }
      })
      .catch((err) => {
        if (inc.cancelled) return;
        inc.cancelled = true;
        window.clearTimeout(inc.stallTimer);
        inc.memoryChunks.length = 0;
        this.incomingFiles.delete(transferId);
        if (inc.mode === 'electron') {
          void window.bunker?.abortWriteStream(transferId);
        }
        this.callbacks.getRoom()?.sendChatToPeer(peerId, {
          type: 'file-cancel',
          transferId,
          reason: 'Ошибка записи файла',
        });
        this.callbacks.onUpdateFileTarget(inc.groupId, inc.peerId, {
          status: 'error',
          speedBps: 0,
          error: err instanceof Error ? err.message : 'Ошибка записи файла',
        });
      });

    this.tryFinalizeIncomingFile(inc);
  }

  handlePeerDisconnected(peerId: string): void {
    for (const [transferId, asm] of this.incomingBlobs.entries()) {
      if (asm.peerId !== peerId) continue;
      this.incomingBlobs.delete(transferId);
      this.callbacks.onNotifyError(
        `Получение ${asm.kind === 'voice' ? 'голосового' : 'картинки'} от ${asm.senderName} прервано (соединение потеряно).`,
      );
    }

    for (const [transferId, out] of this.outgoingFiles.entries()) {
      if (out.peerId !== peerId) continue;
      out.cancelled = true;
      this.outgoingFiles.delete(transferId);
      if (out.readId) void window.bunker?.closeReadStream(out.readId);
      this.callbacks.onUpdateFileTarget(out.groupId, out.peerId, {
        status: 'error',
        speedBps: 0,
        error: 'Соединение прервано — передача файла не завершена',
      });
    }
    for (const [transferId, inc] of this.incomingFiles.entries()) {
      if (inc.peerId !== peerId) continue;
      inc.cancelled = true;
      window.clearTimeout(inc.stallTimer);
      inc.memoryChunks.length = 0;
      this.incomingFiles.delete(transferId);
      if (inc.mode === 'electron') {
        void window.bunker?.abortWriteStream(transferId);
      }
      this.callbacks.onUpdateFileTarget(inc.groupId, inc.peerId, {
        status: 'error',
        speedBps: 0,
        error: 'Соединение прервано — неполный файл удалён',
      });
    }
  }

  private async streamOutgoingFile(task: OutgoingFileTask): Promise<void> {
    const room = this.callbacks.getRoom();
    if (!room) return;

    const useElectronRead = Boolean(task.token && window.bunker?.openReadStream && window.bunker.readFileChunk);
    if (!useElectronRead && !task.webFile) {
      this.callbacks.onUpdateFileTarget(task.groupId, task.peerId, {
        status: 'error',
        speedBps: 0,
        error: 'Источник файла недоступен для чтения.',
      });
      return;
    }

    this.callbacks.onUpdateFileTarget(task.groupId, task.peerId, {
      status: 'transferring',
      bytesTransferred: 0,
      speedBps: 0,
    });

    let readId = '';
    try {
      const fileChannelReady = await room.waitForFileChannelOpen(task.peerId, 12_000);
      if (!fileChannelReady || task.cancelled) {
        throw new Error(task.cancelled ? 'Отменено' : 'Канал передачи файлов (files) не открылся');
      }

      if (useElectronRead && task.token && window.bunker?.openReadStream) {
        readId = await window.bunker.openReadStream(task.token);
        task.readId = readId;
      }

      const chunkSize = room.getMaxFileChunkSize(task.peerId);
      let offset = 0;
      let seq = 0;
      let lastUiAt = performance.now();
      let lastUiBytes = 0;
      let speedBps = 0;

      while (offset < task.size && !task.cancelled) {
        const bufferReady = await room.waitForFileBufferLow(task.peerId);
        if (!bufferReady || task.cancelled) {
          throw new Error(task.cancelled ? 'Отменено' : 'Канал передачи (files) закрыт');
        }

        const toRead = Math.min(chunkSize, task.size - offset);
        let chunk: Uint8Array;
        if (useElectronRead && readId && window.bunker?.readFileChunk) {
          chunk = await window.bunker.readFileChunk(readId, offset, toRead);
        } else if (task.webFile) {
          const buf = await task.webFile.slice(offset, offset + toRead).arrayBuffer();
          chunk = new Uint8Array(buf);
        } else {
          break;
        }

        if (chunk.byteLength === 0 || task.cancelled) break;

        const sent = room.sendFileChunk(task.peerId, task.transferId, seq, chunk);
        if (!sent) {
          throw new Error('Не удалось отправить чанк через DataChannel (files)');
        }

        offset += chunk.byteLength;
        seq += 1;

        const now = performance.now();
        const elapsedMs = now - lastUiAt;
        if (elapsedMs >= 160 || offset >= task.size) {
          const delta = offset - lastUiBytes;
          const instant = elapsedMs > 0 ? (delta * 1000) / elapsedMs : 0;
          speedBps = speedBps ? speedBps * 0.65 + instant * 0.35 : instant;
          lastUiAt = now;
          lastUiBytes = offset;
          this.callbacks.onUpdateFileTarget(task.groupId, task.peerId, {
            status: 'transferring',
            bytesTransferred: offset,
            speedBps,
          });
        }
      }

      if (task.cancelled) return;
      room.sendChatToPeer(task.peerId, {
        type: 'file-complete',
        transferId: task.transferId,
        totalChunks: seq,
      });
      this.outgoingFiles.delete(task.transferId);
      this.callbacks.onUpdateFileTarget(task.groupId, task.peerId, {
        status: 'done',
        bytesTransferred: task.size,
        speedBps: 0,
      });
    } catch (err) {
      if (!task.cancelled) {
        this.outgoingFiles.delete(task.transferId);
        room.sendChatToPeer(task.peerId, {
          type: 'file-cancel',
          transferId: task.transferId,
          reason: err instanceof Error ? err.message : 'Сбой передачи',
        });
        this.callbacks.onUpdateFileTarget(task.groupId, task.peerId, {
          status: 'error',
          speedBps: 0,
          error: err instanceof Error ? err.message : 'Сбой передачи файла',
        });
      }
    } finally {
      if (readId) {
        task.readId = undefined;
        await window.bunker?.closeReadStream(readId).catch(() => undefined);
      }
    }
  }

  disposeAll(): void {
    for (const out of this.outgoingFiles.values()) {
      out.cancelled = true;
      if (out.readId) void window.bunker?.closeReadStream(out.readId);
    }
    this.outgoingFiles.clear();

    for (const inc of this.incomingFiles.values()) {
      inc.cancelled = true;
      window.clearTimeout(inc.stallTimer);
      inc.memoryChunks.length = 0;
      if (inc.mode === 'electron') {
        void window.bunker?.abortWriteStream(inc.transferId);
      }
    }
    this.incomingFiles.clear();
    this.incomingBlobs.clear();
    this.incomingSounds.clear();

    for (const url of this.objectUrls) {
      URL.revokeObjectURL(url);
    }
    this.objectUrls.clear();
  }
}
