import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, ensureAnonymousAuth } from './firebase';
import { buildRtcConfiguration, loadTurnSettings } from './networkConfig';
import { applySenderQuality, type VideoQualitySettings } from './mediaSettings';
import { loadVoiceBitrate, tuneOpusSdp, type VoiceBitrateKbps } from './opusSdp';
import type { ChatWireMessage } from './chatTypes';

export const MAX_ROOM_PEERS = 10;
const HEARTBEAT_INTERVAL_MS = 10_000;
const STATS_INTERVAL_MS = 1_500;
const ROOM_HEARTBEAT_EVERY = 3;
const PEER_STALE_MS = 45_000;
const ROOM_STALE_MS = 120_000;
const SIGNAL_STALE_MS = 120_000;

const FILE_FRAME_TRANSFER_BYTES = 36;
const FILE_FRAME_HEADER_BYTES = 40;
const FILE_HIGH_WATER_BYTES = 524_288; // 512 KB
const FILE_LOW_WATER_BYTES = 262_144; // 256 KB
const CHAT_HIGH_WATER_BYTES = 262_144; // 256 KB
const CHAT_LOW_WATER_BYTES = 65_536; // 64 KB
const MAX_CHAT_QUEUE_SIZE = 500;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export type PeerConnectionState = 'connecting' | 'connected' | 'disconnected' | 'failed';
export type RouteType = 'Direct P2P' | 'STUN' | 'TURN' | 'Определение...';

export type PeerNetworkStats = {
  peerId: string;
  peerName: string;
  rttMs: number | null;
  jitterMs: number | null;
  jitterBufferMs: number | null;
  voiceLatencyMs: number | null;
  packetLossPct: number | null;
  audioBitrateKbps: number;
  videoBitrateKbps: number;
  routeType: RouteType;
};

export type RoomStatus =
  | 'offline'
  | 'authenticating'
  | 'joining'
  | 'waiting'
  | 'connecting'
  | 'connected'
  | 'warning';

export type RoomRole = 'owner' | 'admin' | 'member';

export type PeerInfo = {
  id: string;
  uid: string;
  name: string;
  avatarUrl?: string;
  role?: RoomRole;
  muted?: boolean;
  cameraOn?: boolean;
  screenOn?: boolean;
  screenAudioOn?: boolean;
  chatReady?: boolean;
  fileReady?: boolean;
  connectionState: PeerConnectionState;
};

type PeerDoc = {
  id: string;
  uid: string;
  name: string;
  avatarUrl?: string;
  muted?: boolean;
  cameraOn?: boolean;
  screenOn?: boolean;
  screenAudioOn?: boolean;
  lastSeen?: unknown;
};

type RoomDoc = {
  roomId: string;
  hasPassword: boolean;
  passwordHash: string;
  createdBy: string;
  adminUids?: string[];
  kickedUids?: string[];
  forceMutedUids?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
};

type QueuedCandidate = {
  candidate: RTCIceCandidateInit;
  epoch: string;
};

type StatsPrevSnapshot = {
  timestampMs: number;
  audioBytes: number;
  videoBytes: number;
  packetsReceived: number;
  packetsLost: number;
  jitterBufferDelay: number;
  jitterBufferEmitted: number;
};

type PeerSession = {
  peer: PeerDoc;
  pc: RTCPeerConnection;
  micSender?: RTCRtpSender;
  cameraSender?: RTCRtpSender;
  screenSender?: RTCRtpSender;
  screenAudioSender?: RTCRtpSender;
  chatChannel?: RTCDataChannel;
  fileChannel?: RTCDataChannel;
  chatOpen: boolean;
  fileOpen: boolean;
  chatQueue: string[];
  chatWaiters: Array<(ok: boolean) => void>;
  fileWaiters: Array<(ok: boolean) => void>;
  stops: Unsubscribe[];
  pendingIce: QueuedCandidate[];
  localIceQueue: RTCIceCandidateInit[];
  epoch: string;
  state: PeerConnectionState;
  lastSeenMs: number;
  prevStats?: StatsPrevSnapshot;
};

type Callbacks = {
  onStatusChange?: (status: RoomStatus) => void;
  onPeersChange: (peers: PeerInfo[]) => void;
  onStatsUpdate?: (stats: PeerNetworkStats[]) => void;
  onStream: (id: string, stream: MediaStream) => void;
  onCameraStream?: (id: string, stream: MediaStream) => void;
  onScreenStream?: (id: string, stream: MediaStream) => void;
  onScreenAudioStream?: (id: string, stream: MediaStream) => void;
  onChatMessage?: (peerId: string, message: ChatWireMessage) => void;
  onFileChunk?: (peerId: string, transferId: string, seq: number, chunk: Uint8Array) => void;
  onFileChannelClosed?: (peerId: string) => void;
  onPeerLeft: (id: string) => void;
  onError: (message: string) => void;
  onKicked?: () => void;
  onForceMuted?: (muted: boolean) => void;
  onRoleChange?: (myRole: RoomRole) => void;
};

function toMillis(value: unknown): number {
  if (typeof value === 'number') return value;
  if (value && typeof (value as { toMillis?: () => number }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  return 0;
}

async function hashRoomPassword(roomId: string, password: string): Promise<string> {
  const normalized = password.trim();
  if (!normalized) return '';
  const data = new TextEncoder().encode(`bunker:${roomId}:${normalized}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function deleteSignalWithCandidates(roomId: string, pairId: string): Promise<void> {
  if (!db) return;
  const signalRef = doc(db, 'rooms', roomId, 'signals', pairId);
  for (const sub of ['offerCandidates', 'answerCandidates']) {
    const snap = await getDocs(collection(signalRef, sub)).catch(() => null);
    if (snap) {
      await Promise.allSettled(snap.docs.map((item) => deleteDoc(item.ref)));
    }
  }
  await deleteDoc(signalRef).catch(() => undefined);
}

function classifyRoute(localType?: string, remoteType?: string): RouteType {
  if (!localType && !remoteType) return 'Определение...';
  if (localType === 'relay' || remoteType === 'relay') return 'TURN';
  if (
    localType === 'srflx' ||
    remoteType === 'srflx' ||
    localType === 'prflx' ||
    remoteType === 'prflx'
  ) {
    return 'STUN';
  }
  return 'Direct P2P';
}

export class VoiceRoom {
  readonly peerId = crypto.randomUUID();
  readonly remoteStreams = new Map<string, MediaStream>();
  readonly remoteCameraStreams = new Map<string, MediaStream>();
  readonly remoteScreenStreams = new Map<string, MediaStream>();
  readonly remoteScreenAudioStreams = new Map<string, MediaStream>();

  private uid = '';
  private sessions = new Map<string, PeerSession>();
  private peerInfos = new Map<string, PeerInfo>();
  private stopMembers?: Unsubscribe;
  private stopRoomDoc?: Unsubscribe;
  private ownerUid = '';
  private adminUids = new Set<string>();
  private kickedUids = new Set<string>();
  private forceMutedUids = new Set<string>();
  private presence?: ReturnType<typeof doc>;
  private roomRef?: ReturnType<typeof doc>;
  private heartbeatTimer?: number;
  private statsTimer?: number;
  private heartbeatTick = 0;
  private clockOffsetMs = 0;
  private stopped = false;
  private readonly rtcConfig: RTCConfiguration;
  private voiceBitrateKbps: VoiceBitrateKbps;

  private cameraTrack: MediaStreamTrack | null = null;
  private cameraQuality?: VideoQualitySettings;
  private screenTrack: MediaStreamTrack | null = null;
  private screenAudioTrack: MediaStreamTrack | null = null;
  private screenQuality?: VideoQualitySettings;

  constructor(
    readonly roomId: string,
    readonly name: string,
    private stream: MediaStream,
    private callbacks: Callbacks,
    private password = '',
    private muted = false,
    voiceBitrateKbps?: VoiceBitrateKbps,
    private avatarUrl = '',
  ) {
    this.rtcConfig = buildRtcConfiguration(loadTurnSettings());
    this.voiceBitrateKbps = voiceBitrateKbps ?? loadVoiceBitrate();
  }

  private serverNow(): number {
    return Date.now() + this.clockOffsetMs;
  }

  private syncPresenceFields(fields: Record<string, unknown>): void {
    if (!this.stopped && this.presence) {
      void updateDoc(this.presence, {
        ...fields,
        lastSeen: serverTimestamp(),
      }).catch(() => undefined);
    }
  }

  getMyRole(): RoomRole {
    return this.getRoleForUid(this.uid);
  }

  getRoleForUid(targetUid: string): RoomRole {
    if (this.ownerUid && targetUid === this.ownerUid) return 'owner';
    if (this.adminUids.has(targetUid)) return 'admin';
    return 'member';
  }

  async toggleAdmin(targetUid: string): Promise<void> {
    if (!this.roomRef || this.getMyRole() !== 'owner' || !targetUid || targetUid === this.ownerUid) return;
    const next = new Set(this.adminUids);
    if (next.has(targetUid)) next.delete(targetUid);
    else next.add(targetUid);
    await updateDoc(this.roomRef, { adminUids: Array.from(next), updatedAt: serverTimestamp() }).catch(() => undefined);
  }

  async kickPeer(targetUid: string): Promise<void> {
    if (!this.roomRef || !targetUid || targetUid === this.ownerUid) return;
    const myRole = this.getMyRole();
    const targetRole = this.getRoleForUid(targetUid);
    if (myRole === 'member' || (myRole === 'admin' && targetRole !== 'member')) return;
    const next = new Set(this.kickedUids);
    next.add(targetUid);
    await updateDoc(this.roomRef, { kickedUids: Array.from(next), updatedAt: serverTimestamp() }).catch(() => undefined);
  }

  async forceMutePeer(targetUid: string, muted: boolean): Promise<void> {
    if (!this.roomRef || !targetUid || targetUid === this.ownerUid) return;
    const myRole = this.getMyRole();
    const targetRole = this.getRoleForUid(targetUid);
    if (myRole === 'member' || (myRole === 'admin' && targetRole !== 'member')) return;
    const next = new Set(this.forceMutedUids);
    if (muted) next.add(targetUid);
    else next.delete(targetUid);
    await updateDoc(this.roomRef, { forceMutedUids: Array.from(next), updatedAt: serverTimestamp() }).catch(() => undefined);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.syncPresenceFields({ muted });
  }

  setVoiceBitrate(kbps: VoiceBitrateKbps): void {
    this.voiceBitrateKbps = kbps;
  }

  async setMicTrack(track: MediaStreamTrack | null): Promise<void> {
    if (track) track.contentHint = 'speech';
    await Promise.allSettled(
      Array.from(this.sessions.values()).map((session) => session.micSender?.replaceTrack(track) ?? Promise.resolve()),
    );
  }

  async setCameraTrack(track: MediaStreamTrack | null, quality?: VideoQualitySettings): Promise<void> {
    this.cameraTrack = track;
    this.cameraQuality = quality;
    await Promise.allSettled(
      Array.from(this.sessions.values()).map(async (session) => {
        if (!session.cameraSender) return;
        await session.cameraSender.replaceTrack(track);
        if (track && quality) {
          await applySenderQuality(session.cameraSender, quality, 'camera');
        }
      }),
    );
    this.syncPresenceFields({ cameraOn: Boolean(track) });
  }

  async setScreenTracks(
    videoTrack: MediaStreamTrack | null,
    audioTrack: MediaStreamTrack | null,
    quality?: VideoQualitySettings,
  ): Promise<void> {
    this.screenTrack = videoTrack;
    if (videoTrack) {
      videoTrack.contentHint = 'motion';
    }
    this.screenAudioTrack = audioTrack;
    this.screenQuality = quality;
    await Promise.allSettled(
      Array.from(this.sessions.values()).map(async (session) => {
        if (session.screenSender) {
          await session.screenSender.replaceTrack(videoTrack);
          if (videoTrack && quality) {
            await applySenderQuality(session.screenSender, quality, 'screen');
          }
        }
        if (session.screenAudioSender) {
          await session.screenAudioSender.replaceTrack(audioTrack);
        }
      }),
    );
    this.syncPresenceFields({
      screenOn: Boolean(videoTrack),
      screenAudioOn: Boolean(audioTrack),
    });
  }

  getChatReadyPeers(): Array<{ id: string; name: string }> {
    const ready: Array<{ id: string; name: string }> = [];
    for (const [id, session] of this.sessions.entries()) {
      if (session.chatOpen && session.chatChannel?.readyState === 'open') {
        ready.push({ id, name: session.peer.name });
      }
    }
    return ready;
  }

  getAllActivePeers(): Array<{ id: string; name: string; state: PeerConnectionState }> {
    const peers: Array<{ id: string; name: string; state: PeerConnectionState }> = [];
    for (const [id, session] of this.sessions.entries()) {
      if (session.state !== 'failed') {
        peers.push({ id, name: session.peer.name, state: session.state });
      }
    }
    return peers;
  }

  async waitForChatOpen(peerId: string, timeoutMs = 10_000): Promise<boolean> {
    if (this.stopped) return false;
    const session = this.sessions.get(peerId);
    if (!session || session.state === 'failed') return false;
    if (session.chatOpen && session.chatChannel?.readyState === 'open') return true;
    if (
      session.chatChannel &&
      (session.chatChannel.readyState === 'closed' || session.chatChannel.readyState === 'closing')
    ) {
      return false;
    }

    return new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        const idx = session.chatWaiters.indexOf(done);
        if (idx >= 0) session.chatWaiters.splice(idx, 1);
        resolve(ok);
      };
      session.chatWaiters.push(done);
      const timer = window.setTimeout(() => done(false), timeoutMs);
    });
  }

  async waitForAnyChatOpen(timeoutMs = 10_000): Promise<Array<{ id: string; name: string }>> {
    const immediate = this.getChatReadyPeers();
    if (immediate.length > 0 || this.stopped) return immediate;

    const candidates = Array.from(this.sessions.entries())
      .filter(
        ([, s]) =>
          s.state !== 'failed' &&
          s.chatChannel?.readyState !== 'closed' &&
          s.chatChannel?.readyState !== 'closing',
      )
      .map(([id]) => id);

    if (candidates.length === 0) return [];

    await new Promise<void>((resolve) => {
      let finished = false;
      let pending = candidates.length;
      const finish = () => {
        if (finished) return;
        finished = true;
        resolve();
      };
      for (const peerId of candidates) {
        void this.waitForChatOpen(peerId, timeoutMs).then((ok) => {
          pending -= 1;
          if (ok || pending <= 0) finish();
        });
      }
    });

    return this.getChatReadyPeers();
  }

  async waitForFileChannelOpen(peerId: string, timeoutMs = 12_000): Promise<boolean> {
    if (this.stopped) return false;
    const session = this.sessions.get(peerId);
    if (!session || session.state === 'failed') return false;
    if (session.fileOpen && session.fileChannel?.readyState === 'open') return true;
    if (
      session.fileChannel &&
      (session.fileChannel.readyState === 'closed' || session.fileChannel.readyState === 'closing')
    ) {
      return false;
    }

    return new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        const idx = session.fileWaiters.indexOf(done);
        if (idx >= 0) session.fileWaiters.splice(idx, 1);
        resolve(ok);
      };
      session.fileWaiters.push(done);
      const timer = window.setTimeout(() => done(false), timeoutMs);
    });
  }

  private flushChatQueue(session: PeerSession): void {
    const channel = session.chatChannel;
    if (!channel || channel.readyState !== 'open' || this.stopped) return;
    while (session.chatQueue.length > 0 && channel.readyState === 'open') {
      const encoded = session.chatQueue[0];
      try {
        channel.send(encoded);
        session.chatQueue.shift();
      } catch {
        break;
      }
    }
  }

  sendChatToPeer(peerId: string, payload: ChatWireMessage, options?: { queueIfConnecting?: boolean }): boolean {
    if (this.stopped) return false;
    const session = this.sessions.get(peerId);
    if (!session) return false;
    const channel = session.chatChannel;
    const encoded = JSON.stringify(payload);

    if (channel && channel.readyState === 'open') {
      this.flushChatQueue(session);
      try {
        channel.send(encoded);
        return true;
      } catch {
        return false;
      }
    }

    const canQueue =
      (options?.queueIfConnecting ?? true) &&
      session.state !== 'failed' &&
      channel?.readyState !== 'closed' &&
      channel?.readyState !== 'closing' &&
      session.chatQueue.length < MAX_CHAT_QUEUE_SIZE;

    if (canQueue) {
      session.chatQueue.push(encoded);
      return true;
    }
    return false;
  }

  broadcastChat(payload: ChatWireMessage, options?: { queueIfConnecting?: boolean }): string[] {
    const sentTo: string[] = [];
    for (const peerId of this.sessions.keys()) {
      if (this.sendChatToPeer(peerId, payload, options)) {
        sentTo.push(peerId);
      }
    }
    return sentTo;
  }

  async waitForChatBufferLow(peerId: string): Promise<boolean> {
    const session = this.sessions.get(peerId);
    const channel = session?.chatChannel;
    if (!channel || channel.readyState !== 'open' || this.stopped) return false;
    if (channel.bufferedAmount <= CHAT_HIGH_WATER_BYTES) return true;

    channel.bufferedAmountLowThreshold = CHAT_LOW_WATER_BYTES;
    return new Promise<boolean>((resolve) => {
      let finished = false;
      const done = (ok: boolean) => {
        if (finished) return;
        finished = true;
        window.clearInterval(poll);
        channel.removeEventListener('bufferedamountlow', onLow);
        channel.removeEventListener('close', onClose);
        channel.removeEventListener('error', onClose);
        resolve(ok);
      };
      const onLow = () => done(channel.readyState === 'open' && !this.stopped);
      const onClose = () => done(false);
      channel.addEventListener('bufferedamountlow', onLow);
      channel.addEventListener('close', onClose);
      channel.addEventListener('error', onClose);
      const poll = window.setInterval(() => {
        if (this.stopped || channel.readyState !== 'open') done(false);
        else if (channel.bufferedAmount <= CHAT_LOW_WATER_BYTES) done(true);
      }, 60);
    });
  }

  getMaxFileChunkSize(peerId: string): number {
    const session = this.sessions.get(peerId);
    const maxMessage = session?.pc.sctp?.maxMessageSize;
    if (!maxMessage || !Number.isFinite(maxMessage)) return 65_536;
    return Math.min(65_536, Math.max(16_384, maxMessage - 1024));
  }

  isFileChannelOpen(peerId: string): boolean {
    const session = this.sessions.get(peerId);
    return Boolean(session?.fileOpen && session.fileChannel?.readyState === 'open' && !this.stopped);
  }

  async waitForFileBufferLow(peerId: string): Promise<boolean> {
    const session = this.sessions.get(peerId);
    const channel = session?.fileChannel;
    if (!channel || channel.readyState !== 'open' || this.stopped) return false;
    if (channel.bufferedAmount <= FILE_HIGH_WATER_BYTES) return true;

    channel.bufferedAmountLowThreshold = FILE_LOW_WATER_BYTES;
    return new Promise<boolean>((resolve) => {
      let finished = false;
      const done = (ok: boolean) => {
        if (finished) return;
        finished = true;
        window.clearInterval(poll);
        channel.removeEventListener('bufferedamountlow', onLow);
        channel.removeEventListener('close', onClose);
        channel.removeEventListener('error', onClose);
        resolve(ok);
      };
      const onLow = () => done(channel.readyState === 'open' && !this.stopped);
      const onClose = () => done(false);
      channel.addEventListener('bufferedamountlow', onLow);
      channel.addEventListener('close', onClose);
      channel.addEventListener('error', onClose);
      const poll = window.setInterval(() => {
        if (this.stopped || channel.readyState !== 'open') done(false);
        else if (channel.bufferedAmount <= FILE_LOW_WATER_BYTES) done(true);
      }, 100);
    });
  }

  sendFileChunk(peerId: string, transferId: string, seq: number, chunk: Uint8Array): boolean {
    const session = this.sessions.get(peerId);
    const channel = session?.fileChannel;
    if (!channel || channel.readyState !== 'open' || this.stopped) return false;

    const frame = new Uint8Array(FILE_FRAME_HEADER_BYTES + chunk.byteLength);
    const idBytes = textEncoder.encode(
      transferId.slice(0, FILE_FRAME_TRANSFER_BYTES).padEnd(FILE_FRAME_TRANSFER_BYTES, ' '),
    );
    frame.set(idBytes.subarray(0, FILE_FRAME_TRANSFER_BYTES), 0);
    const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
    view.setUint32(FILE_FRAME_TRANSFER_BYTES, seq, false);
    frame.set(chunk, FILE_FRAME_HEADER_BYTES);

    try {
      channel.send(frame);
      return true;
    } catch {
      return false;
    }
  }

  async join(): Promise<void> {
    if (!db) {
      throw new Error('Firebase не настроен. Заполните firebase-config.js перед подключением.');
    }

    this.callbacks.onStatusChange?.('authenticating');
    this.uid = await ensureAnonymousAuth();
    if (this.stopped) return;

    this.callbacks.onStatusChange?.('joining');
    const roomRef = doc(db, 'rooms', this.roomId);
    this.roomRef = roomRef;
    const passwordHash = await hashRoomPassword(this.roomId, this.password);
    const hasPassword = Boolean(passwordHash);

    const [roomSnap, peersSnap] = await Promise.all([
      getDoc(roomRef),
      getDocs(collection(roomRef, 'peers')),
    ]);
    if (this.stopped) return;

    const roomData = roomSnap.exists() ? (roomSnap.data({ serverTimestamps: 'estimate' }) as RoomDoc) : null;
    const roomUpdatedMs = roomData ? toMillis(roomData.updatedAt) : 0;
    const refNow = Math.max(Date.now(), roomUpdatedMs);
    const isRoomExpired = roomData ? roomUpdatedMs > 0 && refNow - roomUpdatedMs > ROOM_STALE_MS : false;

    const activePeers: PeerDoc[] = [];
    const stalePeerIds: string[] = [];
    for (const item of peersSnap.docs) {
      const data = item.data({ serverTimestamps: 'estimate' }) as PeerDoc;
      const lastSeenMs = toMillis(data.lastSeen);
      const isStale = lastSeenMs > 0 && refNow - lastSeenMs > PEER_STALE_MS;
      if (isStale) {
        stalePeerIds.push(item.id);
        void deleteDoc(item.ref).catch(() => undefined);
      } else {
        activePeers.push(data);
      }
    }

    if (roomData && !isRoomExpired && activePeers.length > 0) {
      if (roomData.hasPassword) {
        if (!passwordHash) {
          throw new Error('Для входа в эту комнату требуется пароль.');
        }
        if (roomData.passwordHash !== passwordHash) {
          throw new Error('Неверный пароль комнаты.');
        }
      }
      if (activePeers.length >= MAX_ROOM_PEERS) {
        throw new Error(`Комната заполнена (максимум ${MAX_ROOM_PEERS} участника).`);
      }
      await updateDoc(roomRef, {
        updatedAt: serverTimestamp(),
      });
    } else if (!roomData) {
      await setDoc(roomRef, {
        roomId: this.roomId,
        hasPassword,
        passwordHash,
        createdBy: this.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      if (isRoomExpired || roomData.createdBy === this.uid || !roomData.hasPassword) {
        if (roomData.createdBy === this.uid || !roomData.hasPassword) {
          await deleteDoc(roomRef).catch(() => undefined);
        }
        await setDoc(roomRef, {
          roomId: this.roomId,
          hasPassword,
          passwordHash,
          createdBy: this.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        if (roomData.hasPassword && roomData.passwordHash !== passwordHash) {
          throw new Error(passwordHash ? 'Неверный пароль комнаты.' : 'Для входа в эту комнату требуется пароль.');
        }
        await updateDoc(roomRef, { updatedAt: serverTimestamp() });
      }
    }

    this.presence = doc(collection(roomRef, 'peers'), this.peerId);
    await setDoc(this.presence, {
      id: this.peerId,
      uid: this.uid,
      name: this.name,
      avatarUrl: this.avatarUrl || '',
      muted: this.muted,
      cameraOn: Boolean(this.cameraTrack),
      screenOn: Boolean(this.screenTrack),
      screenAudioOn: Boolean(this.screenAudioTrack),
      passwordHash,
      lastSeen: serverTimestamp(),
    });

    const serverSelf = await getDocFromServer(this.presence).catch(() => null);
    if (serverSelf?.exists()) {
      const serverMs = toMillis(serverSelf.data()?.lastSeen);
      if (serverMs > 0) {
        this.clockOffsetMs = serverMs - Date.now();
      }
    }

    void this.cleanupStaleSignals(stalePeerIds);

    this.ownerUid = roomData && !isRoomExpired && roomData.createdBy ? roomData.createdBy : this.uid;
    this.adminUids = new Set(roomData?.adminUids ?? []);
    this.kickedUids = new Set(roomData?.kickedUids ?? []);
    this.forceMutedUids = new Set(roomData?.forceMutedUids ?? []);
    this.callbacks.onRoleChange?.(this.getMyRole());

    this.stopRoomDoc = onSnapshot(roomRef, (snap) => {
      if (this.stopped || !snap.exists()) return;
      const d = snap.data() as Partial<RoomDoc>;
      if (d.createdBy) this.ownerUid = d.createdBy;
      this.adminUids = new Set(d.adminUids ?? []);
      this.kickedUids = new Set(d.kickedUids ?? []);
      const prevForced = this.forceMutedUids.has(this.uid);
      this.forceMutedUids = new Set(d.forceMutedUids ?? []);
      const nowForced = this.forceMutedUids.has(this.uid);
      this.callbacks.onRoleChange?.(this.getMyRole());
      if (this.kickedUids.has(this.uid)) {
        this.callbacks.onKicked?.();
        return;
      }
      if (nowForced !== prevForced && nowForced) {
        this.callbacks.onForceMuted?.(true);
      }
      this.emitPeersAndStatus();
    });

    this.callbacks.onStatusChange?.('waiting');
    this.stopMembers = onSnapshot(
      collection(roomRef, 'peers'),
      (snapshot) => {
        if (this.stopped) return;
        const now = this.serverNow();
        const others: PeerDoc[] = [];

        for (const item of snapshot.docs) {
          const member = item.data({ serverTimestamps: 'estimate' }) as PeerDoc;
          if (member.id === this.peerId) {
            if (!item.metadata.hasPendingWrites) {
              const mineMs = toMillis(member.lastSeen);
              if (mineMs > 0) this.clockOffsetMs = mineMs - Date.now();
            }
            continue;
          }
          const lastSeenMs = toMillis(member.lastSeen);
          if (lastSeenMs > 0 && now - lastSeenMs > PEER_STALE_MS) {
            void deleteDoc(item.ref).catch(() => undefined);
            continue;
          }
          others.push(member);
        }

        const limitedOthers = others.slice(0, MAX_ROOM_PEERS - 1);
        const activeIds = new Set(limitedOthers.map((p) => p.id));

        for (const id of [...this.sessions.keys()]) {
          if (!activeIds.has(id)) {
            this.remove(id);
          }
        }

        for (const peer of limitedOthers) {
          const session = this.sessions.get(peer.id);
          const lastSeenMs = toMillis(peer.lastSeen) || now;
          if (session) {
            session.peer = peer;
            session.lastSeenMs = lastSeenMs;
          }
          this.peerInfos.set(peer.id, {
            id: peer.id,
            uid: peer.uid,
            name: peer.name,
            avatarUrl: typeof peer.avatarUrl === 'string' ? peer.avatarUrl : undefined,
            muted: Boolean(peer.muted),
            cameraOn: Boolean(peer.cameraOn),
            screenOn: Boolean(peer.screenOn),
            screenAudioOn: Boolean(peer.screenAudioOn),
            chatReady: Boolean(session?.chatOpen && session.chatChannel?.readyState === 'open'),
            fileReady: Boolean(session?.fileOpen && session.fileChannel?.readyState === 'open'),
            connectionState: session?.state ?? 'connecting',
          });
          if (!session) {
            void this.connect(peer, lastSeenMs);
          }
        }

        this.emitPeersAndStatus();
      },
      (error) => this.callbacks.onError(error.message),
    );

    this.heartbeatTimer = window.setInterval(() => {
      void this.runHeartbeat();
    }, HEARTBEAT_INTERVAL_MS);

    this.statsTimer = window.setInterval(() => {
      void this.collectNetworkStats();
    }, STATS_INTERVAL_MS);
  }

  private async collectNetworkStats(): Promise<void> {
    if (this.stopped || !this.callbacks.onStatsUpdate) return;
    if (this.sessions.size === 0) {
      this.callbacks.onStatsUpdate([]);
      return;
    }

    const nowMs = performance.now();
    const results: PeerNetworkStats[] = [];

    for (const [peerId, session] of this.sessions.entries()) {
      try {
        const report = await session.pc.getStats();
        let activePair: Record<string, unknown> | null = null;
        const localCandidates = new Map<string, string>();
        const remoteCandidates = new Map<string, string>();

        let audioBytes = 0;
        let videoBytes = 0;
        let packetsReceived = 0;
        let packetsLost = 0;
        let jitterMs: number | null = null;
        let jitterBufferDelay = 0;
        let jitterBufferEmitted = 0;

        report.forEach((stat) => {
          const rec = stat as unknown as Record<string, unknown>;
          if (rec.type === 'local-candidate' && typeof rec.id === 'string' && typeof rec.candidateType === 'string') {
            localCandidates.set(rec.id, rec.candidateType);
          } else if (
            rec.type === 'remote-candidate' &&
            typeof rec.id === 'string' &&
            typeof rec.candidateType === 'string'
          ) {
            remoteCandidates.set(rec.id, rec.candidateType);
          } else if (rec.type === 'candidate-pair') {
            if (rec.nominated === true || (rec.state === 'succeeded' && !activePair)) {
              activePair = rec;
            }
          } else if (rec.type === 'inbound-rtp') {
            const mediaKind = rec.kind ?? rec.mediaType;
            const bytes = typeof rec.bytesReceived === 'number' ? rec.bytesReceived : 0;
            if (mediaKind === 'audio') {
              audioBytes += bytes;
              if (typeof rec.jitter === 'number') {
                jitterMs = Math.round(rec.jitter * 1000);
              }
              if (typeof rec.jitterBufferDelay === 'number') {
                jitterBufferDelay += rec.jitterBufferDelay;
              }
              if (typeof rec.jitterBufferEmittedCount === 'number') {
                jitterBufferEmitted += rec.jitterBufferEmittedCount;
              }
            } else if (mediaKind === 'video') {
              videoBytes += bytes;
            }
            if (typeof rec.packetsReceived === 'number') packetsReceived += rec.packetsReceived;
            if (typeof rec.packetsLost === 'number') packetsLost += Math.max(0, rec.packetsLost);
          } else if (rec.type === 'outbound-rtp') {
            const mediaKind = rec.kind ?? rec.mediaType;
            const bytes = typeof rec.bytesSent === 'number' ? rec.bytesSent : 0;
            if (mediaKind === 'audio') audioBytes += bytes;
            else if (mediaKind === 'video') videoBytes += bytes;
          }
        });

        let rttMs: number | null = null;
        let routeType: RouteType = 'Определение...';
        if (activePair) {
          const rttSec = (activePair as Record<string, unknown>).currentRoundTripTime;
          if (typeof rttSec === 'number') {
            rttMs = Math.round(rttSec * 1000);
          }
          const localId = (activePair as Record<string, unknown>).localCandidateId;
          const remoteId = (activePair as Record<string, unknown>).remoteCandidateId;
          routeType = classifyRoute(
            typeof localId === 'string' ? localCandidates.get(localId) : undefined,
            typeof remoteId === 'string' ? remoteCandidates.get(remoteId) : undefined,
          );
        }

        let audioBitrateKbps = 0;
        let videoBitrateKbps = 0;
        let packetLossPct: number | null = null;
        let jitterBufferMs: number | null = null;

        if (session.prevStats) {
          const elapsedSec = Math.max(0.1, (nowMs - session.prevStats.timestampMs) / 1000);
          const audioDelta = Math.max(0, audioBytes - session.prevStats.audioBytes);
          const videoDelta = Math.max(0, videoBytes - session.prevStats.videoBytes);
          audioBitrateKbps = Math.round((audioDelta * 8) / elapsedSec / 1000);
          videoBitrateKbps = Math.round((videoDelta * 8) / elapsedSec / 1000);

          const rxDelta = Math.max(0, packetsReceived - session.prevStats.packetsReceived);
          const lostDelta = Math.max(0, packetsLost - session.prevStats.packetsLost);
          const totalPkts = rxDelta + lostDelta;
          packetLossPct = totalPkts > 0 ? Math.round((lostDelta / totalPkts) * 1000) / 10 : 0;

          const jbDelayDelta = Math.max(0, jitterBufferDelay - session.prevStats.jitterBufferDelay);
          const jbEmittedDelta = Math.max(0, jitterBufferEmitted - session.prevStats.jitterBufferEmitted);
          if (jbEmittedDelta > 0) {
            jitterBufferMs = Math.round((jbDelayDelta / jbEmittedDelta) * 1000);
          }
        }

        if (jitterBufferMs === null && jitterBufferEmitted > 0) {
          jitterBufferMs = Math.round((jitterBufferDelay / jitterBufferEmitted) * 1000);
        }

        const voiceLatencyMs =
          rttMs !== null ? Math.round(rttMs / 2 + (jitterBufferMs ?? jitterMs ?? 0) + 20) : null;

        session.prevStats = {
          timestampMs: nowMs,
          audioBytes,
          videoBytes,
          packetsReceived,
          packetsLost,
          jitterBufferDelay,
          jitterBufferEmitted,
        };

        results.push({
          peerId,
          peerName: session.peer.name,
          rttMs,
          jitterMs,
          jitterBufferMs,
          voiceLatencyMs,
          packetLossPct,
          audioBitrateKbps,
          videoBitrateKbps,
          routeType,
        });
      } catch {
        // Ignore transient getStats error during teardown
      }
    }

    if (!this.stopped) {
      this.callbacks.onStatsUpdate(results);
    }
  }

  private async cleanupStaleSignals(stalePeerIds: string[]): Promise<void> {
    if (!db) return;
    const signalsSnap = await getDocs(collection(db, 'rooms', this.roomId, 'signals')).catch(() => null);
    if (!signalsSnap) return;
    const now = this.serverNow();
    const staleSet = new Set(stalePeerIds);
    for (const sig of signalsSnap.docs) {
      const data = sig.data({ serverTimestamps: 'estimate' });
      const updatedMs = toMillis(data.updatedAt);
      const pairParts = sig.id.split('_');
      const referencesStale = pairParts.some((id) => staleSet.has(id));
      const isExpired = updatedMs > 0 && now - updatedMs > SIGNAL_STALE_MS;
      if (referencesStale || isExpired) {
        void deleteSignalWithCandidates(this.roomId, sig.id);
      }
    }
  }

  private async runHeartbeat(): Promise<void> {
    if (this.stopped || !this.presence || !this.roomRef) return;
    this.heartbeatTick += 1;

    void updateDoc(this.presence, {
      lastSeen: serverTimestamp(),
      muted: this.muted,
      cameraOn: Boolean(this.cameraTrack),
      screenOn: Boolean(this.screenTrack),
      screenAudioOn: Boolean(this.screenAudioTrack),
    }).catch(() => undefined);

    if (this.heartbeatTick % ROOM_HEARTBEAT_EVERY === 0) {
      void updateDoc(this.roomRef, {
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }

    const now = this.serverNow();
    for (const [id, session] of this.sessions.entries()) {
      if (now - session.lastSeenMs > PEER_STALE_MS) {
        if (db) {
          void deleteDoc(doc(db, 'rooms', this.roomId, 'peers', id)).catch(() => undefined);
        }
        this.remove(id);
      }
    }
  }

  private emitPeersAndStatus(): void {
    const list = Array.from(this.peerInfos.values()).map((p) => ({
      ...p,
      role: this.getRoleForUid(p.uid),
    }));
    this.callbacks.onPeersChange(list);
    if (this.stopped) {
      this.callbacks.onStatusChange?.('offline');
      return;
    }
    if (list.length === 0) {
      this.callbacks.onStatusChange?.('waiting');
      return;
    }
    if (list.some((p) => p.connectionState === 'failed')) {
      this.callbacks.onStatusChange?.('warning');
      return;
    }
    if (list.every((p) => p.connectionState === 'connected')) {
      this.callbacks.onStatusChange?.('connected');
      return;
    }
    this.callbacks.onStatusChange?.('connecting');
  }

  private updatePeerState(id: string, state: PeerConnectionState): void {
    const session = this.sessions.get(id);
    if (!session) return;
    session.state = state;
    if (state === 'failed') {
      session.chatQueue.length = 0;
      session.chatWaiters.splice(0).forEach((fn) => fn(false));
      session.fileWaiters.splice(0).forEach((fn) => fn(false));
    }
    const info = this.peerInfos.get(id);
    if (info) {
      this.peerInfos.set(id, {
        ...info,
        connectionState: state,
        chatReady: Boolean(session.chatOpen && session.chatChannel?.readyState === 'open'),
        fileReady: Boolean(session.fileOpen && session.fileChannel?.readyState === 'open'),
      });
    }
    this.emitPeersAndStatus();
  }

  private attachChatChannel(peerId: string, session: PeerSession, channel: RTCDataChannel): void {
    session.chatChannel = channel;
    channel.binaryType = 'arraybuffer';
    channel.bufferedAmountLowThreshold = CHAT_LOW_WATER_BYTES;

    const markOpen = () => {
      if (this.stopped) return;
      session.chatOpen = true;
      this.flushChatQueue(session);
      session.chatWaiters.splice(0).forEach((fn) => fn(true));
      const info = this.peerInfos.get(peerId);
      if (info) {
        this.peerInfos.set(peerId, { ...info, chatReady: true });
        this.emitPeersAndStatus();
      }
    };

    const markClosed = () => {
      session.chatOpen = false;
      session.chatQueue.length = 0;
      session.chatWaiters.splice(0).forEach((fn) => fn(false));
      const info = this.peerInfos.get(peerId);
      if (info) {
        this.peerInfos.set(peerId, { ...info, chatReady: false });
        this.emitPeersAndStatus();
      }
    };

    channel.onopen = markOpen;
    channel.onclose = markClosed;
    channel.onerror = markClosed;
    channel.onmessage = (event) => {
      if (this.stopped || typeof event.data !== 'string') return;
      try {
        const parsed = JSON.parse(event.data) as ChatWireMessage;
        this.callbacks.onChatMessage?.(peerId, parsed);
      } catch {
        // Ignore malformed chat packet
      }
    };

    if (channel.readyState === 'open') {
      markOpen();
    } else if (channel.readyState === 'closed' || channel.readyState === 'closing') {
      markClosed();
    }
  }

  private attachFileChannel(peerId: string, session: PeerSession, channel: RTCDataChannel): void {
    session.fileChannel = channel;
    channel.binaryType = 'arraybuffer';
    channel.bufferedAmountLowThreshold = FILE_LOW_WATER_BYTES;

    const markOpen = () => {
      if (this.stopped) return;
      session.fileOpen = true;
      session.fileWaiters.splice(0).forEach((fn) => fn(true));
      const info = this.peerInfos.get(peerId);
      if (info) {
        this.peerInfos.set(peerId, { ...info, fileReady: true });
        this.emitPeersAndStatus();
      }
    };

    const markClosed = () => {
      session.fileOpen = false;
      session.fileWaiters.splice(0).forEach((fn) => fn(false));
      const info = this.peerInfos.get(peerId);
      if (info) {
        this.peerInfos.set(peerId, { ...info, fileReady: false });
        this.emitPeersAndStatus();
      }
      this.callbacks.onFileChannelClosed?.(peerId);
    };

    channel.onopen = markOpen;
    channel.onclose = markClosed;
    channel.onerror = markClosed;
    channel.onmessage = (event) => {
      if (this.stopped || !(event.data instanceof ArrayBuffer)) return;
      if (event.data.byteLength < FILE_FRAME_HEADER_BYTES) return;
      const bytes = new Uint8Array(event.data);
      const transferId = textDecoder.decode(bytes.subarray(0, FILE_FRAME_TRANSFER_BYTES)).trim();
      const view = new DataView(event.data);
      const seq = view.getUint32(FILE_FRAME_TRANSFER_BYTES, false);
      const payload = bytes.subarray(FILE_FRAME_HEADER_BYTES);
      this.callbacks.onFileChunk?.(peerId, transferId, seq, payload);
    };

    if (channel.readyState === 'open') {
      markOpen();
    } else if (channel.readyState === 'closed' || channel.readyState === 'closing') {
      markClosed();
    }
  }

  private async applyLocalSenders(session: PeerSession): Promise<void> {
    const micTrack = this.stream.getAudioTracks()[0] ?? null;
    if (micTrack) micTrack.contentHint = 'speech';
    if (session.micSender) {
      await session.micSender.replaceTrack(micTrack).catch(() => undefined);
    }
    if (session.cameraSender && this.cameraTrack) {
      await session.cameraSender.replaceTrack(this.cameraTrack).catch(() => undefined);
      if (this.cameraQuality) {
        await applySenderQuality(session.cameraSender, this.cameraQuality, 'camera');
      }
    }
    if (session.screenSender && this.screenTrack) {
      await session.screenSender.replaceTrack(this.screenTrack).catch(() => undefined);
      if (this.screenQuality) {
        await applySenderQuality(session.screenSender, this.screenQuality, 'screen');
      }
    }
    if (session.screenAudioSender && this.screenAudioTrack) {
      await session.screenAudioSender.replaceTrack(this.screenAudioTrack).catch(() => undefined);
    }
  }

  private async setLocalDescriptionTuned(
    pc: RTCPeerConnection,
    desc: RTCSessionDescriptionInit,
  ): Promise<RTCSessionDescriptionInit> {
    const tunedSdp = desc.sdp ? tuneOpusSdp(desc.sdp, this.voiceBitrateKbps) : desc.sdp;
    const tunedDesc: RTCSessionDescriptionInit = { type: desc.type, sdp: tunedSdp };
    try {
      await pc.setLocalDescription(tunedDesc);
      return tunedDesc;
    } catch {
      await pc.setLocalDescription(desc);
      return desc;
    }
  }

  private async setRemoteDescriptionTuned(
    pc: RTCPeerConnection,
    desc: RTCSessionDescriptionInit,
  ): Promise<void> {
    const tunedSdp = desc.sdp ? tuneOpusSdp(desc.sdp, this.voiceBitrateKbps) : desc.sdp;
    try {
      await pc.setRemoteDescription({ type: desc.type, sdp: tunedSdp });
    } catch {
      await pc.setRemoteDescription(desc);
    }
  }

  private async connect(peer: PeerDoc, lastSeenMs: number): Promise<void> {
    if (this.stopped || this.sessions.has(peer.id) || !db) return;

    // Deterministic initiator rule: strictly smaller peerId creates the offer
    const initiator = this.peerId < peer.id;
    const pairId = [this.peerId, peer.id].sort().join('_');
    const signalRef = doc(db, 'rooms', this.roomId, 'signals', pairId);

    const pc = new RTCPeerConnection(this.rtcConfig);
    const epoch = initiator ? crypto.randomUUID() : '';
    const session: PeerSession = {
      peer,
      pc,
      chatOpen: false,
      fileOpen: false,
      chatQueue: [],
      chatWaiters: [],
      fileWaiters: [],
      stops: [],
      pendingIce: [],
      localIceQueue: [],
      epoch,
      state: 'connecting',
      lastSeenMs,
    };
    this.sessions.set(peer.id, session);

    pc.ontrack = (event) => {
      const slotIndex = pc.getTransceivers().indexOf(event.transceiver);
      const stream = new MediaStream([event.track]);
      if (slotIndex === 0) {
        this.remoteStreams.set(peer.id, stream);
        this.callbacks.onStream(peer.id, stream);
      } else if (slotIndex === 1) {
        this.remoteCameraStreams.set(peer.id, stream);
        this.callbacks.onCameraStream?.(peer.id, stream);
      } else if (slotIndex === 2) {
        this.remoteScreenStreams.set(peer.id, stream);
        this.callbacks.onScreenStream?.(peer.id, stream);
      } else if (slotIndex === 3) {
        this.remoteScreenAudioStreams.set(peer.id, stream);
        this.callbacks.onScreenAudioStream?.(peer.id, stream);
      }
    };

    const syncConnectionState = () => {
      if (this.stopped) return;
      const cs = pc.connectionState;
      const ics = pc.iceConnectionState;
      if (cs === 'connected' || ics === 'connected' || ics === 'completed') {
        this.updatePeerState(peer.id, 'connected');
      } else if (cs === 'failed' || ics === 'failed') {
        this.updatePeerState(peer.id, 'failed');
        this.callbacks.onError(
          `Связь с ${peer.name} заблокирована NAT/файрволом. Проверьте сеть или укажите свой TURN-сервер в Настройки → Сеть.`,
        );
      } else if (cs === 'disconnected' || ics === 'disconnected') {
        this.updatePeerState(peer.id, 'disconnected');
      } else {
        this.updatePeerState(peer.id, 'connecting');
      }
    };

    pc.onconnectionstatechange = syncConnectionState;
    pc.oniceconnectionstatechange = syncConnectionState;

    const localCandidatesCol = collection(signalRef, initiator ? 'offerCandidates' : 'answerCandidates');
    pc.onicecandidate = ({ candidate }) => {
      if (!candidate || this.stopped) return;
      const json = candidate.toJSON();
      if (!session.epoch) {
        session.localIceQueue.push(json);
        return;
      }
      void addDoc(localCandidatesCol, { ...json, epoch: session.epoch }).catch((error) =>
        this.callbacks.onError(String(error)),
      );
    };

    if (initiator) {
      this.attachChatChannel(peer.id, session, pc.createDataChannel('chat', { ordered: true }));
      this.attachFileChannel(peer.id, session, pc.createDataChannel('files', { ordered: true }));

      const micTrack = this.stream.getAudioTracks()[0] ?? null;
      if (micTrack) micTrack.contentHint = 'speech';
      const micTransceiver = pc.addTransceiver(micTrack || 'audio', { direction: 'sendrecv' });
      const camTransceiver = pc.addTransceiver('video', { direction: 'sendrecv' });
      const screenTransceiver = pc.addTransceiver('video', { direction: 'sendrecv' });
      const screenAudioTransceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });

      session.micSender = micTransceiver.sender;
      session.cameraSender = camTransceiver.sender;
      session.screenSender = screenTransceiver.sender;
      session.screenAudioSender = screenAudioTransceiver.sender;
      await this.applyLocalSenders(session);

      const oldSignal = await getDoc(signalRef);
      if (oldSignal.exists()) {
        await deleteSignalWithCandidates(this.roomId, pairId);
      }
      if (this.stopped) return;

      const rawOffer = await pc.createOffer();
      const tunedOffer = await this.setLocalDescriptionTuned(pc, rawOffer);
      await setDoc(signalRef, {
        epoch: session.epoch,
        participantUids: [this.uid, peer.uid],
        offer: { type: tunedOffer.type, sdp: tunedOffer.sdp },
        updatedAt: serverTimestamp(),
      });

      session.stops.push(
        onSnapshot(signalRef, (snapshot) => {
          const data = snapshot.data();
          if (!data || data.epoch !== session.epoch) return;
          const answer = data.answer as RTCSessionDescriptionInit | undefined;
          if (answer && !pc.currentRemoteDescription && !this.stopped) {
            void this.setRemoteDescriptionTuned(pc, answer)
              .then(() => this.flushIce(session))
              .catch((error) => this.callbacks.onError(String(error)));
          }
        }),
      );
      session.stops.push(this.watchCandidates(signalRef, 'answerCandidates', session));
    } else {
      pc.ondatachannel = (event) => {
        if (event.channel.label === 'chat') {
          this.attachChatChannel(peer.id, session, event.channel);
        } else if (event.channel.label === 'files') {
          this.attachFileChannel(peer.id, session, event.channel);
        }
      };

      session.stops.push(
        onSnapshot(signalRef, (snapshot) => {
          const data = snapshot.data();
          const offer = data?.offer as RTCSessionDescriptionInit | undefined;
          if (!offer || pc.currentRemoteDescription || this.stopped) return;
          session.epoch = typeof data?.epoch === 'string' ? data.epoch : '';
          void (async () => {
            await this.setRemoteDescriptionTuned(pc, offer);
            const transceivers = pc.getTransceivers();
            for (const transceiver of transceivers) {
              transceiver.direction = 'sendrecv';
            }
            session.micSender = transceivers[0]?.sender;
            session.cameraSender = transceivers[1]?.sender;
            session.screenSender = transceivers[2]?.sender;
            session.screenAudioSender = transceivers[3]?.sender;
            await this.applyLocalSenders(session);

            await this.flushIce(session);
            const rawAnswer = await pc.createAnswer();
            const tunedAnswer = await this.setLocalDescriptionTuned(pc, rawAnswer);
            await updateDoc(signalRef, {
              answer: { type: tunedAnswer.type, sdp: tunedAnswer.sdp },
              updatedAt: serverTimestamp(),
            });
            const queued = session.localIceQueue.splice(0);
            for (const item of queued) {
              await addDoc(localCandidatesCol, { ...item, epoch: session.epoch });
            }
          })().catch((error) => this.callbacks.onError(String(error)));
        }),
      );
      session.stops.push(this.watchCandidates(signalRef, 'offerCandidates', session));
    }
  }

  private watchCandidates(
    signalRef: ReturnType<typeof doc>,
    path: 'offerCandidates' | 'answerCandidates',
    session: PeerSession,
  ): Unsubscribe {
    return onSnapshot(collection(signalRef, path), (snapshot) => {
      snapshot
        .docChanges()
        .filter((change) => change.type === 'added')
        .forEach((change) => {
          const data = change.doc.data() as RTCIceCandidateInit & { epoch?: string };
          const candidateEpoch = typeof data.epoch === 'string' ? data.epoch : '';
          if (session.epoch && candidateEpoch && candidateEpoch !== session.epoch) {
            return;
          }
          const candidate: RTCIceCandidateInit = {
            candidate: data.candidate,
            sdpMid: data.sdpMid,
            sdpMLineIndex: data.sdpMLineIndex,
            usernameFragment: data.usernameFragment,
          };
          if (session.pc.remoteDescription) {
            void session.pc.addIceCandidate(candidate).catch((error) => this.callbacks.onError(String(error)));
          } else {
            session.pendingIce.push({ candidate, epoch: candidateEpoch });
          }
        });
    });
  }

  private async flushIce(session: PeerSession): Promise<void> {
    const pending = session.pendingIce.splice(0);
    for (const item of pending) {
      if (session.epoch && item.epoch && item.epoch !== session.epoch) continue;
      await session.pc.addIceCandidate(item.candidate);
    }
  }

  private remove(id: string): void {
    const session = this.sessions.get(id);
    if (!session) return;
    session.chatQueue.length = 0;
    session.chatWaiters.splice(0).forEach((fn) => fn(false));
    session.fileWaiters.splice(0).forEach((fn) => fn(false));
    session.stops.forEach((stop) => stop());
    session.chatChannel?.close();
    session.fileChannel?.close();
    session.pc.close();
    this.sessions.delete(id);
    this.peerInfos.delete(id);
    this.remoteStreams.delete(id);
    this.remoteCameraStreams.delete(id);
    this.remoteScreenStreams.delete(id);
    this.remoteScreenAudioStreams.delete(id);
    this.callbacks.onFileChannelClosed?.(id);
    this.callbacks.onPeerLeft(id);
    this.emitPeersAndStatus();
  }

  async leave(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    if (this.heartbeatTimer !== undefined) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = undefined;
    }
    if (this.statsTimer !== undefined) {
      window.clearInterval(this.statsTimer);
      this.statsTimer = undefined;
    }
    this.stopMembers?.();
    this.stopRoomDoc?.();

    const peerIds = [...this.sessions.keys()];
    for (const id of peerIds) {
      this.remove(id);
    }

    await Promise.allSettled(
      peerIds.map((id) => deleteSignalWithCandidates(this.roomId, [this.peerId, id].sort().join('_'))),
    );

    if (this.presence) {
      await deleteDoc(this.presence).catch(() => undefined);
    }

    if (this.roomRef) {
      const remaining = await getDocs(collection(this.roomRef, 'peers')).catch(() => null);
      if (remaining && remaining.empty) {
        await deleteDoc(this.roomRef).catch(() => undefined);
      }
    }

    this.callbacks.onStatsUpdate?.([]);
    this.callbacks.onStatusChange?.('offline');
  }
}

export function createRoomId(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (byte) => alphabet[byte % alphabet.length]).join('');
}
