import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MAX_ROOM_PEERS,
  VoiceRoom,
  createRoomId,
  type PeerInfo,
  type PeerNetworkStats,
  type RoomRole,
  type RoomStatus,
} from './services/webrtc';
import {
  ensureAnonymousAuth,
  isFirebaseConfigured,
  signInAsGuest,
  signInWithGoogleAccount,
  signOutToGuest,
  subscribeAuthUser,
  type AuthUserInfo,
} from './services/firebase';
import { loadTurnSettings, type TurnSettings } from './services/networkConfig';
import {
  applyVideoTrackQuality,
  getResolutionSpec,
  loadCameraPreferences,
  loadScreenPreferences,
  readActualVideoSettings,
  saveCameraPreferences,
  saveScreenPreferences,
  type ActualVideoSettings,
  type CameraPreferences,
  type ScreenSharePreferences,
} from './services/mediaSettings';
import {
  applySinkIdToElement,
  deviceExists,
  enumerateAudioDevices,
  formatAcceleratorLabel,
  loadAudioPreferences,
  loadEqualizerSettings,
  resolveActiveOutputDevice,
  saveAudioPreferences,
  saveEqualizerSettings,
  type AudioDeviceItem,
  type AudioPreferences,
  type EqualizerSettings,
} from './services/audioSettings';
import { MicAudioPipeline } from './services/audioPipeline';
import {
  loadDownloadPreferences,
  saveDownloadPreferences,
  type ChatMessage,
  type DownloadPreferences,
  type FileTransferEntry,
  type PeerProfileSync,
} from './services/chatTypes';
import {
  clearRoomChatHistory,
  loadRoomChatHistory,
  saveRoomChatHistory,
} from './services/chatHistory';
import { P2PTransferManager } from './services/p2pTransferManager';
import { loadVoiceBitrate, saveVoiceBitrate, type VoiceBitrateKbps } from './services/opusSdp';
import {
  loadGameMode,
  loadMinimizeToTray,
  saveGameMode,
  saveMinimizeToTray,
} from './services/gameMode';
import {
  AlertTriangle,
  Bell,
  CircleHelp,
  Gamepad2,
  Info,
  MessageSquare,
  MicOff,
  Minus,
  MonitorOff,
  MonitorUp,
  MoreHorizontal,
  Music,
  PhoneOff,
  Plus,
  Radio,
  Settings,
  ShieldCheck,
  Signal,
  Square,
  UserPlus,
  Users,
  Video,
  VideoOff,
  Volume2,
  Wifi,
  X,
} from 'lucide-react';
import { Sidebar } from './Sidebar';
import { SettingsModal } from './SettingsModal';
import { ScreenShareModal } from './ScreenShareModal';
import { VideoStage } from './VideoStage';
import { ChatPanel } from './ChatPanel';
import { SoundboardPopover } from './SoundboardPopover';
import {
  addWebCustomSound,
  base64ToUint8Array,
  getEffectiveSoundHotkey,
  loadSoundboardCatalog,
  loadSoundboardHotkeys,
  loadSoundboardVolume,
  matchesSoundHotkey,
  saveSoundboardHotkeys,
  saveSoundboardVolume,
  soundboardEngine,
  type SoundboardHotkeyMap,
  type SoundboardItem,
} from './services/soundboard';
import {
  getAppVersion,
  getPlatformLabel,
  isElectron,
} from './services/platform';
import {
  hydrateUserProfileMedia,
  loadUserProfile,
  saveUserProfile,
  type UserProfileCustomization,
} from './services/userProfile';
import { AnimatedDeafenIcon, AnimatedMicIcon } from './AnimatedAudioIcons';
import { ProfileAvatarMedia } from './ProfileMediaView';
import { MemberMiniProfile, type MiniProfileTarget } from './MemberMiniProfile';
import { LiquidGlassFilters } from './LiquidGlassFilters';
import { SiriWaveCanvas } from './SiriWaveCanvas';
import { SocialPanel } from './SocialPanel';
import { publishMyUserProfile } from './services/socialStore';
import { playGlassClick } from './services/glassSound';
import {
  applyShellThemeAndAccent,
  loadPeerVolumes,
  loadShellTheme,
  savePeerVolumes,
  saveShellTheme,
  type ShellThemeId,
} from './services/shellTheme';
import './styles.css';

type View = 'social' | 'chat' | 'voice';
type SettingsTab = 'account' | 'calls' | 'voice' | 'eq' | 'game' | 'network';
type ToastState = { id: number; text: string; kind: 'info' | 'warning' } | null;

function getStatusMeta(
  status: RoomStatus,
  peersCount: number,
): { label: string; tone: 'offline' | 'connecting' | 'online' | 'warning' } {
  switch (status) {
    case 'authenticating':
      return { label: 'Anonymous Auth...', tone: 'connecting' };
    case 'joining':
      return { label: 'Вход в комнату...', tone: 'connecting' };
    case 'waiting':
      return { label: `Ожидание (1/${MAX_ROOM_PEERS})`, tone: 'online' };
    case 'connecting':
      return { label: `Установка P2P (${peersCount + 1}/${MAX_ROOM_PEERS})`, tone: 'connecting' };
    case 'connected':
      return { label: `P2P подключён (${peersCount + 1}/${MAX_ROOM_PEERS})`, tone: 'online' };
    case 'warning':
      return { label: 'Ошибка NAT / нужен TURN', tone: 'warning' };
    default:
      return { label: 'Оффлайн', tone: 'offline' };
  }
}

function peerBadgeLabel(state: PeerInfo['connectionState']): string {
  switch (state) {
    case 'connected':
      return 'P2P';
    case 'failed':
      return 'NAT';
    case 'disconnected':
      return 'Разрыв';
    default:
      return 'Соединение...';
  }
}

export function App() {
  const [view, setView] = useState<View>('voice');
  const [name, setName] = useState(() => localStorage.getItem('bunker-name') || 'Участник');
  const [roomId, setRoomId] = useState(() => localStorage.getItem('bunker-last-room-id') || '');
  const [roomPassword, setRoomPassword] = useState(() => localStorage.getItem('bunker-last-room-password') || '');
  const [joinedRoom, setJoinedRoom] = useState('');
  const [roomStatus, setRoomStatus] = useState<RoomStatus>('offline');
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [myRole, setMyRole] = useState<RoomRole>('member');
  const [networkStats, setNetworkStats] = useState<PeerNetworkStats[]>([]);
  const [callError, setCallError] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [mic, setMic] = useState(true);
  const [deaf, setDeaf] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null);
  const [turnSettings, setTurnSettings] = useState<TurnSettings>(() => loadTurnSettings());

  const [audioPrefs, setAudioPrefs] = useState<AudioPreferences>(() => loadAudioPreferences());
  const [eqSettings, setEqSettings] = useState<EqualizerSettings>(() => loadEqualizerSettings());
  const [voiceBitrate, setVoiceBitrate] = useState<VoiceBitrateKbps>(() => loadVoiceBitrate());
  const [gameMode, setGameMode] = useState<boolean>(() => loadGameMode());
  const [priorityMode, setPriorityMode] = useState<'balanced' | 'comms' | 'game'>(() => {
    try {
      const raw = localStorage.getItem('bunker-priority-mode-v1');
      if (raw === 'balanced' || raw === 'comms' || raw === 'game') return raw;
    } catch {
      // Ignore storage error
    }
    return loadGameMode() ? 'game' : 'balanced';
  });
  const [minimizeToTray, setMinimizeToTray] = useState<boolean>(() => loadMinimizeToTray());
  const [audioInputs, setAudioInputs] = useState<AudioDeviceItem[]>([]);
  const [audioOutputs, setAudioOutputs] = useState<AudioDeviceItem[]>([]);
  const [activeInputLabel, setActiveInputLabel] = useState('По умолчанию');
  const [activeOutputSinkId, setActiveOutputSinkId] = useState('');
  const [activeOutputLabel, setActiveOutputLabel] = useState('По умолчанию');
  const [toast, setToast] = useState<ToastState>(null);

  const [cameraPrefs, setCameraPrefs] = useState<CameraPreferences>(() => loadCameraPreferences());
  const [screenPrefs, setScreenPrefs] = useState<ScreenSharePreferences>(() => loadScreenPreferences());
  const [cameraStream, setCameraStream] = useState<MediaStream | undefined>(undefined);
  const [screenStream, setScreenStream] = useState<MediaStream | undefined>(undefined);
  const [actualCameraSettings, setActualCameraSettings] = useState<ActualVideoSettings>({});
  const [actualScreenSettings, setActualScreenSettings] = useState<ActualVideoSettings>({});
  const [screenModalOpen, setScreenModalOpen] = useState(false);
  const [, setRemoteMediaTick] = useState(0);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [unreadChat, setUnreadChat] = useState(0);
  const [downloadPrefs, setDownloadPrefs] = useState<DownloadPreferences>(() => loadDownloadPreferences());
  const [defaultDownloadDir, setDefaultDownloadDir] = useState('');

  const [authUser, setAuthUser] = useState<AuthUserInfo | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [userProfile, setUserProfile] = useState<UserProfileCustomization>(() => loadUserProfile());
  const [speaking, setSpeaking] = useState(false);
  const [windowMaximized, setWindowMaximized] = useState(false);

  const [soundboardOpen, setSoundboardOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [showRightParticipants, setShowRightParticipants] = useState(true);
  const [soundboardItems, setSoundboardItems] = useState<SoundboardItem[]>([]);
  const [soundboardHotkeys, setSoundboardHotkeys] = useState<SoundboardHotkeyMap>(() => loadSoundboardHotkeys());
  const [soundboardVolume, setSoundboardVolume] = useState<number>(() => loadSoundboardVolume());
  const [soundboardUserDir, setSoundboardUserDir] = useState('');
  const [peerProfiles, setPeerProfiles] = useState<Record<string, PeerProfileSync>>({});
  const [shellTheme, setShellTheme] = useState<ShellThemeId>(() => loadShellTheme());
  const [peerVolumes, setPeerVolumes] = useState<Record<string, number>>(() => loadPeerVolumes());
  const [miniProfileTarget, setMiniProfileTarget] = useState<MiniProfileTarget | null>(null);
  const [soundFlash, setSoundFlash] = useState<{ senderName: string; soundName: string } | null>(null);
  const soundFlashTimerRef = useRef<number | undefined>(undefined);
  const [mobileShowChannels, setMobileShowChannels] = useState(false);
  const [windowHidden, setWindowHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.hidden : false,
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('bunker-sidebar-collapsed') === '1';
    } catch {
      return false;
    }
  });
  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('bunker-sidebar-collapsed', next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      playGlassClick('soft', deafRef.current);
      return next;
    });
  }, []);

  const callRef = useRef<VoiceRoom | undefined>(undefined);
  const rawMicStreamRef = useRef<MediaStream | undefined>(undefined);
  const activeMicTrackRef = useRef<MediaStreamTrack | undefined>(undefined);
  const pipelineRef = useRef<MicAudioPipeline>(new MicAudioPipeline());
  const cameraStreamRef = useRef<MediaStream | undefined>(undefined);
  const screenStreamRef = useRef<MediaStream | undefined>(undefined);
  const audioRefs = useRef(new Map<string, HTMLAudioElement>());

  const viewRef = useRef(view);
  const nameRef = useRef(name);
  const authUserRef = useRef(authUser);
  const userProfileRef = useRef(userProfile);
  const downloadPrefsRef = useRef(downloadPrefs);
  const audioPrefsRef = useRef(audioPrefs);
  const eqSettingsRef = useRef(eqSettings);
  const micRef = useRef(mic);
  const deafRef = useRef(deaf);
  const soundboardItemsRef = useRef(soundboardItems);
  const soundboardVolumeRef = useRef(soundboardVolume);
  const soundboardWrapRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const activeInputIdRef = useRef('');
  const usingFallbackInputRef = useRef(false);
  const usingFallbackOutputRef = useRef(false);
  const activeOutputSinkIdRef = useRef('');
  const failoverBusyRef = useRef(false);
  const muteFailoverTimerRef = useRef<number | undefined>(undefined);
  const toastTimerRef = useRef<number | undefined>(undefined);
  const toggleMicRef = useRef<() => void>(() => {});

  viewRef.current = view;
  nameRef.current = name;
  authUserRef.current = authUser;
  userProfileRef.current = userProfile;
  downloadPrefsRef.current = downloadPrefs;
  audioPrefsRef.current = audioPrefs;
  eqSettingsRef.current = eqSettings;
  micRef.current = mic;
  deafRef.current = deaf;
  soundboardItemsRef.current = soundboardItems;
  soundboardVolumeRef.current = soundboardVolume;

  const showToast = useCallback((text: string, kind: 'info' | 'warning' = 'info') => {
    window.clearTimeout(toastTimerRef.current);
    const id = Date.now();
    setToast({ id, text, kind });
    toastTimerRef.current = window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 5200);
  }, []);

  const addChatMessage = useCallback((msg: ChatMessage) => {
    setMessages((prev) => [...prev, msg]);
    if (!msg.isOwn && viewRef.current !== 'chat') {
      setUnreadChat((count) => count + 1);
    }
  }, []);

  const updateChatMessage = useCallback((id: string, patch: Partial<ChatMessage>) => {
    setMessages((prev) =>
      prev.map((msg) => (msg.id === id ? ({ ...msg, ...patch } as ChatMessage) : msg)),
    );
  }, []);

  const updateFileTarget = useCallback(
    (groupId: string, peerId: string, patch: Partial<FileTransferEntry>) => {
      setMessages((prev) =>
        prev.map((msg) => {
          if (msg.kind !== 'file' || msg.groupId !== groupId) return msg;
          const existing = msg.targets[peerId];
          if (!existing) return msg;
          return {
            ...msg,
            targets: {
              ...msg.targets,
              [peerId]: { ...existing, ...patch },
            },
          };
        }),
      );
    },
    [],
  );

  const transferManagerRef = useRef<P2PTransferManager | null>(null);
  if (!transferManagerRef.current) {
    transferManagerRef.current = new P2PTransferManager({
      getRoom: () => callRef.current,
      getDownloadPrefs: () => downloadPrefsRef.current,
      getLocalName: () => nameRef.current.trim() || 'Участник',
      getLocalAvatarUrl: () => userProfileRef.current.avatarDataUrl || authUserRef.current?.photoURL || '',
      onAddMessage: addChatMessage,
      onUpdateMessage: updateChatMessage,
      onUpdateFileTarget: updateFileTarget,
      onSoundboardPlay: (sound) => {
        triggerSoundFlash(sound.senderName, sound.name);
        if (sound.bytes) {
          void soundboardEngine.playEncodedBytes(
            sound.bytes,
            sound.mimeType || 'audio/mpeg',
            soundboardVolumeRef.current,
            activeOutputSinkIdRef.current,
            deafRef.current,
          );
        } else {
          const localMatch = soundboardItemsRef.current.find((s) => s.id === sound.soundId);
          if (localMatch?.dataBase64) {
            void soundboardEngine.playEncodedBytes(
              base64ToUint8Array(localMatch.dataBase64),
              localMatch.mimeType || 'audio/mpeg',
              soundboardVolumeRef.current,
              activeOutputSinkIdRef.current,
              deafRef.current,
            );
          } else {
            soundboardEngine.playSynth(sound.soundId, soundboardVolumeRef.current, deafRef.current);
          }
        }
        if (!deafRef.current) {
          showToast(`🔊 ${sound.senderName}: ${sound.name}`, 'info');
        }
      },
      onSoundboardStop: () => {
        soundboardEngine.stopAll();
      },
      onPeerProfile: (peerId, profile) => {
        setPeerProfiles((prev) => ({ ...prev, [peerId]: profile }));
      },
      onNotifyError: (text) => showToast(text, 'warning'),
    });
  }

  const triggerSoundFlash = useCallback((senderName: string, soundName: string) => {
    window.clearTimeout(soundFlashTimerRef.current);
    setSoundFlash({ senderName, soundName });
    soundFlashTimerRef.current = window.setTimeout(() => setSoundFlash(null), 2600);
  }, []);

  const handlePeerVolumeChange = useCallback((volKey: string, vol: number) => {
    const clamped = Math.max(0, Math.min(1, vol));
    setPeerVolumes((prev) => {
      const next = { ...prev, [volKey]: clamped };
      savePeerVolumes(next);
      return next;
    });
  }, []);

  const handleShellThemeChange = useCallback((next: ShellThemeId) => {
    saveShellTheme(next);
    setShellTheme(next);
  }, []);

  useEffect(() => {
    applyShellThemeAndAccent(shellTheme, userProfile.accentColor);
  }, [shellTheme, userProfile.accentColor]);

  useEffect(() => {
    for (const peer of peers) {
      const el = audioRefs.current.get(peer.id);
      if (!el) continue;
      const key = peer.uid || peer.id;
      el.volume = peerVolumes[key] ?? 1;
    }
  }, [peers, peerVolumes]);

  useEffect(() => {
    const onVis = () => {
      const hidden = document.hidden;
      setWindowHidden(hidden);
      if (hidden) {
        window.bunker?.trimMemory?.();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    const offTrim = window.bunker?.onTrimMemoryRequest?.(() => {
      // preload.ts already executes webFrame.clearCache() before invoking this listener
      window.__bunkerVoice = { energy: 0, bass: 0, treble: 0 };
    });
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      offTrim?.();
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('game-mode', gameMode);
    if (gameMode) {
      window.bunker?.trimMemory?.();
    }
  }, [gameMode, windowHidden]);

  useEffect(() => {
    window.bunker?.syncTrayState?.({ mic, gameMode, minimizeToTray });
  }, [mic, gameMode, minimizeToTray]);

  useEffect(() => {
    if (view === 'chat') {
      setUnreadChat(0);
    }
  }, [view]);

  useEffect(() => {
    void hydrateUserProfileMedia(loadUserProfile())
      .then((hydrated) => {
        setUserProfile(hydrated);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    void window.bunker?.getDefaultDownloadDir?.().then((dir) => {
      if (dir) setDefaultDownloadDir(dir);
    });
    void loadSoundboardCatalog()
      .then((res) => {
        setSoundboardItems(res.items);
        setSoundboardUserDir(res.userDir);
      })
      .catch(() => undefined);
    void window.bunker?.isWindowMaximized?.().then((val) => {
      setWindowMaximized(Boolean(val));
    });
    const unsubMax = window.bunker?.onMaximizedChange?.((val) => {
      setWindowMaximized(val);
    });
    return () => {
      unsubMax?.();
    };
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    const unsub = subscribeAuthUser((user) => {
      setAuthUser(user);
      if (user && !user.isAnonymous && user.displayName) {
        const stored = localStorage.getItem('bunker-name');
        if (!stored || stored === 'Участник') {
          setName(user.displayName.slice(0, 32));
          localStorage.setItem('bunker-name', user.displayName.slice(0, 32));
        }
      }
    });
    void ensureAnonymousAuth().catch(() => undefined);
    return unsub;
  }, []);

  const handleUserProfileChange = useCallback((next: UserProfileCustomization) => {
    saveUserProfile(next);
    setUserProfile(next);
    transferManagerRef.current?.broadcastProfile({
      avatarFrame: next.avatarFrame,
      bannerColor: next.bannerColor,
      accentColor: next.accentColor,
      themeId: next.themeId,
      customStatus: next.customStatus,
      bio: next.bio,
      avatarDataUrl: next.avatarDataUrl || undefined,
      avatarMediaKind: next.avatarMediaKind,
    });
  }, []);

  // Persist lightweight chat history per room in localStorage
  useEffect(() => {
    if (!joinedRoom) return;
    saveRoomChatHistory(joinedRoom, messages);
  }, [joinedRoom, messages]);

  // Broadcast our custom profile whenever a peer's chat channel becomes ready
  const syncedPeersRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!joinedRoom) {
      syncedPeersRef.current.clear();
      return;
    }
    const activeIds = new Set(peers.map((p) => p.id));
    for (const id of Array.from(syncedPeersRef.current)) {
      if (!activeIds.has(id)) syncedPeersRef.current.delete(id);
    }
    const p = userProfileRef.current;
    for (const peer of peers) {
      if (peer.chatReady && !syncedPeersRef.current.has(peer.id)) {
        syncedPeersRef.current.add(peer.id);
        transferManagerRef.current?.broadcastProfile(
          {
            avatarFrame: p.avatarFrame,
            bannerColor: p.bannerColor,
            accentColor: p.accentColor,
            themeId: p.themeId,
            customStatus: p.customStatus,
            bio: p.bio,
            avatarDataUrl: p.avatarDataUrl || undefined,
            avatarMediaKind: p.avatarMediaKind,
          },
          peer.id,
        );
      }
    }
  }, [joinedRoom, peers]);

  const handleDisplayNameChange = useCallback((nextName: string) => {
    const clamped = nextName.slice(0, 32);
    setName(clamped);
    localStorage.setItem('bunker-name', clamped);
  }, []);

  const handleSignInGoogle = useCallback(async () => {
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError('');
    try {
      const user = await signInWithGoogleAccount();
      setAuthUser(user);
      if (user.displayName) {
        handleDisplayNameChange(user.displayName);
      }
      showToast(`Вход выполнен: ${user.displayName || user.email || 'Google'}`, 'info');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не удалось войти через Google.';
      setAuthError(msg);
      showToast(msg, 'warning');
    } finally {
      setAuthBusy(false);
    }
  }, [authBusy, handleDisplayNameChange, showToast]);

  const handleSignInGuest = useCallback(async () => {
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError('');
    try {
      const user = await signInAsGuest();
      setAuthUser(user);
      showToast('Анонимный гостевой вход активен', 'info');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не удалось выполнить анонимный вход.';
      setAuthError(msg);
      showToast(msg, 'warning');
    } finally {
      setAuthBusy(false);
    }
  }, [authBusy, showToast]);

  const handleSignOut = useCallback(async () => {
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError('');
    try {
      await signOutToGuest();
      showToast('Вы вышли из аккаунта (переключено на гостевой вход)', 'info');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка выхода из аккаунта.';
      setAuthError(msg);
      showToast(msg, 'warning');
    } finally {
      setAuthBusy(false);
    }
  }, [authBusy, showToast]);

  const applyOutputRouting = useCallback(
    (outputs: AudioDeviceItem[], prefs: AudioPreferences, notify: boolean) => {
      const resolved = resolveActiveOutputDevice(outputs, prefs);
      const prevSink = activeOutputSinkIdRef.current;
      const wasFallback = usingFallbackOutputRef.current;

      activeOutputSinkIdRef.current = resolved.sinkId;
      usingFallbackOutputRef.current = resolved.usedFallback;
      setActiveOutputSinkId(resolved.sinkId);
      setActiveOutputLabel(resolved.label);

      for (const audio of audioRefs.current.values()) {
        void applySinkIdToElement(audio, resolved.sinkId);
      }

      if (notify && prevSink !== resolved.sinkId) {
        if (resolved.usedFallback && !wasFallback) {
          showToast(`Устройство вывода отключено — переключено на резервное: ${resolved.label}`, 'warning');
        } else if (!resolved.usedFallback && wasFallback && prefs.primaryOutputId) {
          showToast(`Основное устройство вывода снова доступно: ${resolved.label}`, 'info');
        }
      }
    },
    [showToast],
  );

  const refreshAudioDevices = useCallback(
    async (notifyOutputChange = false) => {
      const { inputs, outputs } = await enumerateAudioDevices();
      setAudioInputs(inputs);
      setAudioOutputs(outputs);
      applyOutputRouting(outputs, audioPrefsRef.current, notifyOutputChange);
      return { inputs, outputs };
    },
    [applyOutputRouting],
  );

  const openHardwareMic = useCallback(
    async (deviceId: string, prefs: AudioPreferences): Promise<MediaStream> => {
      const baseConstraints: MediaTrackConstraints = {
        echoCancellation: prefs.echoCancellation,
        noiseSuppression: prefs.noiseSuppression,
        autoGainControl: prefs.autoGainControl,
      };
      if (deviceId) {
        try {
          return await navigator.mediaDevices.getUserMedia({
            audio: { ...baseConstraints, deviceId: { exact: deviceId } },
            video: false,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (msg.includes('not found') || msg.includes('NotFound') || msg.includes('Overconstrained')) {
            // Selected mic was unplugged — gracefully fall back to system default
            try {
              return await navigator.mediaDevices.getUserMedia({
                audio: baseConstraints,
                video: false,
              });
            } catch {
              throw new Error('Микрофон не найден. Подключите микрофон или проверьте разрешения Windows.');
            }
          }
          throw err;
        }
      }
      try {
        return await navigator.mediaDevices.getUserMedia({ audio: baseConstraints, video: false });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('not found') || msg.includes('NotFound')) {
          throw new Error('Микрофон не найден. Подключите микрофон или проверьте разрешения Windows.');
        }
        throw err;
      }
    },
    [],
  );

  const switchMicDevice = useCallback(
    async (
      candidateId: string,
      prefs: AudioPreferences,
      inputsList: AudioDeviceItem[],
      isFallback: boolean,
      noticeText?: string,
    ): Promise<boolean> => {
      if (failoverBusyRef.current) return false;
      failoverBusyRef.current = true;
      window.clearTimeout(muteFailoverTimerRef.current);

      try {
        let newRawStream: MediaStream;
        try {
          newRawStream = await openHardwareMic(candidateId, prefs);
        } catch {
          if (!candidateId) return false;
          newRawStream = await openHardwareMic('', prefs);
        }

        const newRawTrack = newRawStream.getAudioTracks()[0];
        if (!newRawTrack) {
          newRawStream.getTracks().forEach((t) => t.stop());
          return false;
        }

        newRawTrack.enabled = micRef.current;
        newRawTrack.contentHint = 'speech';
        const processedTrack = await pipelineRef.current.configure(newRawStream, eqSettingsRef.current);
        processedTrack.enabled = micRef.current;
        processedTrack.contentHint = 'speech';

        const prevStream = rawMicStreamRef.current;
        rawMicStreamRef.current = newRawStream;
        activeMicTrackRef.current = processedTrack;

        const resolvedId = newRawTrack.getSettings().deviceId || candidateId;
        activeInputIdRef.current = resolvedId;
        usingFallbackInputRef.current = isFallback;

        const matchedLabel =
          inputsList.find((d) => d.deviceId === resolvedId)?.label ||
          newRawTrack.label ||
          'Микрофон по умолчанию';
        setActiveInputLabel(matchedLabel);

        attachHardwareMicWatchers(newRawTrack);
        await callRef.current?.setMicTrack(processedTrack);
        prevStream?.getTracks().forEach((t) => t.stop());

        if (noticeText) {
          showToast(`${noticeText}: ${matchedLabel}`, isFallback ? 'warning' : 'info');
        }
        return true;
      } catch {
        return false;
      } finally {
        failoverBusyRef.current = false;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [openHardwareMic, showToast],
  );

  const handleMicHardwareFailure = useCallback(
    async (reason: string) => {
      if (!callRef.current || failoverBusyRef.current) return;
      const { inputs } = await refreshAudioDevices(false);
      const prefs = audioPrefsRef.current;
      const failedId = activeInputIdRef.current;

      const candidates: string[] = [];
      if (prefs.fallbackInputId && prefs.fallbackInputId !== failedId && deviceExists(inputs, prefs.fallbackInputId)) {
        candidates.push(prefs.fallbackInputId);
      }
      if (prefs.primaryInputId && prefs.primaryInputId !== failedId && deviceExists(inputs, prefs.primaryInputId)) {
        candidates.push(prefs.primaryInputId);
      }
      for (const dev of inputs) {
        if (
          dev.deviceId !== failedId &&
          dev.deviceId !== 'default' &&
          dev.deviceId !== 'communications' &&
          !candidates.includes(dev.deviceId)
        ) {
          candidates.push(dev.deviceId);
        }
      }
      candidates.push('');

      for (const candidate of candidates) {
        const switched = await switchMicDevice(candidate, prefs, inputs, true, `${reason} — переключено на резервный`);
        if (switched) return;
      }
      showToast('Микрофон отключён, и резервное устройство не найдено.', 'warning');
    },
    [refreshAudioDevices, showToast, switchMicDevice],
  );

  function attachHardwareMicWatchers(rawTrack: MediaStreamTrack): void {
    rawTrack.onended = () => {
      if (rawMicStreamRef.current?.getAudioTracks()[0] === rawTrack && callRef.current) {
        void handleMicHardwareFailure('Микрофон отключился');
      }
    };
    rawTrack.onmute = () => {
      if (rawMicStreamRef.current?.getAudioTracks()[0] !== rawTrack || !callRef.current) return;
      window.clearTimeout(muteFailoverTimerRef.current);
      muteFailoverTimerRef.current = window.setTimeout(() => {
        if (rawMicStreamRef.current?.getAudioTracks()[0] === rawTrack && rawTrack.muted && callRef.current) {
          void handleMicHardwareFailure('Сигнал микрофона пропал');
        }
      }, 850);
    };
    rawTrack.onunmute = () => {
      window.clearTimeout(muteFailoverTimerRef.current);
    };
  }

  useEffect(() => {
    void refreshAudioDevices(false);
    const onDeviceChange = () => {
      void (async () => {
        const { inputs } = await refreshAudioDevices(true);
        const rawTrack = rawMicStreamRef.current?.getAudioTracks()[0];
        if (!callRef.current || !rawTrack) return;

        const prefs = audioPrefsRef.current;
        const currentId = activeInputIdRef.current;
        const currentPresent = currentId ? inputs.some((d) => d.deviceId === currentId) : inputs.length > 0;

        if (!currentPresent || rawTrack.readyState === 'ended') {
          await handleMicHardwareFailure('Микрофон отключён');
          return;
        }

        if (
          usingFallbackInputRef.current &&
          prefs.primaryInputId &&
          inputs.some((d) => d.deviceId === prefs.primaryInputId)
        ) {
          await switchMicDevice(
            prefs.primaryInputId,
            prefs,
            inputs,
            false,
            'Основной микрофон восстановлен',
          );
        }
      })();
    };

    navigator.mediaDevices?.addEventListener('devicechange', onDeviceChange);
    return () => {
      navigator.mediaDevices?.removeEventListener('devicechange', onDeviceChange);
    };
  }, [handleMicHardwareFailure, refreshAudioDevices, switchMicDevice]);

  useEffect(() => {
    if (audioPrefs.muteShortcut) {
      void window.bunker?.setMuteShortcut(audioPrefs.muteShortcut).then((res) => {
        if (res && !res.ok && res.error) {
          showToast(res.error, 'warning');
        }
      });
    }
    const unlistenMute = window.bunker?.onToggleMute(() => {
      toggleMicRef.current();
    });
    const unlistenGame = window.bunker?.onToggleGameMode(() => {
      setGameMode((prev) => {
        const next = !prev;
        saveGameMode(next);
        return next;
      });
    });
    return () => {
      unlistenMute?.();
      unlistenGame?.();
    };
    // Only register initial shortcut and IPC listeners on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopCamera = useCallback(async () => {
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
    cameraStreamRef.current = undefined;
    setCameraStream(undefined);
    setActualCameraSettings({});
    await callRef.current?.setCameraTrack(null);
  }, []);

  const stopScreenShare = useCallback(async () => {
    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    screenStreamRef.current = undefined;
    setScreenStream(undefined);
    setActualScreenSettings({});
    await callRef.current?.setScreenTracks(null, null);
  }, []);

  useEffect(() => {
    const cleanup = () => {
      window.clearTimeout(muteFailoverTimerRef.current);
      window.clearTimeout(toastTimerRef.current);
      transferManagerRef.current?.disposeAll();
      soundboardEngine.stopAll();
      void callRef.current?.leave();
      pipelineRef.current.dispose();
      rawMicStreamRef.current?.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
      screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    };
    window.addEventListener('beforeunload', cleanup);
    return () => {
      window.removeEventListener('beforeunload', cleanup);
      cleanup();
    };
  }, []);

  useEffect(() => {
    if (!joinedRoom || gameMode || windowHidden) {
      setSpeaking(false);
      document.documentElement.style.setProperty('--fog-energy', '0');
      document.documentElement.style.setProperty('--fog-bass', '0');
      document.documentElement.style.setProperty('--fog-treble', '0');
      document.documentElement.classList.remove('voice-live');
      return;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    let ctx: AudioContext | null = null;
    let rafId = 0;
    const sources = new Map<string, { src: MediaStreamAudioSourceNode; analyser: AnalyserNode; data: Uint8Array }>();
    let smoothEnergy = 0;
    let smoothBass = 0;
    let smoothTreble = 0;
    let lastSpeaking = false;
    let lastLive = false;
    let lastPeerCheck = 0;

    try {
      ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => undefined);
      }

      const attachStream = (key: string, stream: MediaStream | undefined) => {
        if (!ctx || !stream || stream.getAudioTracks().length === 0) return;
        if (sources.has(key)) return;
        try {
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.55;
          src.connect(analyser);
          sources.set(key, {
            src,
            analyser,
            data: new Uint8Array(analyser.frequencyBinCount),
          });
        } catch {
          // Ignore unavailable stream
        }
      };

      const measure = (entry: { analyser: AnalyserNode; data: Uint8Array }) => {
        entry.analyser.getByteFrequencyData(entry.data);
        // Human speech sits strongly in bins 1..28 for fftSize=256 (~180Hz-5kHz)
        let bassSum = 0;
        for (let i = 1; i <= 6; i += 1) bassSum += entry.data[i];
        let midSum = 0;
        for (let i = 1; i <= 24; i += 1) midSum += entry.data[i];
        let trebleSum = 0;
        for (let i = 8; i <= 28; i += 1) trebleSum += entry.data[i];
        const bass = bassSum / 6;
        const mid = midSum / 24;
        const treble = trebleSum / 21;
        return { bass, mid, treble };
      };

      const tick = (ts: number) => {
        // Attach/detach local mic & remote peers periodically without heavy work per frame
        if (ts - lastPeerCheck > 250) {
          lastPeerCheck = ts;
          if (micRef.current && rawMicStreamRef.current) {
            attachStream('__self__', rawMicStreamRef.current);
          } else {
            const selfEntry = sources.get('__self__');
            if (selfEntry) {
              try { selfEntry.src.disconnect(); } catch {}
              sources.delete('__self__');
            }
          }
          const remoteMap = callRef.current?.remoteStreams;
          if (remoteMap) {
            for (const [peerId, rStream] of remoteMap.entries()) {
              if (!deafRef.current) {
                attachStream(peerId, rStream);
              }
            }
            for (const key of Array.from(sources.keys())) {
              if (key !== '__self__' && (!remoteMap.has(key) || deafRef.current)) {
                const entry = sources.get(key);
                if (entry) {
                  try { entry.src.disconnect(); } catch {}
                }
                sources.delete(key);
              }
            }
          }
        }

        let peakEnergy = 0;
        let peakBass = 0;
        let peakTreble = 0;
        let selfEnergyRaw = 0;

        for (const [key, entry] of sources.entries()) {
          const { bass, mid, treble } = measure(entry);
          // Aggressive speech-normalized curve so normal talking hits 0.5–1.0
          const e = Math.max(0, Math.min(1, (mid - 14) / 72));
          const b = Math.max(0, Math.min(1, (bass - 16) / 86));
          const t = Math.max(0, Math.min(1, (treble - 10) / 58));
          if (e > peakEnergy) peakEnergy = e;
          if (b > peakBass) peakBass = b;
          if (t > peakTreble) peakTreble = t;
          if (key === '__self__') selfEnergyRaw = mid;
        }

        // Fast attack for punchy pulse, silky exponential release
        smoothEnergy += (peakEnergy - smoothEnergy) * (peakEnergy > smoothEnergy ? 0.45 : 0.14);
        smoothBass += (peakBass - smoothBass) * (peakBass > smoothBass ? 0.48 : 0.16);
        smoothTreble += (peakTreble - smoothTreble) * (peakTreble > smoothTreble ? 0.42 : 0.12);

        const rootStyle = document.documentElement.style;
        rootStyle.setProperty('--fog-energy', smoothEnergy.toFixed(3));
        rootStyle.setProperty('--fog-bass', smoothBass.toFixed(3));
        rootStyle.setProperty('--fog-treble', smoothTreble.toFixed(3));
        window.__bunkerVoice = {
          energy: smoothEnergy,
          bass: smoothBass,
          treble: smoothTreble,
        };

        const nowLive = smoothEnergy > 0.08;
        if (nowLive !== lastLive) {
          lastLive = nowLive;
          document.documentElement.classList.toggle('voice-live', nowLive);
        }

        const nowSpeaking = micRef.current && selfEnergyRaw > 22;
        if (nowSpeaking !== lastSpeaking) {
          lastSpeaking = nowSpeaking;
          setSpeaking(nowSpeaking);
        }

        rafId = window.requestAnimationFrame(tick);
      };

      rafId = window.requestAnimationFrame(tick);
    } catch {
      document.documentElement.style.setProperty('--fog-energy', '0');
      document.documentElement.style.setProperty('--fog-bass', '0');
      document.documentElement.style.setProperty('--fog-treble', '0');
      window.__bunkerVoice = { energy: 0, bass: 0, treble: 0 };
      document.documentElement.classList.remove('voice-live');
      setSpeaking(false);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      document.documentElement.style.setProperty('--fog-energy', '0');
      document.documentElement.style.setProperty('--fog-bass', '0');
      document.documentElement.style.setProperty('--fog-treble', '0');
      window.__bunkerVoice = { energy: 0, bass: 0, treble: 0 };
      document.documentElement.classList.remove('voice-live');
      setSpeaking(false);
      for (const entry of sources.values()) {
        try { entry.src.disconnect(); } catch {}
      }
      sources.clear();
      try {
        void ctx?.close();
      } catch {
        // Ignore teardown
      }
    };
  }, [joinedRoom, gameMode, windowHidden, mic, peers.length]);

  useEffect(() => {
    if (!soundboardOpen && !moreMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (soundboardWrapRef.current && !soundboardWrapRef.current.contains(e.target as Node)) {
        setSoundboardOpen(false);
      }
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [soundboardOpen, moreMenuOpen]);

  useEffect(() => {
    for (const audio of audioRefs.current.values()) {
      audio.muted = deaf;
    }
    if (deaf) {
      soundboardEngine.stopAll();
    }
  }, [deaf]);

  const scheduleSettingsRefresh = (
    track: MediaStreamTrack,
    setter: React.Dispatch<React.SetStateAction<ActualVideoSettings>>,
  ) => {
    setter(readActualVideoSettings(track));
    window.setTimeout(() => {
      if (track.readyState === 'live') {
        setter(readActualVideoSettings(track));
      }
    }, 450);
  };

  const acquireCameraStream = async (prefs: CameraPreferences): Promise<MediaStream> => {
    const spec = getResolutionSpec(prefs.resolution);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          deviceId: prefs.deviceId ? { exact: prefs.deviceId } : undefined,
          width: { ideal: spec.width },
          height: { ideal: spec.height },
          frameRate: { ideal: prefs.fps },
        },
        audio: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (prefs.deviceId && (msg.includes('not found') || msg.includes('NotFound') || msg.includes('Overconstrained'))) {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: spec.width }, height: { ideal: spec.height }, frameRate: { ideal: prefs.fps } },
          audio: false,
        });
      } else if (msg.includes('not found') || msg.includes('NotFound')) {
        throw new Error('Веб-камера не найдена. Подключите камеру или проверьте разрешения Windows.');
      } else {
        throw err;
      }
    }
    const videoTrack = stream.getVideoTracks()[0];
    if (!videoTrack) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('Камера не предоставила видеопоток.');
    }
    await applyVideoTrackQuality(videoTrack, prefs, 'camera');
    scheduleSettingsRefresh(videoTrack, setActualCameraSettings);
    videoTrack.onended = () => {
      if (cameraStreamRef.current?.getVideoTracks()[0] === videoTrack) {
        void stopCamera();
      }
    };
    return stream;
  };

  const toggleCamera = async () => {
    if (!joinedRoom) return;
    setCallError('');
    if (cameraStreamRef.current) {
      await stopCamera();
      return;
    }
    try {
      const stream = await acquireCameraStream(cameraPrefs);
      const track = stream.getVideoTracks()[0];
      cameraStreamRef.current = stream;
      setCameraStream(stream);
      await callRef.current?.setCameraTrack(track, cameraPrefs);
    } catch (error) {
      setCallError(error instanceof Error ? error.message : String(error));
    }
  };

  const handleCameraPrefsChange = async (nextPrefs: CameraPreferences) => {
    saveCameraPreferences(nextPrefs);
    setCameraPrefs(nextPrefs);
    if (!cameraStreamRef.current) return;
    try {
      const prevStream = cameraStreamRef.current;
      const nextStream = await acquireCameraStream(nextPrefs);
      const nextTrack = nextStream.getVideoTracks()[0];
      cameraStreamRef.current = nextStream;
      setCameraStream(nextStream);
      await callRef.current?.setCameraTrack(nextTrack, nextPrefs);
      prevStream.getTracks().forEach((t) => t.stop());
    } catch (error) {
      setCallError(error instanceof Error ? error.message : String(error));
    }
  };

  const startScreenShare = async (sourceId: string, prefs: ScreenSharePreferences) => {
    if (!joinedRoom) return;
    setCallError('');
    saveScreenPreferences(prefs);
    setScreenPrefs(prefs);

    if (window.bunker?.selectDisplaySource && sourceId) {
      await window.bunker.selectDisplaySource(sourceId, prefs.shareAudio);
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      throw new Error('Демонстрация экрана не поддерживается на этом устройстве.');
    }

    const spec = getResolutionSpec(prefs.resolution);
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        width: { ideal: spec.width },
        height: { ideal: spec.height },
        frameRate: { ideal: prefs.fps },
      },
      audio: prefs.shareAudio,
    });

    const videoTrack = stream.getVideoTracks()[0];
    if (!videoTrack) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('Не удалось получить видеопоток экрана.');
    }
    const audioTrack = stream.getAudioTracks()[0] ?? null;

    await applyVideoTrackQuality(videoTrack, prefs, 'screen');
    scheduleSettingsRefresh(videoTrack, setActualScreenSettings);

    videoTrack.onended = () => {
      if (screenStreamRef.current?.getVideoTracks()[0] === videoTrack) {
        void stopScreenShare();
      }
    };

    const prevStream = screenStreamRef.current;
    screenStreamRef.current = stream;
    setScreenStream(stream);
    await callRef.current?.setScreenTracks(videoTrack, audioTrack, prefs);
    prevStream?.getTracks().forEach((t) => t.stop());
  };

  const handleScreenPrefsChange = async (nextPrefs: ScreenSharePreferences) => {
    saveScreenPreferences(nextPrefs);
    setScreenPrefs(nextPrefs);
    const currentStream = screenStreamRef.current;
    if (!currentStream) return;

    const videoTrack = currentStream.getVideoTracks()[0];
    if (!videoTrack) return;

    let audioTrack: MediaStreamTrack | null = currentStream.getAudioTracks()[0] ?? null;
    if (!nextPrefs.shareAudio && audioTrack) {
      audioTrack.stop();
      currentStream.removeTrack(audioTrack);
      audioTrack = null;
    }

    await applyVideoTrackQuality(videoTrack, nextPrefs, 'screen');
    scheduleSettingsRefresh(videoTrack, setActualScreenSettings);
    await callRef.current?.setScreenTracks(videoTrack, audioTrack, nextPrefs);
  };

  const handleAudioPrefsChange = async (nextPrefs: AudioPreferences) => {
    const prevPrefs = audioPrefsRef.current;
    saveAudioPreferences(nextPrefs);
    audioPrefsRef.current = nextPrefs;
    setAudioPrefs(nextPrefs);

    const { inputs, outputs } = await refreshAudioDevices(false);
    applyOutputRouting(outputs, nextPrefs, false);

    const inputConfigChanged =
      prevPrefs.primaryInputId !== nextPrefs.primaryInputId ||
      prevPrefs.echoCancellation !== nextPrefs.echoCancellation ||
      prevPrefs.noiseSuppression !== nextPrefs.noiseSuppression ||
      prevPrefs.autoGainControl !== nextPrefs.autoGainControl;

    if (callRef.current && inputConfigChanged) {
      const targetId =
        nextPrefs.primaryInputId && deviceExists(inputs, nextPrefs.primaryInputId)
          ? nextPrefs.primaryInputId
          : nextPrefs.fallbackInputId && deviceExists(inputs, nextPrefs.fallbackInputId)
            ? nextPrefs.fallbackInputId
            : '';
      const isFallback = Boolean(nextPrefs.primaryInputId && targetId !== nextPrefs.primaryInputId);
      const ok = await switchMicDevice(
        targetId,
        nextPrefs,
        inputs,
        isFallback,
        isFallback ? 'Основной микрофон недоступен — выбран резервный' : 'Микрофон переключён',
      );
      if (!ok) {
        showToast('Не удалось переключиться на выбранный микрофон.', 'warning');
      }
    }
  };

  const handleEqSettingsChange = async (nextEq: EqualizerSettings) => {
    const prevEnabled = eqSettingsRef.current.enabled;
    saveEqualizerSettings(nextEq);
    eqSettingsRef.current = nextEq;
    setEqSettings(nextEq);

    if (!callRef.current || !rawMicStreamRef.current) return;
    if (prevEnabled && nextEq.enabled) {
      pipelineRef.current.updateParameters(nextEq);
      return;
    }
    const outTrack = await pipelineRef.current.configure(rawMicStreamRef.current, nextEq);
    outTrack.enabled = micRef.current;
    outTrack.contentHint = 'speech';
    activeMicTrackRef.current = outTrack;
    await callRef.current.setMicTrack(outTrack);
  };

  const handleVoiceBitrateChange = (kbps: VoiceBitrateKbps) => {
    saveVoiceBitrate(kbps);
    setVoiceBitrate(kbps);
    callRef.current?.setVoiceBitrate(kbps);
  };

  const handleGameModeChange = (enabled: boolean) => {
    const nextMode: 'balanced' | 'comms' | 'game' = enabled ? 'game' : 'balanced';
    applyPriorityMode(nextMode);
  };

  const applyPriorityMode = (nextMode: 'balanced' | 'comms' | 'game') => {
    setPriorityMode(nextMode);
    try {
      localStorage.setItem('bunker-priority-mode-v1', nextMode);
    } catch {
      // Ignore storage error
    }
    const isGame = nextMode === 'game';
    saveGameMode(isGame);
    setGameMode(isGame);

    if (nextMode === 'game') {
      // Stop active screen share to save CPU/GPU/RAM and prioritize zero-latency voice
      if (screenStreamRef.current) {
        void stopScreenShare();
      }
      handleVoiceBitrateChange(96);
      void handleAudioPrefsChange({ ...audioPrefs, noiseSuppression: false, autoGainControl: false });
      window.bunker?.trimMemory?.();
      showToast('Игровой разговор: без шумодава, экран отключён, минимум ОЗУ', 'info');
    } else if (nextMode === 'comms') {
      handleVoiceBitrateChange(128);
      void handleAudioPrefsChange({ ...audioPrefs, noiseSuppression: true });
      void handleScreenPrefsChange({ ...screenPrefs, resolution: '1440p', fps: 60 });
      showToast('Приоритетный разговор: шумодав вкл., максимум звука и экрана (60 FPS)', 'info');
    } else {
      handleVoiceBitrateChange(64);
      void handleAudioPrefsChange({ ...audioPrefs, noiseSuppression: false });
      void handleScreenPrefsChange({ ...screenPrefs, resolution: '1080p', fps: 30 });
      showToast('Обычный звонок: без шумодава, экран до 30 FPS', 'info');
    }
  };

  useEffect(() => {
    if (!authUser?.uid || !name.trim()) return;
    void publishMyUserProfile({
      uid: authUser.uid,
      displayName: name,
      photoURL: authUser.photoURL || '',
      statusText: joinedRoom ? 'В звонке' : 'В сети',
    });
  }, [authUser?.uid, authUser?.photoURL, name, joinedRoom]);

  const startCallToRoomId = useCallback(
    (targetRoomId: string) => {
      const clean = targetRoomId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
      if (!clean) return;
      if (joinedRoom === clean) {
        setView('voice');
        return;
      }
      if (joinedRoom) {
        leaveCall();
      }
      setRoomId(clean);
      localStorage.setItem('bunker-last-room-id', clean);
      setView('voice');
      window.setTimeout(() => {
        void joinCall();
      }, 60);
    },
    [joinedRoom],
  );

  const handleMinimizeToTrayChange = (enabled: boolean) => {
    saveMinimizeToTray(enabled);
    setMinimizeToTray(enabled);
  };

  const handleShortcutChange = useCallback(async (accelerator: string) => {
    if (!window.bunker?.setMuteShortcut) {
      return { ok: false, error: 'Глобальные хоткеи доступны только в Electron.' };
    }
    const res = await window.bunker.setMuteShortcut(accelerator);
    if (res.ok) {
      const nextPrefs = { ...audioPrefsRef.current, muteShortcut: accelerator };
      saveAudioPreferences(nextPrefs);
      audioPrefsRef.current = nextPrefs;
      setAudioPrefs(nextPrefs);
    }
    return res;
  }, []);

  const handlePauseShortcut = useCallback((paused: boolean) => {
    const target = paused ? '' : audioPrefsRef.current.muteShortcut;
    void window.bunker?.setMuteShortcut(target);
  }, []);

  const handleChangeDownloadPrefs = (next: DownloadPreferences) => {
    saveDownloadPreferences(next);
    setDownloadPrefs(next);
  };

  const handlePickDownloadDir = async () => {
    const picked = await window.bunker?.pickDownloadDir?.();
    if (picked) {
      handleChangeDownloadPrefs({ ...downloadPrefsRef.current, customDir: picked });
      showToast(`Папка загрузок изменена: ${picked}`, 'info');
    }
  };

  const joinCall = async () => {
    if (connecting || joinedRoom) return;
    setCallError('');
    if (!isFirebaseConfigured) {
      setCallError('Сначала заполните firebase-config.js и настройте правила Firestore.');
      return;
    }
    const cleanRoom = roomId.trim().toUpperCase();
    const cleanName = name.trim();
    if (!cleanRoom || !cleanName) {
      setCallError('Укажите ID комнаты и имя.');
      return;
    }
    setConnecting(true);
    setRoomStatus('authenticating');

    let rawStream: MediaStream | undefined;
    let call: VoiceRoom | undefined;
    try {
      const prefs = audioPrefsRef.current;
      const { inputs, outputs } = await refreshAudioDevices(false);
      applyOutputRouting(outputs, prefs, false);

      let chosenInputId = prefs.primaryInputId;
      let usedFallback = false;
      if (chosenInputId && !deviceExists(inputs, chosenInputId)) {
        if (prefs.fallbackInputId && deviceExists(inputs, prefs.fallbackInputId)) {
          chosenInputId = prefs.fallbackInputId;
          usedFallback = true;
        } else {
          chosenInputId = '';
          usedFallback = true;
        }
      }

      try {
        rawStream = await openHardwareMic(chosenInputId, prefs);
      } catch {
        if (prefs.fallbackInputId && prefs.fallbackInputId !== chosenInputId) {
          rawStream = await openHardwareMic(prefs.fallbackInputId, prefs);
          chosenInputId = prefs.fallbackInputId;
        } else {
          rawStream = await openHardwareMic('', prefs);
          chosenInputId = '';
        }
        usedFallback = true;
      }

      const rawTrack = rawStream.getAudioTracks()[0];
      if (!rawTrack) {
        throw new Error('Микрофон не предоставил аудиопоток.');
      }
      rawTrack.enabled = micRef.current;
      rawTrack.contentHint = 'speech';
      rawMicStreamRef.current = rawStream;
      activeInputIdRef.current = rawTrack.getSettings().deviceId || chosenInputId;
      usingFallbackInputRef.current = usedFallback;

      const updatedDevices = await refreshAudioDevices(false);
      const micLabel =
        updatedDevices.inputs.find((d) => d.deviceId === activeInputIdRef.current)?.label ||
        rawTrack.label ||
        'Микрофон по умолчанию';
      setActiveInputLabel(micLabel);
      attachHardwareMicWatchers(rawTrack);

      const processedTrack = await pipelineRef.current.configure(rawStream, eqSettingsRef.current);
      processedTrack.enabled = micRef.current;
      processedTrack.contentHint = 'speech';
      activeMicTrackRef.current = processedTrack;

      const callMediaStream = new MediaStream([processedTrack]);
      call = new VoiceRoom(
        cleanRoom,
        cleanName,
        callMediaStream,
        {
          onStatusChange: (status) => setRoomStatus(status),
          onStatsUpdate: (stats) => setNetworkStats(stats),
          onStream: (id, remote) => {
            const audio = audioRefs.current.get(id);
            if (audio) {
              audio.srcObject = remote;
              audio.muted = deaf;
              void applySinkIdToElement(audio, activeOutputSinkIdRef.current);
            }
          },
          onCameraStream: () => setRemoteMediaTick((t) => t + 1),
          onScreenStream: () => setRemoteMediaTick((t) => t + 1),
          onScreenAudioStream: () => setRemoteMediaTick((t) => t + 1),
          onChatMessage: (peerId, msg) => transferManagerRef.current?.handleChatMessage(peerId, msg),
          onFileChunk: (peerId, transferId, seq, chunk) =>
            transferManagerRef.current?.handleFileChunk(peerId, transferId, seq, chunk),
          onFileChannelClosed: (peerId) => transferManagerRef.current?.handlePeerDisconnected(peerId),
          onPeerLeft: (id) => {
            const audio = audioRefs.current.get(id);
            if (audio) audio.srcObject = null;
            transferManagerRef.current?.handlePeerDisconnected(id);
            setPeerProfiles((prev) => {
              if (!(id in prev)) return prev;
              const copy = { ...prev };
              delete copy[id];
              return copy;
            });
            setRemoteMediaTick((t) => t + 1);
          },
          onPeersChange: (list) => setPeers(list),
          onError: (message) => setCallError(message),
          onRoleChange: (role) => setMyRole(role),
          onKicked: () => {
            showToast('Владелец или админ удалил вас из комнаты', 'warning');
            void leaveCall();
          },
          onForceMuted: () => {
            if (micRef.current) {
              micRef.current = false;
              setMic(false);
              rawMicStreamRef.current?.getAudioTracks().forEach((track) => {
                track.enabled = false;
              });
              if (activeMicTrackRef.current) {
                activeMicTrackRef.current.enabled = false;
              }
              callRef.current?.setMuted(true);
              showToast('Ваш микрофон был выключен модератором', 'warning');
            }
          },
        },
        roomPassword,
        !micRef.current,
        voiceBitrate,
        userProfileRef.current.avatarDataUrl || authUserRef.current?.photoURL || '',
      );
      callRef.current = call;
      await call.join();
      setJoinedRoom(cleanRoom);
      setMessages(loadRoomChatHistory(cleanRoom));
      setPeerProfiles({});
      setView('voice');
      if (usedFallback) {
        showToast(`Основной микрофон недоступен — подключён резервный: ${micLabel}`, 'warning');
      }
    } catch (error) {
      await call?.leave().catch(() => undefined);
      pipelineRef.current.dispose();
      rawStream?.getTracks().forEach((track) => track.stop());
      rawMicStreamRef.current = undefined;
      activeMicTrackRef.current = undefined;
      callRef.current = undefined;
      setRoomStatus('offline');
      setPeers([]);
      setNetworkStats([]);
      setCallError(error instanceof Error ? error.message : String(error));
    } finally {
      setConnecting(false);
    }
  };

  const leaveCall = async () => {
    window.clearTimeout(muteFailoverTimerRef.current);
    soundboardEngine.stopAll();
    transferManagerRef.current?.disposeAll();
    await stopCamera();
    await stopScreenShare();
    await callRef.current?.leave();
    callRef.current = undefined;
    pipelineRef.current.dispose();
    rawMicStreamRef.current?.getTracks().forEach((track) => track.stop());
    rawMicStreamRef.current = undefined;
    activeMicTrackRef.current = undefined;
    activeInputIdRef.current = '';
    usingFallbackInputRef.current = false;
    setJoinedRoom('');
    setRoomStatus('offline');
    setPeers([]);
    setPeerProfiles({});
    setNetworkStats([]);
    setMessages([]);
    setUnreadChat(0);
    setCallError('');
  };

  const toggleMic = useCallback(() => {
    setMic((prev) => {
      const next = !prev;
      rawMicStreamRef.current?.getAudioTracks().forEach((track) => {
        track.enabled = next;
      });
      if (activeMicTrackRef.current) {
        activeMicTrackRef.current.enabled = next;
      }
      callRef.current?.setMuted(!next);
      return next;
    });
  }, []);

  toggleMicRef.current = toggleMic;

  const toggleDeaf = () => {
    setDeaf((prev) => !prev);
  };

  const handlePlaySoundboardItem = useCallback(
    (item: SoundboardItem) => {
      triggerSoundFlash(nameRef.current.trim() || 'Участник', item.name);
      if (item.dataBase64) {
        const bytes = base64ToUint8Array(item.dataBase64);
        void soundboardEngine.playEncodedBytes(
          bytes,
          item.mimeType || 'audio/mpeg',
          soundboardVolumeRef.current,
          activeOutputSinkIdRef.current,
          deafRef.current,
        );
        void transferManagerRef.current?.sendSoundboardTrigger(
          item.id,
          item.name,
          item.isStarter ? undefined : { bytes, mimeType: item.mimeType || 'audio/mpeg' },
        );
      } else {
        soundboardEngine.playSynth(item.id, soundboardVolumeRef.current, deafRef.current);
        void transferManagerRef.current?.sendSoundboardTrigger(item.id, item.name);
      }
    },
    [],
  );

  const handleStopSoundboard = useCallback(() => {
    soundboardEngine.stopAll();
    transferManagerRef.current?.sendSoundboardStop();
  }, []);

  // Global in-app hotkeys for Soundboard (Alt+1..Alt+9 or custom bindings)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      const items = soundboardItemsRef.current;
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        const binding = getEffectiveSoundHotkey(item.id, i, soundboardHotkeys);
        if (binding && matchesSoundHotkey(e, binding)) {
          e.preventDefault();
          handlePlaySoundboardItem(item);
          return;
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlePlaySoundboardItem, soundboardHotkeys]);

  // Cursor micro-parallax tracking for Liquid Glass panels
  useEffect(() => {
    if (gameMode || windowHidden) {
      document.documentElement.style.setProperty('--px', '0');
      document.documentElement.style.setProperty('--py', '0');
      return;
    }
    let rafId = 0;
    let nx = 0;
    let ny = 0;
    const onMove = (e: PointerEvent) => {
      nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const st = document.documentElement.style;
        st.setProperty('--px', nx.toFixed(3));
        st.setProperty('--py', ny.toFixed(3));
      });
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onMove);
    };
  }, [gameMode, windowHidden]);

  const handleAddCustomSoundElectron = useCallback(async () => {
    if (!window.bunker?.pickSoundFile) return;
    try {
      const added = await window.bunker.pickSoundFile();
      if (!added) return;
      const item: SoundboardItem = {
        id: added.id,
        name: added.name,
        emoji: '🔊',
        isStarter: false,
        mimeType: added.mimeType,
        dataBase64: added.dataBase64,
      };
      setSoundboardItems((prev) => [...prev, item]);
      showToast(`Звук добавлен: ${item.name}`, 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось добавить звук', 'warning');
    }
  }, [showToast]);

  const handleAddCustomSoundWeb = useCallback(
    async (file: File) => {
      try {
        const item = await addWebCustomSound(file);
        setSoundboardItems((prev) => [...prev, item]);
        showToast(`Звук добавлен: ${item.name}`, 'info');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Не удалось добавить звук', 'warning');
      }
    },
    [showToast],
  );

  const handleOpenSoundsDir = useCallback(() => {
    void window.bunker?.openSoundsDir?.().then((dir) => {
      if (dir) setSoundboardUserDir(dir);
    });
  }, []);

  const statusMeta = getStatusMeta(roomStatus, peers.length);
  const platformLabel = getPlatformLabel();
  const appVersion = getAppVersion();
  const electronHost = isElectron();
  const chatReadyCount = peers.filter((p) => p.chatReady).length;
  const hasAnyVideo =
    Boolean(cameraStream) ||
    Boolean(screenStream) ||
    peers.some((p) => p.cameraOn || p.screenOn);

  const avgRtt = (() => {
    const rtts = networkStats.map((s) => s.rttMs).filter((v): v is number => v !== null);
    if (rtts.length === 0) return null;
    return Math.round(rtts.reduce((a, b) => a + b, 0) / rtts.length);
  })();

  const fogTone: 'idle' | 'good' | 'warn' | 'bad' =
    callError || statusMeta.tone === 'warning'
      ? 'bad'
      : statusMeta.tone === 'connecting'
        ? 'warn'
        : joinedRoom
          ? 'good'
          : 'idle';

  return (
    <main className={`app-shell tone-${fogTone} ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      <LiquidGlassFilters />
      <div className="ambient-edge-glow" aria-hidden="true" />
      <header className="topbar">
        <span className="brand-mark">
          <Radio size={15} />
        </span>
        <span className="brand-name">
          BUNKER <small>P2P VOICE</small>
        </span>
        <span className="top-status">
          <i className={statusMeta.tone} />
          {joinedRoom ? `Комната ${joinedRoom}` : 'Личная комната'}
          <span className="status-muted">· {statusMeta.label}</span>
        </span>
        <div className="top-actions">
          <button
            className={`icon-button ${gameMode ? 'game-active' : ''}`}
            onClick={() => handleGameModeChange(!gameMode)}
            title={gameMode ? 'Игровой режим включён (выключить)' : 'Включить Игровой режим'}
            type="button"
          >
            <Gamepad2 size={16} />
          </button>
          <button className="icon-button" aria-label="Уведомления" title="Уведомления" type="button">
            <Bell size={16} />
          </button>
          <button
            className="icon-button"
            aria-label="Помощь"
            title={`Bunker P2P v${appVersion} (${platformLabel})`}
            type="button"
          >
            <CircleHelp size={16} />
          </button>
          {window.bunker?.minimizeWindow && (
            <div className="window-controls">
              <button
                type="button"
                className="window-ctrl-btn"
                onClick={() => window.bunker?.minimizeWindow()}
                title="Свернуть"
              >
                <Minus size={14} />
              </button>
              <button
                type="button"
                className="window-ctrl-btn"
                onClick={() => window.bunker?.toggleMaximizeWindow()}
                title={windowMaximized ? 'Восстановить' : 'Развернуть'}
              >
                <Square size={12} />
              </button>
              <button
                type="button"
                className="window-ctrl-btn close"
                onClick={() => window.bunker?.closeWindow()}
                title="Закрыть"
              >
                <X size={14} />
              </button>
            </div>
          )}
        </div>
      </header>

      {miniProfileTarget && (
        <MemberMiniProfile
          target={miniProfileTarget}
          localName={name.trim() || 'Участник'}
          localMic={mic}
          localSpeaking={speaking}
          localProfile={userProfile}
          localFallbackAvatar={authUser?.photoURL || ''}
          gameMode={gameMode}
          peers={peers}
          peerProfiles={peerProfiles}
          networkStats={networkStats}
          peerVolumes={peerVolumes}
          onPeerVolumeChange={handlePeerVolumeChange}
          onOpenProfileEditor={() => setSettingsTab('account')}
          onClose={() => setMiniProfileTarget(null)}
        />
      )}

      {toast && (
        <div className={`toast-banner ${toast.kind}`} role="status">
          {toast.kind === 'warning' ? <AlertTriangle size={16} /> : <Info size={16} />}
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} aria-label="Закрыть уведомление">
            <X size={14} />
          </button>
        </div>
      )}

      <div className={`layout ${mobileShowChannels ? 'mobile-channels' : 'mobile-content'}`}>
        <aside className="rail">
          <div className="rail-logo" title="Bunker P2P">
            B
          </div>
          <div className="rail-divider" />
          <button
            className={`rail-item ${view === 'voice' ? 'selected' : ''}`}
            onClick={() => {
              setView('voice');
              setMobileShowChannels(false);
            }}
            title="Голосовой канал"
            type="button"
          >
            <Radio size={19} />
          </button>
          <button
            className={`rail-item ${view === 'chat' ? 'selected' : ''}`}
            onClick={() => {
              setView('chat');
              setMobileShowChannels(false);
            }}
            title="Текстовый канал"
            type="button"
          >
            <Plus size={20} />
          </button>
          <div className="rail-spacer" />
          <button
            className="rail-item"
            onClick={() => setSettingsTab('network')}
            title="Настройки сети (STUN / TURN)"
            type="button"
          >
            <Wifi size={18} />
          </button>
        </aside>

        <Sidebar
          view={view}
          setView={(v) => {
            setView(v);
            setMobileShowChannels(false);
          }}
          unreadChat={unreadChat}
          name={name}
          userProfile={userProfile}
          speaking={speaking}
          gameMode={gameMode}
          authUser={authUser}
          authBusy={authBusy}
          onSignInGoogle={() => void handleSignInGoogle()}
          onSignOut={() => void handleSignOut()}
          onOpenAccountSettings={() => setSettingsTab('account')}
          joinedRoom={joinedRoom}
          roomStatus={roomStatus}
          peers={peers}
          peerProfiles={peerProfiles}
          networkStats={networkStats}
          mic={mic}
          cameraActive={Boolean(cameraStream)}
          screenActive={Boolean(screenStream)}
          audioInputs={audioInputs}
          audioOutputs={audioOutputs}
          selectedPrimaryInputId={audioPrefs.primaryInputId}
          selectedPrimaryOutputId={audioPrefs.primaryOutputId}
          muteShortcut={audioPrefs.muteShortcut}
          onSelectInput={(deviceId) => void handleAudioPrefsChange({ ...audioPrefs, primaryInputId: deviceId })}
          onSelectOutput={(deviceId) => void handleAudioPrefsChange({ ...audioPrefs, primaryOutputId: deviceId })}
          toggleMic={toggleMic}
          deaf={deaf}
          toggleDeaf={toggleDeaf}
          leaveCall={() => void leaveCall()}
          myRole={myRole}
          onKickPeer={(peerUid) => void callRef.current?.kickPeer(peerUid)}
          onForceMutePeer={(peerUid, muted) => void callRef.current?.forceMutePeer(peerUid, muted)}
          onToggleAdminPeer={(peerUid) => void callRef.current?.toggleAdmin(peerUid)}
          openSettings={() => setSettingsTab('voice')}
          onSelectSelfProfile={(r) =>
            setMiniProfileTarget({
              kind: 'self',
              anchor: { top: r.top, left: r.left, right: r.right, bottom: r.bottom },
            })
          }
          onSelectPeerProfile={(peerId, r) =>
            setMiniProfileTarget({
              kind: 'peer',
              peerId,
              anchor: { top: r.top, left: r.left, right: r.right, bottom: r.bottom },
            })
          }
          soundFlash={soundFlash}
          onCollapse={toggleSidebarCollapsed}
          turnEnabled={turnSettings.enabled}
        />

        <section className="main-panel">
          <div className={`channel-header ${view === 'voice' ? 'floating' : ''}`}>
            {sidebarCollapsed && (
              <button
                type="button"
                className="sidebar-expand-btn"
                onClick={toggleSidebarCollapsed}
                title="Развернуть панель каналов"
                aria-label="Развернуть панель"
              >
                <span aria-hidden="true">›</span>
              </button>
            )}
            <div className="header-channel-icon">{view === 'chat' ? '#' : <Volume2 size={18} />}</div>
            <div className="header-title">
              <strong>{view === 'chat' ? 'общий-чат' : 'Игровая'}</strong>
              <small>
                {view === 'chat'
                  ? 'P2P-чат, голосовые сообщения и файлы до 1 ГБ'
                  : joinedRoom
                    ? `Комната ${joinedRoom} · ${peers.length + 1} из ${MAX_ROOM_PEERS} участник(ов)`
                    : `Голосовой канал · Mesh P2P (2–${MAX_ROOM_PEERS} игрока)`}
              </small>
            </div>
            <div className="header-tools">
              <span className={`connection-pill ${statusMeta.tone}`}>
                <span className={`pill-dot ${statusMeta.tone}`} />
                {statusMeta.label}
                {avgRtt !== null ? ` · ${avgRtt} мс` : ''}
              </span>
              <button
                className="icon-button"
                onClick={() => setSettingsTab('network')}
                title="Сеть и TURN"
                type="button"
              >
                <Signal size={17} />
              </button>
              <button
                className="icon-button"
                onClick={() => setSettingsTab('voice')}
                title="Настройки"
                type="button"
              >
                <MoreHorizontal size={18} />
              </button>
            </div>
          </div>

          {view === 'social' ? (
            <SocialPanel
              myUid={authUser?.uid || ''}
              myName={name}
              myPhotoUrl={userProfile.avatarDataUrl || authUser?.photoURL || ''}
              joinedRoom={joinedRoom}
              onStartCallToRoom={startCallToRoomId}
              onNotify={(txt, tone) => showToast(txt, tone ?? 'info')}
            />
          ) : view === 'chat' ? (
            <ChatPanel
              joinedRoom={joinedRoom}
              chatReadyCount={chatReadyCount}
              messages={messages}
              gameMode={gameMode}
              primaryInputId={audioPrefs.primaryInputId}
              outputSinkId={activeOutputSinkId}
              downloadPrefs={downloadPrefs}
              defaultDownloadDir={defaultDownloadDir}
              onChangeDownloadPrefs={handleChangeDownloadPrefs}
              onPickDownloadDir={() => void handlePickDownloadDir()}
              onSendText={(txt) => void transferManagerRef.current?.sendTextMessage(txt)}
              onSendBlob={async (blob, kind, fileName, durationMs) => {
                await transferManagerRef.current?.sendBlobMessage(blob, kind, fileName, durationMs);
              }}
              onSendGifUrl={async (url, gifName) => {
                await transferManagerRef.current?.sendGifUrl(url, gifName);
              }}
              onSendFile={(file) => void transferManagerRef.current?.offerFile(file)}
              onSendWebFile={(file) => void transferManagerRef.current?.offerWebFile(file)}
              onAcceptFile={(groupId, peerId, transferId, saveAs) =>
                void transferManagerRef.current?.acceptIncomingFile(groupId, peerId, transferId, saveAs)
              }
              onCancelFile={(groupId, peerId, transferId) =>
                transferManagerRef.current?.cancelTransfer(groupId, peerId, transferId)
              }
              onClearHistory={() => {
                if (!joinedRoom) return;
                clearRoomChatHistory(joinedRoom);
                setMessages([]);
              }}
              onNotifyError={(txt) => showToast(txt, 'warning')}
              savedRoomId={roomId}
              connecting={connecting}
              onCallAction={() => {
                if (joinedRoom) {
                  leaveCall();
                } else if (!roomId.trim()) {
                  setSettingsTab('calls');
                  showToast('Укажите ID комнаты в разделе «Звонки»', 'info');
                } else {
                  setView('voice');
                  void joinCall();
                }
              }}
              onOpenCallsSettings={() => setSettingsTab('calls')}
            />
          ) : (
            <div className="voice-view">
              {!hasAnyVideo && (
                <>
                  <SiriWaveCanvas tone={fogTone} paused={gameMode || windowHidden} />
                  {callError && (
                    <div className="voice-fog-center voice-title-top">
                      <p className="call-error">{callError}</p>
                    </div>
                  )}
                </>
              )}
              <div className="voice-stage-split">
                <div className={`voice-art ${hasAnyVideo ? 'with-video' : 'orb-stage'}`}>

                  {joinedRoom && callRef.current && (
                    <VideoStage
                      localName={name}
                      localCameraStream={cameraStream}
                      localScreenStream={screenStream}
                      actualCameraSettings={actualCameraSettings}
                      actualScreenSettings={actualScreenSettings}
                      screenPrefs={screenPrefs}
                      peers={peers}
                      remoteCameraStreams={callRef.current.remoteCameraStreams}
                      remoteScreenStreams={callRef.current.remoteScreenStreams}
                      remoteScreenAudioStreams={callRef.current.remoteScreenAudioStreams}
                      deaf={deaf}
                      mic={mic}
                      gameMode={gameMode}
                      outputSinkId={activeOutputSinkId}
                      onToggleMic={toggleMic}
                      onToggleDeaf={toggleDeaf}
                      onQuickScreenPreset={(resolution, fps) =>
                        void handleScreenPrefsChange({ ...screenPrefs, resolution, fps })
                      }
                      onChangeScreenSource={() => setScreenModalOpen(true)}
                    />
                  )}

                  {hasAnyVideo && callError && <p className="call-error">{callError}</p>}
                  {!isFirebaseConfigured && !joinedRoom && (
                    <p className="call-hint">
                      Для включения сигналинга заполните <code>firebase-config.js</code>.
                    </p>
                  )}
                </div>

                {joinedRoom && showRightParticipants && (
                  <aside className="voice-right-members" aria-label="Участники в комнате">
                    <div className="right-members-title">Участники · {peers.length + 1}</div>
                    <div
                      className={`right-member-pill clickable ${speaking && mic ? 'is-speaking' : ''} ${
                        soundFlash && soundFlash.senderName === (name.trim() || 'Участник') ? 'sound-flash' : ''
                      }`}
                      onClick={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        setMiniProfileTarget({
                          kind: 'self',
                          anchor: { top: r.top, left: r.left, right: r.right, bottom: r.bottom },
                        });
                      }}
                      title="Открыть мини-профиль"
                    >
                      <span className={`avatar right-member-avatar ${speaking && mic ? 'speaking-ring' : ''}`}>
                        <ProfileAvatarMedia
                          src={userProfile.avatarDataUrl || authUser?.photoURL || ''}
                          kind={userProfile.avatarDataUrl ? userProfile.avatarMediaKind : 'image'}
                          fallbackInitial={(name.trim() || 'У').slice(0, 1).toUpperCase()}
                          alt={name}
                          frame={userProfile.avatarFrame}
                          pauseVideo={gameMode}
                        />
                      </span>
                      <div className="right-member-meta">
                        <strong className="member-name-row">
                          {name}
                          {speaking && mic && (
                            <span className="voice-eq-bars" aria-hidden="true">
                              <i /><i /><i />
                            </span>
                          )}
                        </strong>
                        <small>
                          {soundFlash && soundFlash.senderName === (name.trim() || 'Участник')
                            ? `🔊 ${soundFlash.soundName}`
                            : mic
                              ? 'В голосе'
                              : 'Без звука'}
                        </small>
                      </div>
                      {!mic && <MicOff size={13} className="member-muted-icon" />}
                      <span className="online-dot" />
                    </div>
                    {peers.map((peer) => {
                      const peerStat = networkStats.find((s) => s.peerId === peer.id);
                      const pProfile = peerProfiles[peer.id];
                      const avatarSrc = pProfile?.avatarDataUrl || peer.avatarUrl || '';
                      const frameClass = pProfile?.avatarFrame && pProfile.avatarFrame !== 'none'
                        ? `avatar-frame frame-${pProfile.avatarFrame}`
                        : '';
                      const isFlashing = Boolean(soundFlash && soundFlash.senderName === peer.name);
                      return (
                        <div
                          className={`right-member-pill clickable ${peer.connectionState} ${isFlashing ? 'sound-flash' : ''}`}
                          key={peer.id}
                          style={
                            pProfile?.accentColor
                              ? { borderColor: `${pProfile.accentColor}44` }
                              : undefined
                          }
                          title={pProfile?.bio || pProfile?.customStatus || 'Открыть мини-профиль'}
                          onClick={(e) => {
                            const r = e.currentTarget.getBoundingClientRect();
                            setMiniProfileTarget({
                              kind: 'peer',
                              peerId: peer.id,
                              anchor: { top: r.top, left: r.left, right: r.right, bottom: r.bottom },
                            });
                          }}
                        >
                          <span className={`avatar right-member-avatar ${frameClass}`}>
                            <ProfileAvatarMedia
                              src={avatarSrc}
                              kind={pProfile?.avatarDataUrl ? (pProfile.avatarMediaKind || 'image') : 'image'}
                              fallbackInitial={(peer.name || 'П').slice(0, 1).toUpperCase()}
                              alt={peer.name}
                              pauseVideo={gameMode}
                            />
                          </span>
                          <div className="right-member-meta">
                            <strong>{peer.name}</strong>
                            <small>
                              {isFlashing
                                ? `🔊 ${soundFlash?.soundName}`
                                : pProfile?.customStatus
                                  ? pProfile.customStatus
                                  : `${peerBadgeLabel(peer.connectionState)}${
                                      peerStat?.rttMs !== null && peerStat?.rttMs !== undefined
                                        ? ` · ${peerStat.rttMs} мс`
                                        : ''
                                    }`}
                            </small>
                          </div>
                          {peer.cameraOn && <Video size={13} className="member-media-icon" />}
                          {peer.screenOn && <MonitorUp size={13} className="member-media-icon live" />}
                          {peer.muted && <MicOff size={13} className="member-muted-icon" />}
                          <span className={`peer-status-dot ${peer.connectionState}`} />
                        </div>
                      );
                    })}
                  </aside>
                )}
              </div>

              <div className="call-pill-dock-wrap" ref={soundboardWrapRef}>
                {soundboardOpen && (
                  <SoundboardPopover
                    items={soundboardItems}
                    hotkeys={soundboardHotkeys}
                    volume={soundboardVolume}
                    deaf={deaf}
                    joinedRoom={Boolean(joinedRoom)}
                    userDir={soundboardUserDir}
                    onVolumeChange={(v) => {
                      setSoundboardVolume(v);
                      saveSoundboardVolume(v);
                    }}
                    onHotkeyChange={(soundId, binding) => {
                      setSoundboardHotkeys((prev) => {
                        const next = { ...prev, [soundId]: binding };
                        saveSoundboardHotkeys(next);
                        return next;
                      });
                    }}
                    onPlaySound={handlePlaySoundboardItem}
                    onStopAll={handleStopSoundboard}
                    onAddCustomSoundElectron={() => void handleAddCustomSoundElectron()}
                    onAddCustomSoundWeb={(f) => void handleAddCustomSoundWeb(f)}
                    onOpenSoundsDir={handleOpenSoundsDir}
                    onClose={() => setSoundboardOpen(false)}
                  />
                )}

                <div className="call-pill-dock" ref={moreMenuRef}>
                  <button
                    className={`dock-circle-btn ${cameraStream ? 'active-media' : ''}`}
                    onClick={() => {
                      playGlassClick('pop', deaf);
                      void toggleCamera();
                    }}
                    disabled={!joinedRoom}
                    title={cameraStream ? 'Выключить камеру' : 'Включить камеру'}
                    type="button"
                  >
                    {cameraStream ? <Video size={20} /> : <VideoOff size={20} />}
                  </button>

                  <button
                    className={`dock-circle-btn ${mic ? '' : 'is-muted'}`}
                    onClick={() => {
                      playGlassClick('soft', deaf);
                      toggleMic();
                    }}
                    title={mic ? 'Выключить микрофон' : 'Включить микрофон'}
                    type="button"
                  >
                    <AnimatedMicIcon muted={!mic} size={20} />
                  </button>

                  <button
                    className={`dock-circle-btn hangup ${joinedRoom ? '' : 'idle'}`}
                    onClick={() => {
                      if (joinedRoom) void leaveCall();
                    }}
                    disabled={!joinedRoom}
                    title="Отключиться"
                    type="button"
                  >
                    <PhoneOff size={22} />
                  </button>

                  <button
                    className={`dock-circle-btn ${joinedRoom && showRightParticipants ? 'active-subtle' : ''}`}
                    onClick={() => {
                      if (joinedRoom) {
                        setShowRightParticipants((v) => !v);
                      } else if (roomId.trim()) {
                        void navigator.clipboard?.writeText(roomId.trim());
                        showToast(`ID комнаты скопирован: ${roomId.trim()}`, 'info');
                      }
                    }}
                    title={joinedRoom ? 'Показать/скрыть участников справа' : 'Скопировать ID комнаты'}
                    type="button"
                  >
                    <UserPlus size={20} />
                  </button>

                  <div className="dock-more-anchor">
                    {moreMenuOpen && (
                      <div className="dock-more-popover">
                        <button
                          type="button"
                          className={`dock-more-item ${screenStream ? 'active' : ''}`}
                          disabled={!joinedRoom || priorityMode === 'game'}
                          title={
                            priorityMode === 'game'
                              ? 'В игровом режиме демонстрация экрана отключена ради экономии ОЗУ и связи'
                              : undefined
                          }
                          onClick={() => {
                            if (priorityMode === 'game') {
                              showToast('Переключите режим на «Обычный» или «Связь», чтобы включить экран.', 'warning');
                              return;
                            }
                            setMoreMenuOpen(false);
                            if (screenStream) {
                              void stopScreenShare();
                            } else if (electronHost) {
                              setScreenModalOpen(true);
                            } else {
                              void startScreenShare('', screenPrefs).catch((err) => {
                                showToast(err instanceof Error ? err.message : 'Экран недоступен', 'warning');
                              });
                            }
                          }}
                        >
                          {screenStream ? <MonitorOff size={16} /> : <MonitorUp size={16} />}
                          <span>
                            {screenStream
                              ? 'Стоп экран'
                              : priorityMode === 'game'
                                ? 'Экран (выкл. в Игре)'
                                : 'Демонстрация экрана'}
                          </span>
                        </button>
                        <button
                          type="button"
                          className={`dock-more-item ${deaf ? 'muted' : ''}`}
                          onClick={() => {
                            toggleDeaf();
                          }}
                        >
                          <AnimatedDeafenIcon deafened={deaf} size={16} />
                          <span>{deaf ? 'Включить звук' : 'Отключить звук'}</span>
                        </button>
                        <button
                          type="button"
                          className={`dock-more-item ${soundboardOpen ? 'active' : ''}`}
                          onClick={() => {
                            setMoreMenuOpen(false);
                            setSoundboardOpen((v) => !v);
                          }}
                        >
                          <Music size={16} />
                          <span>Soundboard</span>
                        </button>
                        <div className="dock-mode-switcher" role="group" aria-label="Режим работы">
                          <span className="dock-mode-label">
                            <Gamepad2 size={13} /> Режим приоритета
                          </span>
                          <div className="dock-mode-pills">
                            {(
                              [
                                { id: 'balanced', label: 'Обычный', hint: 'Средние настройки, экран 1080p/60' },
                                { id: 'comms', label: 'Связь', hint: 'Макс. голос (128 кбит/с) и экран 2K/60' },
                                { id: 'game', label: 'Игра', hint: 'Без экрана, мин. ОЗУ и топ-связь' },
                              ] as const
                            ).map((m) => (
                              <button
                                key={m.id}
                                type="button"
                                className={`dock-mode-pill ${priorityMode === m.id ? 'active' : ''}`}
                                title={m.hint}
                                onClick={() => {
                                  applyPriorityMode(m.id);
                                  setMoreMenuOpen(false);
                                }}
                              >
                                {m.label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="dock-more-item"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            setSettingsTab('voice');
                          }}
                        >
                          <Settings size={16} />
                          <span>Настройки</span>
                        </button>
                      </div>
                    )}
                    <button
                      className={`dock-circle-btn ${moreMenuOpen ? 'active-subtle' : ''}`}
                      onClick={() => {
                        setSoundboardOpen(false);
                        setMoreMenuOpen((v) => !v);
                      }}
                      title="Ещё функции"
                      type="button"
                    >
                      <MoreHorizontal size={22} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Keep remote voice audio elements mounted even while viewing #общий-чат */}
          <div className="remote-audios">
            {peers.map((peer) => (
              <audio
                key={peer.id}
                autoPlay
                muted={deaf}
                ref={(node) => {
                  if (node) {
                    audioRefs.current.set(peer.id, node);
                    node.muted = deaf;
                    node.volume = peerVolumes[peer.uid || peer.id] ?? 1;
                    void applySinkIdToElement(node, activeOutputSinkId);
                    const stream = callRef.current?.remoteStreams.get(peer.id);
                    if (stream) node.srcObject = stream;
                  } else {
                    audioRefs.current.delete(peer.id);
                  }
                }}
              />
            ))}
          </div>

          <div className="footer-status">
            <span>
              <ShieldCheck size={14} /> Хоткей: {formatAcceleratorLabel(audioPrefs.muteShortcut)} ·{' '}
              {priorityMode === 'game'
                ? 'Приоритет: Игра (мин. ОЗУ)'
                : priorityMode === 'comms'
                  ? 'Приоритет: Связь (2K/128 кбит/с)'
                  : eqSettings.enabled
                    ? 'EQ активен'
                    : 'Opus ' + voiceBitrate + ' кбит/с'}
            </span>
            <span>
              <Wifi size={14} />{' '}
              {turnSettings.enabled ? 'STUN + TURN' : 'STUN'}
              {avgRtt !== null ? ` · ${avgRtt} мс` : ''} · Вывод: {activeOutputLabel}
            </span>
          </div>
        </section>
      </div>

      <nav className="mobile-bottom-nav" aria-label="Навигация">
        <button
          type="button"
          className={`mobile-nav-btn ${mobileShowChannels && !settingsTab ? 'active' : ''}`}
          onClick={() => {
            setSettingsTab(null);
            setMobileShowChannels(true);
          }}
        >
          <Users size={19} />
          <span>Каналы</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${!mobileShowChannels && !settingsTab && view === 'chat' ? 'active' : ''}`}
          onClick={() => {
            setSettingsTab(null);
            setMobileShowChannels(false);
            setView('chat');
          }}
        >
          <span className="mobile-nav-icon-wrap">
            <MessageSquare size={19} />
            {unreadChat > 0 && <i className="mobile-nav-badge">{unreadChat}</i>}
          </span>
          <span>Чат</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${!mobileShowChannels && !settingsTab && view === 'voice' ? 'active' : ''}`}
          onClick={() => {
            setSettingsTab(null);
            setMobileShowChannels(false);
            setView('voice');
          }}
        >
          <span className="mobile-nav-icon-wrap">
            <Radio size={19} />
            {joinedRoom && <i className="mobile-nav-dot" />}
          </span>
          <span>Звонок</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${Boolean(settingsTab) ? 'active' : ''}`}
          onClick={() => setSettingsTab('account')}
        >
          <Settings size={19} />
          <span>Настройки</span>
        </button>
      </nav>

      {screenModalOpen && (
        <ScreenShareModal
          initialPrefs={screenPrefs}
          alreadySharing={Boolean(screenStream)}
          onStart={startScreenShare}
          onClose={() => setScreenModalOpen(false)}
        />
      )}

      {settingsTab && (
        <SettingsModal
          close={() => setSettingsTab(null)}
          initialTab={settingsTab}
          inCall={Boolean(joinedRoom)}
          roomId={roomId}
          roomPassword={roomPassword}
          priorityMode={priorityMode}
          onRoomIdChange={(next) => {
            const clean = next.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
            setRoomId(clean);
            localStorage.setItem('bunker-last-room-id', clean);
          }}
          onRoomPasswordChange={(next) => {
            const clean = next.slice(0, 48);
            setRoomPassword(clean);
            localStorage.setItem('bunker-last-room-password', clean);
          }}
          onGenerateRoomId={() => {
            const next = createRoomId();
            setRoomId(next);
            localStorage.setItem('bunker-last-room-id', next);
          }}
          onPriorityModeChange={applyPriorityMode}
          onToggleCallFromSettings={() => {
            if (joinedRoom) {
              leaveCall();
            } else if (roomId.trim()) {
              setSettingsTab(null);
              setView('voice');
              void joinCall();
            }
          }}
          cameraActive={Boolean(cameraStream)}
          screenActive={Boolean(screenStream)}
          authUser={authUser}
          authBusy={authBusy}
          authError={authError}
          displayName={name}
          userProfile={userProfile}
          shellTheme={shellTheme}
          onShellThemeChange={handleShellThemeChange}
          onUserProfileChange={handleUserProfileChange}
          onDisplayNameChange={handleDisplayNameChange}
          onSignInGoogle={() => void handleSignInGoogle()}
          onSignInGuest={() => void handleSignInGuest()}
          onSignOut={() => void handleSignOut()}
          audioInputs={audioInputs}
          audioOutputs={audioOutputs}
          activeInputLabel={activeInputLabel}
          activeOutputLabel={activeOutputLabel}
          audioPrefs={audioPrefs}
          eqSettings={eqSettings}
          voiceBitrate={voiceBitrate}
          gameMode={gameMode}
          minimizeToTray={minimizeToTray}
          cameraPrefs={cameraPrefs}
          screenPrefs={screenPrefs}
          actualCameraSettings={actualCameraSettings}
          actualScreenSettings={actualScreenSettings}
          onRefreshAudioDevices={() => void refreshAudioDevices(false)}
          onAudioPrefsChange={handleAudioPrefsChange}
          onEqSettingsChange={(nextEq) => void handleEqSettingsChange(nextEq)}
          onVoiceBitrateChange={handleVoiceBitrateChange}
          onGameModeChange={handleGameModeChange}
          onMinimizeToTrayChange={handleMinimizeToTrayChange}
          onShortcutChange={handleShortcutChange}
          onPauseShortcut={handlePauseShortcut}
          onCameraPrefsChange={(next) => void handleCameraPrefsChange(next)}
          onScreenPrefsChange={(next) => void handleScreenPrefsChange(next)}
          onTurnChange={setTurnSettings}
        />
      )}
    </main>
  );
}
