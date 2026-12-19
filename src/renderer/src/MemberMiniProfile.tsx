import { useEffect, useMemo } from 'react';
import { MicOff, MonitorUp, Video, Volume2, Wifi, X } from 'lucide-react';
import type { PeerInfo, PeerNetworkStats } from './services/webrtc';
import type { PeerProfileSync } from './services/chatTypes';
import {
  getBannerBackgroundStyle,
  getThemeMeta,
  type AvatarFrameId,
  type UserProfileCustomization,
} from './services/userProfile';
import { ProfileAvatarMedia, ProfileMediaBackground } from './ProfileMediaView';

export type MiniProfileAnchor = {
  top: number;
  left: number;
  right: number;
  bottom: number;
};

export type MiniProfileTarget =
  | { kind: 'self'; anchor?: MiniProfileAnchor }
  | { kind: 'peer'; peerId: string; anchor?: MiniProfileAnchor };

type Props = {
  target: MiniProfileTarget;
  localName: string;
  localMic: boolean;
  localSpeaking: boolean;
  localProfile: UserProfileCustomization;
  localFallbackAvatar: string;
  gameMode: boolean;
  peers: PeerInfo[];
  peerProfiles: Record<string, PeerProfileSync>;
  networkStats: PeerNetworkStats[];
  peerVolumes: Record<string, number>;
  onPeerVolumeChange: (peerNameOrId: string, volume: number) => void;
  onOpenProfileEditor: () => void;
  onClose: () => void;
};

const CARD_WIDTH = 316;
const CARD_EST_HEIGHT = 310;
const EDGE_PAD = 14;
const GAP = 10;

function computePopoverStyle(anchor?: MiniProfileAnchor): React.CSSProperties {
  if (!anchor || typeof window === 'undefined') {
    return {
      left: '50%',
      top: '50%',
      transform: 'translate(-50%, -50%)',
    };
  }
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  // Prefer opening beside the clicked pill: to the right if on left side, else to the left.
  let left: number;
  if (anchor.left < vw / 2) {
    left = anchor.right + GAP;
    if (left + CARD_WIDTH > vw - EDGE_PAD) {
      left = Math.max(EDGE_PAD, vw - CARD_WIDTH - EDGE_PAD);
    }
  } else {
    left = anchor.left - CARD_WIDTH - GAP;
    if (left < EDGE_PAD) {
      left = Math.min(vw - CARD_WIDTH - EDGE_PAD, anchor.right + GAP);
    }
  }
  left = Math.max(EDGE_PAD, Math.min(vw - CARD_WIDTH - EDGE_PAD, left));

  let top = anchor.top;
  if (top + CARD_EST_HEIGHT > vh - EDGE_PAD) {
    top = Math.max(EDGE_PAD, vh - CARD_EST_HEIGHT - EDGE_PAD);
  }
  top = Math.max(EDGE_PAD, top);

  return {
    left: Math.round(left),
    top: Math.round(top),
  };
}

export function MemberMiniProfile({
  target,
  localName,
  localMic,
  localSpeaking,
  localProfile,
  localFallbackAvatar,
  gameMode,
  peers,
  peerProfiles,
  networkStats,
  peerVolumes,
  onPeerVolumeChange,
  onOpenProfileEditor,
  onClose,
}: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const posStyle = useMemo(() => computePopoverStyle(target.anchor), [target.anchor]);

  if (target.kind === 'self') {
    const accent = localProfile.accentColor || '#5865f2';
    const theme = getThemeMeta(localProfile.themeId);
    const bannerStyle = getBannerBackgroundStyle(localProfile);
    // Use mini-profile background if set; otherwise reuse banner media across the whole card backdrop.
    const fullBgSrc = localProfile.miniBgDataUrl || localProfile.bannerDataUrl || '';
    const fullBgKind = localProfile.miniBgDataUrl
      ? localProfile.miniBgMediaKind
      : localProfile.bannerDataUrl
        ? localProfile.bannerMediaKind
        : 'none';
    const fullBgStyle: React.CSSProperties =
      fullBgSrc && fullBgKind === 'image'
        ? {
            backgroundImage: `url(${fullBgSrc})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }
        : { background: theme.bg };

    return (
      <div className="mini-profile-backdrop transparent" onClick={onClose}>
        <div
          className="member-mini-profile has-full-bg"
          style={{ ...posStyle, width: CARD_WIDTH, borderColor: `${accent}66` }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Full-card banner / mini-profile media background */}
          <div className="mmp-full-bg" style={fullBgStyle}>
            {fullBgSrc && fullBgKind === 'video' && (
              <ProfileMediaBackground
                src={fullBgSrc}
                kind="video"
                pauseVideo={gameMode}
                className="mmp-full-bg-media"
              />
            )}
            <div className="mmp-full-bg-scrim" />
          </div>

          <div className="mmp-banner" style={bannerStyle}>
            {localProfile.bannerDataUrl && (
              <ProfileMediaBackground
                src={localProfile.bannerDataUrl}
                kind={localProfile.bannerMediaKind}
                fallbackStyle={bannerStyle}
                pauseVideo={gameMode}
                className="mmp-banner-media"
              />
            )}
            <div className="mmp-banner-fade" />
            <button type="button" className="mmp-close" onClick={onClose} title="Закрыть">
              <X size={14} />
            </button>
          </div>

          <div className="mmp-body">
            <div className="mmp-avatar-row">
              <div className={`mmp-avatar ${localSpeaking && localMic ? 'speaking-ring' : ''}`}>
                <ProfileAvatarMedia
                  src={localProfile.avatarDataUrl || localFallbackAvatar}
                  kind={localProfile.avatarDataUrl ? localProfile.avatarMediaKind : 'image'}
                  alt={localName}
                  fallbackInitial={(localName.trim() || 'У').slice(0, 1).toUpperCase()}
                  frame={localProfile.avatarFrame}
                  pauseVideo={gameMode}
                />
              </div>
              <span className="owner-tag">ВЫ</span>
            </div>

            <div className="mmp-name-block">
              <h3>{localName}</h3>
              {localProfile.customStatus && <p className="mmp-status">{localProfile.customStatus}</p>}
              {!localMic && (
                <span className="mmp-badge muted">
                  <MicOff size={11} /> Микрофон выключен
                </span>
              )}
            </div>

            {localProfile.bio && <div className="mmp-bio">{localProfile.bio}</div>}

            <div className="mmp-actions">
              <button
                type="button"
                className="mmp-edit-btn"
                style={{ background: accent }}
                onClick={() => {
                  onClose();
                  onOpenProfileEditor();
                }}
              >
                Редактировать профиль
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const peer = peers.find((p) => p.id === target.peerId);
  if (!peer) return null;
  const pProfile = peerProfiles[peer.id];
  const stat = networkStats.find((s) => s.peerId === peer.id);
  const accent = pProfile?.accentColor || '#5865f2';
  const bannerColor = pProfile?.bannerColor || accent;
  const avatarSrc = pProfile?.avatarDataUrl || peer.avatarUrl || '';
  const avatarKind = pProfile?.avatarDataUrl ? (pProfile.avatarMediaKind || 'image') : 'image';
  const frameId = (pProfile?.avatarFrame || 'none') as AvatarFrameId;
  const volKey = peer.uid || peer.id;
  const vol = peerVolumes[volKey] ?? 1;

  return (
    <div className="mini-profile-backdrop transparent" onClick={onClose}>
      <div
        className="member-mini-profile has-full-bg"
        style={{ ...posStyle, width: CARD_WIDTH, borderColor: `${accent}66` }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="mmp-full-bg"
          style={{
            background: `linear-gradient(160deg, ${bannerColor}55 0%, #11131a 60%, #0d0f14 100%)`,
          }}
        >
          <div className="mmp-full-bg-scrim" />
        </div>

        <div
          className="mmp-banner"
          style={{
            background: `linear-gradient(135deg, ${bannerColor} 0%, #181a22 100%)`,
          }}
        >
          <div className="mmp-banner-fade" />
          <button type="button" className="mmp-close" onClick={onClose} title="Закрыть">
            <X size={14} />
          </button>
        </div>

        <div className="mmp-body">
          <div className="mmp-avatar-row">
            <div className="mmp-avatar">
              <ProfileAvatarMedia
                src={avatarSrc}
                kind={avatarKind}
                alt={peer.name}
                fallbackInitial={(peer.name || 'П').slice(0, 1).toUpperCase()}
                frame={frameId}
                pauseVideo={gameMode}
              />
              <span className={`peer-dot ${peer.connectionState}`} />
            </div>
            <div className="mmp-media-flags">
              {peer.cameraOn && (
                <span className="mmp-badge">
                  <Video size={11} /> Камера
                </span>
              )}
              {peer.screenOn && (
                <span className="mmp-badge live">
                  <MonitorUp size={11} /> Экран
                </span>
              )}
              {peer.muted && (
                <span className="mmp-badge muted">
                  <MicOff size={11} /> Без микрофона
                </span>
              )}
            </div>
          </div>

          <div className="mmp-name-block">
            <h3>{peer.name}</h3>
            {pProfile?.customStatus && <p className="mmp-status">{pProfile.customStatus}</p>}
          </div>

          {pProfile?.bio && <div className="mmp-bio">{pProfile.bio}</div>}

          {stat && (
            <div className="mmp-stats-grid">
              <div>
                <span>Пинг</span>
                <strong>{stat.rttMs !== null ? `${stat.rttMs} мс` : '—'}</strong>
              </div>
              <div>
                <span>Задержка голоса</span>
                <strong>{stat.voiceLatencyMs !== null ? `≈ ${stat.voiceLatencyMs} мс` : '—'}</strong>
              </div>
              <div>
                <span>Маршрут</span>
                <strong>
                  <Wifi size={11} style={{ marginRight: 3, verticalAlign: '-1px' }} />
                  {stat.routeType}
                </strong>
              </div>
            </div>
          )}

          <div className="mmp-volume-box">
            <div className="mmp-volume-head">
              <span>
                <Volume2 size={13} /> Громкость участника
              </span>
              <strong>{Math.round(vol * 100)}%</strong>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={vol}
              onChange={(e) => onPeerVolumeChange(volKey, Number(e.target.value))}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
