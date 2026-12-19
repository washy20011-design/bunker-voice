import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Expand,
  Gamepad2,
  Headphones,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  Shrink,
  SlidersHorizontal,
  Video,
} from 'lucide-react';
import type { PeerInfo } from './services/webrtc';
import { applySinkIdToElement } from './services/audioSettings';
import {
  QUALITY_PRESETS,
  formatActualVideoSettings,
  type ActualVideoSettings,
  type ScreenSharePreferences,
} from './services/mediaSettings';

type VideoTileData = {
  key: string;
  label: string;
  kind: 'camera' | 'screen';
  isLocal: boolean;
  stream: MediaStream;
  actualSettings?: ActualVideoSettings;
};

type Props = {
  localName: string;
  localCameraStream?: MediaStream;
  localScreenStream?: MediaStream;
  actualCameraSettings: ActualVideoSettings;
  actualScreenSettings: ActualVideoSettings;
  screenPrefs: ScreenSharePreferences;
  peers: PeerInfo[];
  remoteCameraStreams: Map<string, MediaStream>;
  remoteScreenStreams: Map<string, MediaStream>;
  remoteScreenAudioStreams: Map<string, MediaStream>;
  deaf: boolean;
  mic: boolean;
  gameMode: boolean;
  outputSinkId: string;
  onToggleMic: () => void;
  onToggleDeaf: () => void;
  onQuickScreenPreset: (resolution: ScreenSharePreferences['resolution'], fps: ScreenSharePreferences['fps']) => void;
  onChangeScreenSource: () => void;
};

function VideoElement({ stream, mirror }: { stream: MediaStream; mirror?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    node.srcObject = stream;
    void node.play().catch(() => undefined);
    return () => {
      node.srcObject = null;
    };
  }, [stream]);

  return <video ref={ref} autoPlay playsInline muted className={mirror ? 'mirrored' : undefined} />;
}

function RemoteAudioElement({
  stream,
  muted,
  sinkId,
}: {
  stream: MediaStream;
  muted: boolean;
  sinkId: string;
}) {
  const ref = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    node.srcObject = stream;
    node.muted = muted;
    void applySinkIdToElement(node, sinkId);
    void node.play().catch(() => undefined);
  }, [stream, muted, sinkId]);

  return <audio ref={ref} autoPlay muted={muted} />;
}

function TileBody({
  tile,
  gameMode,
  focused,
  isFullscreen,
  onToggleFocus,
  onToggleFullscreen,
}: {
  tile: VideoTileData;
  gameMode: boolean;
  focused: boolean;
  isFullscreen: boolean;
  onToggleFocus: () => void;
  onToggleFullscreen: () => void;
}) {
  const previewPaused = gameMode && tile.isLocal;
  const lastTapRef = useRef(0);

  const handleTouchEnd = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 320) {
      lastTapRef.current = 0;
      onToggleFullscreen();
    } else {
      lastTapRef.current = now;
    }
  };

  return (
    <div
      className={`video-tile ${focused ? 'focused' : ''} ${isFullscreen ? 'native-fs' : ''}`}
      onClick={onToggleFocus}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onToggleFullscreen();
      }}
      onTouchEnd={handleTouchEnd}
    >
      {previewPaused ? (
        <div className="paused-preview-box">
          <Gamepad2 size={28} />
          <strong>Превью на паузе (Игровой режим)</strong>
          <span>
            Трансляция {tile.kind === 'screen' ? 'экрана' : 'камеры'} идёт собеседникам без нагрузки на GPU
          </span>
        </div>
      ) : (
        <VideoElement stream={tile.stream} mirror={tile.isLocal && tile.kind === 'camera'} />
      )}

      <div className="tile-overlay-top">
        <span className={`tile-badge ${tile.kind}`}>
          {tile.kind === 'screen' ? <MonitorUp size={12} /> : <Video size={12} />}
          {tile.kind === 'screen' ? 'ЭКРАН' : 'КАМЕРА'}
        </span>
        {tile.actualSettings && (
          <span className="tile-telemetry">
            Факт: {formatActualVideoSettings(tile.actualSettings)}
          </span>
        )}
        <div className="tile-overlay-actions">
          <button
            className="tile-expand"
            onClick={(e) => {
              e.stopPropagation();
              onToggleFocus();
            }}
            title={focused ? 'Выйти из Focus Mode' : 'Focus Mode'}
            type="button"
          >
            {focused ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          <button
            className="tile-expand"
            onClick={(e) => {
              e.stopPropagation();
              onToggleFullscreen();
            }}
            title={isFullscreen ? 'Выйти из полноэкранного режима (Esc)' : 'На весь экран (двойной клик/тап)'}
            type="button"
          >
            {isFullscreen ? <Shrink size={14} /> : <Expand size={14} />}
          </button>
        </div>
      </div>
      <div className="tile-overlay-bottom">
        <span>{tile.label}</span>
      </div>
    </div>
  );
}

export function VideoStage({
  localName,
  localCameraStream,
  localScreenStream,
  actualCameraSettings,
  actualScreenSettings,
  screenPrefs,
  peers,
  remoteCameraStreams,
  remoteScreenStreams,
  remoteScreenAudioStreams,
  deaf,
  mic,
  gameMode,
  outputSinkId,
  onToggleMic,
  onToggleDeaf,
  onQuickScreenPreset,
  onChangeScreenSource,
}: Props) {
  const [spotlightKey, setSpotlightKey] = useState<string | null>(null);
  const [fullscreenKey, setFullscreenKey] = useState<string | null>(null);
  const [fsHudVisible, setFsHudVisible] = useState(true);

  const fsHostRef = useRef<HTMLDivElement>(null);
  const hudTimerRef = useRef<number | undefined>(undefined);

  const tiles: VideoTileData[] = [];
  if (localScreenStream) {
    tiles.push({
      key: 'local-screen',
      label: `${localName} (ваш экран)`,
      kind: 'screen',
      isLocal: true,
      stream: localScreenStream,
      actualSettings: actualScreenSettings,
    });
  }
  if (localCameraStream) {
    tiles.push({
      key: 'local-camera',
      label: `${localName} (вы)`,
      kind: 'camera',
      isLocal: true,
      stream: localCameraStream,
      actualSettings: actualCameraSettings,
    });
  }

  for (const peer of peers) {
    const screenStream = peer.screenOn ? remoteScreenStreams.get(peer.id) : undefined;
    if (screenStream) {
      tiles.push({
        key: `peer-screen-${peer.id}`,
        label: `${peer.name} (экран)`,
        kind: 'screen',
        isLocal: false,
        stream: screenStream,
      });
    }
    const camStream = peer.cameraOn ? remoteCameraStreams.get(peer.id) : undefined;
    if (camStream) {
      tiles.push({
        key: `peer-camera-${peer.id}`,
        label: peer.name,
        kind: 'camera',
        isLocal: false,
        stream: camStream,
      });
    }
  }

  const bumpFsHud = useCallback(() => {
    setFsHudVisible(true);
    window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => {
      setFsHudVisible(false);
    }, 2400);
  }, []);

  const exitNativeFullscreen = useCallback(async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
    }
    setFullscreenKey(null);
  }, []);

  const toggleFullscreenForTile = useCallback(
    async (tileKey: string) => {
      const host = fsHostRef.current;
      if (document.fullscreenElement && fullscreenKey === tileKey) {
        await exitNativeFullscreen();
        return;
      }
      setSpotlightKey(tileKey);
      setFullscreenKey(tileKey);
      bumpFsHud();
      if (host && typeof host.requestFullscreen === 'function') {
        try {
          await host.requestFullscreen();
        } catch {
          // Fallback to Focus Mode if browser/WebView denies native fullscreen
          setFullscreenKey(null);
        }
      }
    },
    [bumpFsHud, exitNativeFullscreen, fullscreenKey],
  );

  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement && fsHostRef.current === document.fullscreenElement);
      if (!active) {
        setFullscreenKey(null);
        window.clearTimeout(hudTimerRef.current);
        setFsHudVisible(true);
      } else {
        bumpFsHud();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.fullscreenElement) {
          void exitNativeFullscreen();
        } else if (spotlightKey) {
          setSpotlightKey(null);
        }
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
      window.clearTimeout(hudTimerRef.current);
    };
  }, [bumpFsHud, exitNativeFullscreen, spotlightKey]);

  useEffect(() => {
    if (spotlightKey && !tiles.some((tile) => tile.key === spotlightKey)) {
      setSpotlightKey(null);
      if (document.fullscreenElement) {
        void exitNativeFullscreen();
      }
    }
  }, [exitNativeFullscreen, spotlightKey, tiles]);

  const activeAudioStreams = peers
    .filter((peer) => peer.screenOn && peer.screenAudioOn)
    .map((peer) => ({ id: peer.id, stream: remoteScreenAudioStreams.get(peer.id) }))
    .filter((item): item is { id: string; stream: MediaStream } => Boolean(item.stream));

  if (tiles.length === 0 && activeAudioStreams.length === 0) {
    return null;
  }

  const spotlightTile = spotlightKey ? tiles.find((tile) => tile.key === spotlightKey) ?? null : null;
  const secondaryTiles = spotlightTile ? tiles.filter((tile) => tile.key !== spotlightTile.key) : tiles;
  const isNativeFs = Boolean(fullscreenKey && spotlightTile?.key === fullscreenKey);

  return (
    <div className="video-stage">
      <div
        ref={fsHostRef}
        className={`video-fs-host ${isNativeFs ? 'is-fullscreen' : ''} ${isNativeFs && !fsHudVisible ? 'hud-hidden' : ''}`}
        onMouseMove={isNativeFs ? bumpFsHud : undefined}
        onTouchStart={isNativeFs ? bumpFsHud : undefined}
      >
        {spotlightTile && (
          <div className="video-spotlight">
            <TileBody
              tile={spotlightTile}
              gameMode={gameMode}
              focused
              isFullscreen={isNativeFs}
              onToggleFocus={() => {
                if (isNativeFs) {
                  void exitNativeFullscreen();
                } else {
                  setSpotlightKey(null);
                }
              }}
              onToggleFullscreen={() => void toggleFullscreenForTile(spotlightTile.key)}
            />
          </div>
        )}

        {(isNativeFs || spotlightTile) && spotlightTile && (
          <div
            className={`video-fs-bar ${isNativeFs && !fsHudVisible ? 'hidden' : ''}`}
            onMouseEnter={() => {
              window.clearTimeout(hudTimerRef.current);
              setFsHudVisible(true);
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="video-fs-meta">
              <span className={`tile-badge ${spotlightTile.kind}`}>
                {spotlightTile.kind === 'screen' ? <MonitorUp size={12} /> : <Video size={12} />}
                {spotlightTile.kind === 'screen' ? 'ЭКРАН' : 'КАМЕРА'}
              </span>
              <strong>{spotlightTile.label}</strong>
              {spotlightTile.actualSettings && (
                <small>{formatActualVideoSettings(spotlightTile.actualSettings)}</small>
              )}
            </div>
            <div className="video-fs-actions">
              <button
                type="button"
                className={`fs-ctrl-btn ${mic ? '' : 'muted'}`}
                onClick={onToggleMic}
                title={mic ? 'Выключить микрофон' : 'Включить микрофон'}
              >
                {mic ? <Mic size={15} /> : <MicOff size={15} />}
              </button>
              <button
                type="button"
                className={`fs-ctrl-btn ${deaf ? 'muted' : ''}`}
                onClick={onToggleDeaf}
                title={deaf ? 'Включить звук' : 'Выключить звук'}
              >
                <Headphones size={15} />
              </button>
              <button
                type="button"
                className="fs-ctrl-btn"
                onClick={() => {
                  if (isNativeFs) void exitNativeFullscreen();
                  setSpotlightKey(null);
                }}
                title="Свернуть из Focus Mode (Esc)"
              >
                <Minimize2 size={15} />
                <span>Сетка</span>
              </button>
              <button
                type="button"
                className="fs-ctrl-btn primary"
                onClick={() => void toggleFullscreenForTile(spotlightTile.key)}
                title={isNativeFs ? 'Выйти из полного экрана (Esc)' : 'Во весь экран'}
              >
                {isNativeFs ? <Shrink size={15} /> : <Expand size={15} />}
                <span>{isNativeFs ? 'Выход' : 'Весь экран'}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {secondaryTiles.length > 0 && (
        <div className={`video-grid ${secondaryTiles.length === 1 && !spotlightTile ? 'single' : ''}`}>
          {secondaryTiles.map((tile) => (
            <TileBody
              key={tile.key}
              tile={tile}
              gameMode={gameMode}
              focused={false}
              isFullscreen={false}
              onToggleFocus={() => setSpotlightKey(tile.key === spotlightKey ? null : tile.key)}
              onToggleFullscreen={() => void toggleFullscreenForTile(tile.key)}
            />
          ))}
        </div>
      )}

      {localScreenStream && (
        <div className="stream-quick-bar">
          <div className="stream-quick-info">
            <MonitorUp size={14} />
            <span>
              Стрим экрана · <strong>{formatActualVideoSettings(actualScreenSettings)}</strong>
            </span>
          </div>
          <div className="stream-quick-presets">
            {QUALITY_PRESETS.map((preset) => {
              const active = screenPrefs.resolution === preset.resolution && screenPrefs.fps === preset.fps;
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`chip-button compact ${active ? 'active' : ''} ${preset.tier === 'experimental' ? 'exp' : ''}`}
                  onClick={() => onQuickScreenPreset(preset.resolution, preset.fps)}
                >
                  {preset.label}
                </button>
              );
            })}
            <button type="button" className="chip-button compact" onClick={onChangeScreenSource}>
              <SlidersHorizontal size={12} /> Источник
            </button>
          </div>
        </div>
      )}

      <div className="remote-audios">
        {activeAudioStreams.map((item) => (
          <RemoteAudioElement key={item.id} stream={item.stream} muted={deaf} sinkId={outputSinkId} />
        ))}
      </div>
    </div>
  );
}
