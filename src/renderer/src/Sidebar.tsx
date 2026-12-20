import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  LogIn,
  LogOut,
  MicOff,
  MonitorUp,
  PhoneOff,
  Plus,
  Settings,
  Shield,
  UserCircle,
  UserX,
  Users,
  Video,
  Volume2,
} from 'lucide-react';
import { AnimatedDeafenIcon, AnimatedMicIcon } from './AnimatedAudioIcons';
import { MAX_ROOM_PEERS, type PeerInfo, type PeerNetworkStats, type RoomRole, type RoomStatus } from './services/webrtc';
import { formatAcceleratorLabel, type AudioDeviceItem } from './services/audioSettings';
import type { AuthUserInfo } from './services/firebase';
import type { PeerProfileSync } from './services/chatTypes';
import { getBannerBackgroundStyle, getThemeMeta, type UserProfileCustomization } from './services/userProfile';
import { ProfileAvatarMedia, ProfileMediaBackground } from './ProfileMediaView';

type View = 'social' | 'chat' | 'voice';

type Props = {
  view: View;
  setView: (v: View) => void;
  unreadChat: number;
  name: string;
  userProfile: UserProfileCustomization;
  speaking: boolean;
  gameMode: boolean;
  authUser: AuthUserInfo | null;
  authBusy: boolean;
  onSignInGoogle: () => void;
  onSignOut: () => void;
  onOpenAccountSettings: () => void;
  joinedRoom: string;
  roomStatus: RoomStatus;
  peers: PeerInfo[];
  peerProfiles?: Record<string, PeerProfileSync>;
  networkStats: PeerNetworkStats[];
  mic: boolean;
  cameraActive: boolean;
  screenActive: boolean;
  audioInputs: AudioDeviceItem[];
  audioOutputs: AudioDeviceItem[];
  selectedPrimaryInputId: string;
  selectedPrimaryOutputId: string;
  muteShortcut: string;
  onSelectInput: (deviceId: string) => void;
  onSelectOutput: (deviceId: string) => void;
  toggleMic: () => void;
  deaf: boolean;
  toggleDeaf: () => void;
  leaveCall: () => void;
  openSettings: () => void;
  onSelectSelfProfile?: (rect: DOMRect) => void;
  onSelectPeerProfile?: (peerId: string, rect: DOMRect) => void;
  soundFlash?: { senderName: string; soundName: string } | null;
  onCollapse?: () => void;
  turnEnabled: boolean;
  myRole?: RoomRole;
  onKickPeer?: (peerUid: string) => void;
  onForceMutePeer?: (peerUid: string, muted: boolean) => void;
  onToggleAdminPeer?: (peerUid: string) => void;
};

function peerStateText(state: PeerInfo['connectionState']): string {
  switch (state) {
    case 'connected':
      return 'P2P подключён';
    case 'failed':
      return 'Блокировка NAT';
    case 'disconnected':
      return 'Переподключение...';
    default:
      return 'Соединение...';
  }
}

function statusHeading(status: RoomStatus): string {
  switch (status) {
    case 'connected':
      return 'Голосовая связь подключена';
    case 'warning':
      return 'Проблема NAT / нужен TURN';
    case 'connecting':
      return 'Установка P2P...';
    case 'waiting':
      return 'Ожидание участников';
    case 'authenticating':
      return 'Авторизация...';
    case 'joining':
      return 'Подключение к комнате...';
    default:
      return 'Не подключено';
  }
}

function getSignalTier(
  status: RoomStatus,
  stats: PeerNetworkStats[],
): { level: 1 | 2 | 3; color: 'good' | 'warn' | 'bad' | 'idle'; avgRtt: number | null } {
  if (status === 'warning') return { level: 1, color: 'bad', avgRtt: null };
  const rtts = stats.map((s) => s.rttMs).filter((v): v is number => v !== null);
  const maxLoss = Math.max(0, ...stats.map((s) => s.packetLossPct ?? 0));
  if (rtts.length === 0) {
    return { level: status === 'connected' ? 3 : 2, color: status === 'connected' ? 'good' : 'idle', avgRtt: null };
  }
  const avgRtt = Math.round(rtts.reduce((a, b) => a + b, 0) / rtts.length);
  if (avgRtt > 150 || maxLoss > 5) return { level: 1, color: 'bad', avgRtt };
  if (avgRtt > 70 || maxLoss > 1.5) return { level: 2, color: 'warn', avgRtt };
  return { level: 3, color: 'good', avgRtt };
}

export function Sidebar({
  view,
  setView,
  unreadChat,
  name,
  userProfile,
  speaking,
  gameMode,
  authUser,
  authBusy,
  onSignInGoogle,
  onSignOut,
  onOpenAccountSettings,
  joinedRoom,
  roomStatus,
  peers,
  peerProfiles = {},
  networkStats,
  mic,
  cameraActive,
  screenActive,
  audioInputs,
  audioOutputs,
  selectedPrimaryInputId,
  selectedPrimaryOutputId,
  muteShortcut,
  onSelectInput,
  onSelectOutput,
  toggleMic,
  deaf,
  toggleDeaf,
  leaveCall,
  openSettings,
  onSelectSelfProfile,
  onSelectPeerProfile,
  soundFlash,
  onCollapse,
  turnEnabled,
  myRole = 'member',
  onKickPeer,
  onForceMutePeer,
  onToggleAdminPeer,
}: Props) {
  const [deviceMenu, setDeviceMenu] = useState<'input' | 'output' | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!deviceMenu && !statsOpen && !profileOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (bottomRef.current && !bottomRef.current.contains(event.target as Node)) {
        setDeviceMenu(null);
        setStatsOpen(false);
        setProfileOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [deviceMenu, statsOpen, profileOpen]);

  const displayName = name.trim() || authUser?.displayName || 'Участник';
  const initial = displayName.slice(0, 1).toUpperCase();
  const isGoogleUser = Boolean(authUser && !authUser.isAnonymous);
  const avatarUrl = userProfile.avatarDataUrl || authUser?.photoURL || '';
  const avatarKind = userProfile.avatarDataUrl ? userProfile.avatarMediaKind : avatarUrl ? 'image' : 'none';
  const profileStatus =
    userProfile.customStatus.trim() ||
    (joinedRoom
      ? `В комнате ${joinedRoom}`
      : isGoogleUser
        ? 'Google · В сети'
        : 'Гость · В сети');
  const themeMeta = getThemeMeta(userProfile.themeId);
  const accentColor = userProfile.accentColor || themeMeta.accent;
  const bannerStyle = getBannerBackgroundStyle(userProfile);
  const hotkeyHint = muteShortcut ? ` (${formatAcceleratorLabel(muteShortcut)})` : '';
  const signal = getSignalTier(roomStatus, networkStats);

  return (
    <aside className="sidebar">
      <div className="sidebar-search">
        <span className={`search-dot ${joinedRoom ? 'live' : ''}`} />
        <span className="sidebar-search-title">Комната друзей</span>
        {onCollapse && (
          <button
            type="button"
            className="sidebar-collapse-btn"
            onClick={onCollapse}
            title="Свернуть панель каналов"
            aria-label="Свернуть панель"
          >
            <ChevronLeft size={16} />
          </button>
        )}
      </div>

      <div className="sidebar-body">
        <div className="sidebar-section">
          <span>ТЕКСТОВЫЕ КАНАЛЫ</span>
          <button className="tiny-button" aria-label="Перейти в чат" onClick={() => setView('chat')} type="button">
            <Plus size={14} />
          </button>
        </div>

        <button
          className={`channel ${view === 'social' ? 'active' : ''}`}
          onClick={() => setView('social')}
          type="button"
        >
          <Users size={16} /> Друзья и группы
        </button>

        <button
          className={`channel ${view === 'chat' ? 'active' : ''}`}
          onClick={() => setView('chat')}
          type="button"
        >
          <span className="hash">#</span> общий-чат
          {unreadChat > 0 && <span className="unread-badge">{unreadChat}</span>}
        </button>

        <div className="sidebar-section voice-heading">
          <span>ГОЛОСОВЫЕ КАНАЛЫ</span>
          <button
            className="tiny-button"
            aria-label="Перейти в голосовой"
            onClick={() => setView('voice')}
            type="button"
          >
            <Plus size={14} />
          </button>
        </div>

        <button
          className={`channel ${view === 'voice' ? 'active' : ''}`}
          onClick={() => setView('voice')}
          type="button"
        >
          <Volume2 size={17} /> Игровая
          {joinedRoom ? <span className="channel-count">{1 + peers.length}/{MAX_ROOM_PEERS}</span> : null}
        </button>

        <div className="channel-note">
          <span className={joinedRoom ? 'online-dot' : 'offline-dot'} />
          {joinedRoom ? `Комната ${joinedRoom}` : 'Голосовой канал готов'}
        </div>

        <div className="sidebar-section members-heading">
          <span>
            УЧАСТНИКИ — {1 + peers.length} / {MAX_ROOM_PEERS}
          </span>
        </div>

        <div
          className={`member clickable ${speaking && mic && joinedRoom ? 'is-speaking' : ''} ${
            soundFlash && soundFlash.senderName === displayName ? 'sound-flash' : ''
          }`}
          onClick={(e) => onSelectSelfProfile?.(e.currentTarget.getBoundingClientRect())}
          title="Открыть мини-профиль"
        >
          <div className={`avatar me-avatar ${speaking && mic && joinedRoom ? 'speaking-ring' : ''}`}>
            <ProfileAvatarMedia
              src={avatarUrl}
              kind={avatarKind}
              fallbackInitial={initial}
              alt={displayName}
              frame={userProfile.avatarFrame}
              pauseVideo={gameMode}
            />
            <span className={joinedRoom ? 'online' : ''} />
          </div>
          <div className="member-info">
            <strong className="member-name-row">
              {displayName}
              {speaking && mic && joinedRoom && (
                <span className="voice-eq-bars" aria-hidden="true">
                  <i /><i /><i />
                </span>
              )}
            </strong>
            <small>
              {soundFlash && soundFlash.senderName === displayName
                ? `🔊 ${soundFlash.soundName}`
                : joinedRoom
                  ? mic
                    ? 'В голосе'
                    : 'Микрофон выкл.'
                  : 'Готов к игре'}
            </small>
          </div>
          <div className="member-badges">
            {cameraActive && <Video size={13} className="member-media-icon" />}
            {screenActive && <span className="live-mini-badge">LIVE</span>}
            {!mic && <MicOff size={13} className="member-muted-icon" />}
            <span className="owner-tag">ВЫ</span>
          </div>
        </div>

        {peers.map((peer) => {
          const pProfile = peerProfiles[peer.id];
          const avatarSrc = pProfile?.avatarDataUrl || peer.avatarUrl || '';
          const frameClass =
            pProfile?.avatarFrame && pProfile.avatarFrame !== 'none'
              ? `avatar-frame frame-${pProfile.avatarFrame}`
              : '';
          const isFlashing = Boolean(soundFlash && soundFlash.senderName === peer.name);
          return (
            <div
              className={`member clickable ${isFlashing ? 'sound-flash' : ''}`}
              key={peer.id}
              style={
                pProfile?.accentColor ? { borderColor: `${pProfile.accentColor}44` } : undefined
              }
              title={pProfile?.bio || pProfile?.customStatus || 'Открыть мини-профиль'}
              onClick={(e) => onSelectPeerProfile?.(peer.id, e.currentTarget.getBoundingClientRect())}
            >
              <div className={`avatar me-avatar ${frameClass}`}>
                <ProfileAvatarMedia
                  src={avatarSrc}
                  kind={pProfile?.avatarDataUrl ? (pProfile.avatarMediaKind || 'image') : 'image'}
                  fallbackInitial={(peer.name || 'П').slice(0, 1).toUpperCase()}
                  alt={peer.name}
                  pauseVideo={gameMode}
                />
                <span className={`peer-dot ${peer.connectionState}`} />
              </div>
              <div className="member-info">
                <strong>
                  {peer.name}
                  {peer.role === 'owner' && <span className="role-badge owner" title="Владелец">👑</span>}
                  {peer.role === 'admin' && <span className="role-badge admin" title="Админ">★</span>}
                </strong>
                <small>
                  {isFlashing
                    ? `🔊 ${soundFlash?.soundName}`
                    : pProfile?.customStatus || peerStateText(peer.connectionState)}
                </small>
              </div>
              <div className="member-badges">
                {peer.cameraOn && <Video size={13} className="member-media-icon" />}
                {peer.screenOn && <MonitorUp size={13} className="member-media-icon live" />}
                {peer.muted && <MicOff size={13} className="member-muted-icon" />}
                {(myRole === 'owner' || (myRole === 'admin' && peer.role === 'member')) && peer.role !== 'owner' && (
                  <span className="peer-mod-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="mod-mini-btn"
                      title={peer.muted ? 'Снять принудительный мут' : 'Выключить микрофон'}
                      onClick={() => onForceMutePeer?.(peer.uid, !peer.muted)}
                    >
                      <MicOff size={12} />
                    </button>
                    {myRole === 'owner' && (
                      <button
                        type="button"
                        className={`mod-mini-btn ${peer.role === 'admin' ? 'active' : ''}`}
                        title={peer.role === 'admin' ? 'Снять админку' : 'Назначить админом'}
                        onClick={() => onToggleAdminPeer?.(peer.uid)}
                      >
                        <Shield size={12} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="mod-mini-btn danger"
                      title="Удалить из комнаты"
                      onClick={() => onKickPeer?.(peer.uid)}
                    >
                      <UserX size={12} />
                    </button>
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="sidebar-bottom" ref={bottomRef}>
        {deviceMenu && (
          <div className="device-popover">
            <div className="device-popover-head">
              {deviceMenu === 'input' ? 'Устройство ввода (микрофон)' : 'Устройство вывода (звук)'}
            </div>
            <div className="device-popover-list">
              <button
                type="button"
                className={`device-popover-item ${
                  (deviceMenu === 'input' ? selectedPrimaryInputId : selectedPrimaryOutputId) === '' ? 'selected' : ''
                }`}
                onClick={() => {
                  if (deviceMenu === 'input') onSelectInput('');
                  else onSelectOutput('');
                  setDeviceMenu(null);
                }}
              >
                <span>По умолчанию системы</span>
                {(deviceMenu === 'input' ? selectedPrimaryInputId : selectedPrimaryOutputId) === '' && (
                  <Check size={14} />
                )}
              </button>
              {(deviceMenu === 'input' ? audioInputs : audioOutputs).map((dev) => {
                const isSelected =
                  (deviceMenu === 'input' ? selectedPrimaryInputId : selectedPrimaryOutputId) === dev.deviceId;
                return (
                  <button
                    key={dev.deviceId}
                    type="button"
                    className={`device-popover-item ${isSelected ? 'selected' : ''}`}
                    onClick={() => {
                      if (deviceMenu === 'input') onSelectInput(dev.deviceId);
                      else onSelectOutput(dev.deviceId);
                      setDeviceMenu(null);
                    }}
                  >
                    <span title={dev.label}>{dev.label}</span>
                    {isSelected && <Check size={14} />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {statsOpen && joinedRoom && (
          <div className="stats-popover">
            <div className="device-popover-head">Мониторинг P2P-сети (getStats)</div>
            {networkStats.length === 0 ? (
              <div className="stats-empty">Ожидание подключения участников...</div>
            ) : (
              <div className="stats-list">
                {networkStats.map((stat) => (
                  <div className="stats-peer-card" key={stat.peerId}>
                    <div className="stats-peer-head">
                      <strong>{stat.peerName}</strong>
                      <span className={`route-pill ${stat.routeType === 'TURN' ? 'turn' : 'p2p'}`}>
                        {stat.routeType}
                      </span>
                    </div>
                    <div className="stats-metrics">
                      <span>Пинг (RTT): <b>{stat.rttMs !== null ? `${stat.rttMs} мс` : '—'}</b></span>
                      <span
                        className="stats-latency-highlight"
                        title="≈ Задержка голоса = RTT / 2 + jitterBuffer (мс) + ~20 мс"
                      >
                        ≈ Задержка голоса: <b>{stat.voiceLatencyMs !== null ? `~${stat.voiceLatencyMs} мс` : '—'}</b>
                      </span>
                      <span>JitterBuffer: <b>{stat.jitterBufferMs !== null ? `${stat.jitterBufferMs} мс` : '—'}</b></span>
                      <span>Джиттер: <b>{stat.jitterMs !== null ? `${stat.jitterMs} мс` : '—'}</b></span>
                      <span>Потери: <b>{stat.packetLossPct !== null ? `${stat.packetLossPct}%` : '—'}</b></span>
                      <span>Аудио / Видео: <b>{stat.audioBitrateKbps} / {stat.videoBitrateKbps} кбит/с</b></span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {joinedRoom && (
          <div className={`voice-connection-card ${roomStatus}`}>
            <button
              type="button"
              className="voice-signal-btn"
              onClick={() => {
                setDeviceMenu(null);
                setStatsOpen((v) => !v);
              }}
              title="Нажмите для подробной статистики пинга и потерь"
            >
              <span className={`signal-bars ${signal.color}`}>
                <i className={signal.level >= 1 ? 'on' : ''} />
                <i className={signal.level >= 2 ? 'on' : ''} />
                <i className={signal.level >= 3 ? 'on' : ''} />
              </span>
              <span className="signal-ping">
                {signal.avgRtt !== null ? `${signal.avgRtt} мс` : '—'}
              </span>
            </button>
            <div className="voice-connection-info">
              <div className="voice-connection-title">
                <span>{statusHeading(roomStatus)}</span>
              </div>
              <small>
                Игровая · {joinedRoom} · {turnEnabled ? 'STUN + TURN' : 'STUN'}
              </small>
            </div>
            <button
              className="icon-button danger"
              onClick={leaveCall}
              title="Отключиться от голоса"
              type="button"
            >
              <PhoneOff size={15} />
            </button>
          </div>
        )}

        {profileOpen && (
          <div
            className="discord-profile-popout"
            style={{ '--profile-accent': accentColor, background: themeMeta.bg } as React.CSSProperties}
          >
            <ProfileMediaBackground
              src={userProfile.miniBgDataUrl || userProfile.bannerDataUrl}
              kind={userProfile.miniBgDataUrl ? userProfile.miniBgMediaKind : userProfile.bannerMediaKind}
              fallbackStyle={bannerStyle}
              className="discord-popout-banner"
              pauseVideo={gameMode}
            />
            <div className="discord-popout-body">
              <div className="discord-popout-avatar-wrap">
                <div className="avatar discord-popout-avatar">
                  <ProfileAvatarMedia
                    src={avatarUrl}
                    kind={avatarKind}
                    fallbackInitial={initial}
                    alt={displayName}
                    frame={userProfile.avatarFrame}
                    pauseVideo={gameMode}
                  />
                  <span className={`discord-status-dot ${joinedRoom ? 'online' : isGoogleUser ? 'online' : 'idle'}`} />
                </div>
                <span className={`auth-kind-pill ${isGoogleUser ? 'google' : 'guest'}`}>
                  {isGoogleUser ? 'Google' : 'Гость'}
                </span>
              </div>
              <div className="discord-popout-identity">
                <strong>{displayName}</strong>
                <small>{isGoogleUser ? authUser?.email || 'Google Аккаунт' : 'Анонимная сессия'}</small>
              </div>
              <div className="discord-popout-status">
                <span className={joinedRoom ? 'online-dot' : 'offline-dot'} />
                <span>{profileStatus}</span>
              </div>
              {userProfile.bio.trim() && (
                <div className="discord-popout-bio">
                  <small>О СЕБЕ</small>
                  <p>{userProfile.bio}</p>
                </div>
              )}
              <div className="discord-popout-actions">
                {!isGoogleUser ? (
                  <button
                    type="button"
                    className="join-button compact-btn full-width"
                    style={{ background: accentColor }}
                    disabled={authBusy}
                    onClick={() => {
                      setProfileOpen(false);
                      onSignInGoogle();
                    }}
                  >
                    <LogIn size={14} />
                    {authBusy ? 'Вход...' : 'Войти через Google'}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="secondary-button compact-btn danger-outline full-width"
                    disabled={authBusy}
                    onClick={() => {
                      setProfileOpen(false);
                      onSignOut();
                    }}
                  >
                    <LogOut size={14} />
                    Выйти из аккаунта
                  </button>
                )}
                <button
                  type="button"
                  className="secondary-button compact-btn full-width"
                  onClick={() => {
                    setProfileOpen(false);
                    onOpenAccountSettings();
                  }}
                >
                  <UserCircle size={14} />
                  Редактировать профиль
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="profile-mini">
          <button
            type="button"
            className="profile-trigger"
            onClick={() => {
              setDeviceMenu(null);
              setStatsOpen(false);
              setProfileOpen((v) => !v);
            }}
            title="Карточка профиля и настройки"
          >
            <div className={`avatar me-avatar ${speaking && mic && joinedRoom ? 'speaking-ring' : ''}`}>
              <ProfileAvatarMedia
                src={avatarUrl}
                kind={avatarKind}
                fallbackInitial={initial}
                alt={displayName}
                frame={userProfile.avatarFrame}
                pauseVideo={gameMode}
              />
              <span className={joinedRoom || isGoogleUser ? 'online' : ''} />
            </div>
            <div className="profile-copy">
              <strong>{displayName}</strong>
              <small className="profile-status-line">{profileStatus}</small>
            </div>
          </button>

          <div className={`split-control ${mic ? '' : 'is-muted'}`}>
            <button
              className={`split-main ${mic ? '' : 'disabled'}`}
              onClick={toggleMic}
              title={`${mic ? 'Выключить микрофон' : 'Включить микрофон'}${hotkeyHint}`}
              type="button"
            >
              <AnimatedMicIcon muted={!mic} size={16} />
            </button>
            <button
              className={`split-arrow ${deviceMenu === 'input' ? 'open' : ''}`}
              onClick={() => {
                setStatsOpen(false);
                setProfileOpen(false);
                setDeviceMenu((m) => (m === 'input' ? null : 'input'));
              }}
              title="Выбрать микрофон"
              type="button"
            >
              <ChevronDown size={12} />
            </button>
          </div>

          <div className={`split-control ${deaf ? 'is-muted' : ''}`}>
            <button
              className={`split-main ${deaf ? 'disabled' : ''}`}
              onClick={toggleDeaf}
              title={deaf ? 'Включить звук' : 'Отключить звук'}
              type="button"
            >
              <AnimatedDeafenIcon deafened={deaf} size={16} />
            </button>
            <button
              className={`split-arrow ${deviceMenu === 'output' ? 'open' : ''}`}
              onClick={() => {
                setStatsOpen(false);
                setProfileOpen(false);
                setDeviceMenu((m) => (m === 'output' ? null : 'output'));
              }}
              title="Выбрать устройство вывода"
              type="button"
            >
              <ChevronDown size={12} />
            </button>
          </div>

          <button className="icon-button settings-gear-btn" onClick={openSettings} title="Настройки" type="button">
            <Settings size={16} />
          </button>
        </div>
      </div>
    </aside>
  );
}
