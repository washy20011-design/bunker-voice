import { useEffect, useState } from 'react';
import {
  Activity,
  AudioLines,
  Camera,
  Check,
  Eye,
  EyeOff,
  Gamepad2,
  Headphones,
  Keyboard,
  Mic,
  MonitorUp,
  Phone,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sliders,
  UserCircle,
  Wifi,
} from 'lucide-react';
import type { AuthUserInfo } from './services/firebase';
import type { UserProfileCustomization } from './services/userProfile';
import { ProfileEditorPanel } from './ProfileEditorPanel';
import { getAppVersion } from './services/platform';
import type { ShellThemeId } from './services/shellTheme';
import { ProfileAvatarMedia } from './ProfileMediaView';
import {
  DEFAULT_TURN_SETTINGS,
  loadTurnSettings,
  saveTurnSettings,
  validateTurnSettings,
  type TurnSettings,
} from './services/networkConfig';
import {
  FPS_OPTIONS,
  RESOLUTION_OPTIONS,
  enumerateVideoDevices,
  formatActualVideoSettings,
  type ActualVideoSettings,
  type CameraPreferences,
  type ScreenSharePreferences,
} from './services/mediaSettings';
import {
  DEFAULT_AUDIO_PREFERENCES,
  EQ_BANDS,
  EQ_PRESETS,
  formatAcceleratorLabel,
  keyEventToAccelerator,
  type AudioDeviceItem,
  type AudioPreferences,
  type EqPresetId,
  type EqualizerSettings,
} from './services/audioSettings';
import { VOICE_BITRATE_OPTIONS, type VoiceBitrateKbps } from './services/opusSdp';
import { isElectron } from './services/platform';

type Tab = 'account' | 'calls' | 'voice' | 'eq' | 'game' | 'network';

type Props = {
  close: () => void;
  initialTab?: Tab;
  inCall?: boolean;
  roomId?: string;
  roomPassword?: string;
  priorityMode?: 'balanced' | 'comms' | 'game';
  onRoomIdChange?: (next: string) => void;
  onRoomPasswordChange?: (next: string) => void;
  onGenerateRoomId?: () => void;
  onPriorityModeChange?: (mode: 'balanced' | 'comms' | 'game') => void;
  onToggleCallFromSettings?: () => void;
  cameraActive?: boolean;
  screenActive?: boolean;
  authUser: AuthUserInfo | null;
  authBusy: boolean;
  authError: string;
  displayName: string;
  userProfile: UserProfileCustomization;
  shellTheme: ShellThemeId;
  onShellThemeChange: (next: ShellThemeId) => void;
  onUserProfileChange: (next: UserProfileCustomization) => void;
  onDisplayNameChange: (name: string) => void;
  onSignInGoogle: () => void;
  onSignInGuest: () => void;
  onSignOut: () => void;
  audioInputs: AudioDeviceItem[];
  audioOutputs: AudioDeviceItem[];
  activeInputLabel: string;
  activeOutputLabel: string;
  audioPrefs: AudioPreferences;
  eqSettings: EqualizerSettings;
  voiceBitrate: VoiceBitrateKbps;
  gameMode: boolean;
  minimizeToTray: boolean;
  cameraPrefs: CameraPreferences;
  screenPrefs: ScreenSharePreferences;
  actualCameraSettings: ActualVideoSettings;
  actualScreenSettings: ActualVideoSettings;
  onRefreshAudioDevices: () => void;
  onAudioPrefsChange: (prefs: AudioPreferences) => Promise<void>;
  onEqSettingsChange: (eq: EqualizerSettings) => void;
  onVoiceBitrateChange: (kbps: VoiceBitrateKbps) => void;
  onGameModeChange: (enabled: boolean) => void;
  onMinimizeToTrayChange: (enabled: boolean) => void;
  onShortcutChange: (accelerator: string) => Promise<{ ok: boolean; error?: string }>;
  onPauseShortcut: (paused: boolean) => void;
  onCameraPrefsChange: (prefs: CameraPreferences) => void;
  onScreenPrefsChange: (prefs: ScreenSharePreferences) => void;
  onTurnChange?: (settings: TurnSettings) => void;
};

function deviceOptionText(dev: AudioDeviceItem): string {
  if (dev.connectionType === 'wireless') return `${dev.label} [Беспроводное]`;
  if (dev.connectionType === 'wired') return `${dev.label} [Проводное]`;
  return dev.label;
}

export function SettingsModal({
  close,
  initialTab = 'voice',
  inCall = false,
  roomId = '',
  roomPassword = '',
  priorityMode = 'balanced',
  onRoomIdChange,
  onRoomPasswordChange,
  onGenerateRoomId,
  onPriorityModeChange,
  onToggleCallFromSettings,
  cameraActive = false,
  screenActive = false,
  authUser,
  authBusy,
  authError,
  displayName,
  userProfile,
  shellTheme,
  onShellThemeChange,
  onUserProfileChange,
  onDisplayNameChange,
  onSignInGoogle,
  onSignInGuest,
  onSignOut,
  audioInputs,
  audioOutputs,
  activeInputLabel,
  activeOutputLabel,
  audioPrefs,
  eqSettings,
  voiceBitrate,
  gameMode,
  minimizeToTray,
  cameraPrefs,
  screenPrefs,
  actualCameraSettings,
  actualScreenSettings,
  onRefreshAudioDevices,
  onAudioPrefsChange,
  onEqSettingsChange,
  onVoiceBitrateChange,
  onGameModeChange,
  onMinimizeToTrayChange,
  onShortcutChange,
  onPauseShortcut,
  onCameraPrefsChange,
  onScreenPrefsChange,
  onTurnChange,
}: Props) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [turn, setTurn] = useState<TurnSettings>(() => loadTurnSettings());
  const [showCredential, setShowCredential] = useState(false);
  const [formError, setFormError] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [recordingKey, setRecordingKey] = useState(false);
  const [shortcutError, setShortcutError] = useState('');

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (recordingKey) {
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'Escape') {
          setRecordingKey(false);
          onPauseShortcut(false);
          return;
        }
        const accel = keyEventToAccelerator(event);
        if (!accel) {
          setShortcutError('Нажмите F1–F24, Insert/Pause или сочетание с Ctrl/Alt/Shift.');
          return;
        }
        setShortcutError('');
        setRecordingKey(false);
        void onShortcutChange(accel).then((res) => {
          if (!res.ok) {
            setShortcutError(res.error ?? 'Не удалось назначить хоткей.');
            onPauseShortcut(false);
          }
        });
        return;
      }

      if (event.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [close, onPauseShortcut, onShortcutChange, recordingKey]);

  useEffect(() => {
    return () => {
      if (recordingKey) onPauseShortcut(false);
    };
  }, [onPauseShortcut, recordingKey]);

  useEffect(() => {
    void enumerateVideoDevices().then(setCameras).catch(() => undefined);
    onRefreshAudioDevices();
  }, [onRefreshAudioDevices]);

  const startRecordingShortcut = () => {
    setShortcutError('');
    setRecordingKey(true);
    onPauseShortcut(true);
  };

  const handleClearShortcut = () => {
    setRecordingKey(false);
    setShortcutError('');
    void onShortcutChange('');
  };

  const handleResetShortcut = () => {
    setRecordingKey(false);
    setShortcutError('');
    void onShortcutChange(DEFAULT_AUDIO_PREFERENCES.muteShortcut).then((res) => {
      if (!res.ok) setShortcutError(res.error ?? 'Не удалось назначить хоткей.');
    });
  };

  const handleSaveTurn = (e: React.FormEvent) => {
    e.preventDefault();
    setSavedNotice(false);
    const error = validateTurnSettings(turn);
    if (error) {
      setFormError(error);
      return;
    }
    setFormError('');
    saveTurnSettings(turn);
    onTurnChange?.(loadTurnSettings());
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2500);
  };

  const handleResetTurn = () => {
    const reset = { ...DEFAULT_TURN_SETTINGS };
    setTurn(reset);
    saveTurnSettings(reset);
    onTurnChange?.(reset);
    setFormError('');
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2500);
  };

  const applyEqPreset = (presetId: Exclude<EqPresetId, 'custom'>) => {
    const preset = EQ_PRESETS[presetId];
    onEqSettingsChange({
      ...eqSettings,
      preset: presetId,
      bands: [...preset.bands],
      preampDb: preset.preampDb,
    });
  };

  const updateBand = (index: number, db: number) => {
    const nextBands: [number, number, number, number, number] = [...eqSettings.bands];
    nextBands[index] = db;
    onEqSettingsChange({
      ...eqSettings,
      preset: 'custom',
      bands: nextBands,
    });
  };

  const headingMeta: Record<Tab, { stage: string; title: string }> = {
    account: { stage: 'FIREBASE AUTH · ПРОФИЛЬ', title: 'Профиль и аккаунт' },
    calls: { stage: 'ID КОМНАТЫ И 3 РЕЖИМА ЗВУКА', title: 'Звонки' },
    voice: { stage: 'АУДИО, OPUS SDP, ХОТКЕЙ И ВИДЕО', title: 'Голос и видео' },
    eq: { stage: 'WEB AUDIO API', title: 'Эквалайзер микрофона' },
    game: { stage: 'ОПТИМИЗАЦИЯ И СИСТЕМНЫЙ ТРЕЙ', title: 'Игровой режим' },
    network: { stage: 'WEBRTC · STUN / TURN', title: 'Сеть и NAT' },
  };

  const isGoogleUser = Boolean(authUser && !authUser.isAnonymous);
  const isPasswordUser = Boolean(authUser && authUser.providerIds.includes('password'));
  const electronHost = isElectron();
  const effectiveName = displayName.trim() || authUser?.displayName || 'Участник';
  const effectiveAvatar = userProfile.avatarDataUrl || authUser?.photoURL || '';
  const effectiveAvatarKind = userProfile.avatarDataUrl ? userProfile.avatarMediaKind : effectiveAvatar ? 'image' : 'none';
  const initial = effectiveName.slice(0, 1).toUpperCase();

  return (
    <div className="modal-backdrop" onClick={close}>
      <section className="settings-modal" onClick={(e) => e.stopPropagation()}>
        <aside>
          <h2>Настройки</h2>
          <button
            className={`settings-tab ${tab === 'account' ? 'selected' : ''}`}
            onClick={() => setTab('account')}
            type="button"
          >
            <UserCircle size={16} /> Профиль
          </button>
          <button
            className={`settings-tab ${tab === 'calls' ? 'selected' : ''}`}
            onClick={() => setTab('calls')}
            type="button"
          >
            <Phone size={16} /> Звонки
          </button>
          <button
            className={`settings-tab ${tab === 'voice' ? 'selected' : ''}`}
            onClick={() => setTab('voice')}
            type="button"
          >
            <AudioLines size={16} /> Голос и видео
          </button>
          <button
            className={`settings-tab ${tab === 'eq' ? 'selected' : ''}`}
            onClick={() => setTab('eq')}
            type="button"
          >
            <Activity size={16} /> Эквалайзер
          </button>
          <button
            className={`settings-tab ${tab === 'game' ? 'selected' : ''}`}
            onClick={() => setTab('game')}
            type="button"
          >
            <Gamepad2 size={16} /> Игровой режим
          </button>
          <button
            className={`settings-tab ${tab === 'network' ? 'selected' : ''}`}
            onClick={() => setTab('network')}
            type="button"
          >
            <Wifi size={16} /> Сеть
          </button>
          <div className="settings-profile-mini">
            <div className="avatar me-avatar">
              <ProfileAvatarMedia
                src={effectiveAvatar}
                kind={effectiveAvatarKind}
                fallbackInitial={initial}
                alt={effectiveName}
                frame={userProfile.avatarFrame}
                pauseVideo={gameMode}
              />
              <span className={authUser ? 'online' : ''} />
            </div>
            <div className="profile-copy">
              <strong>{effectiveName}</strong>
              <small>{isGoogleUser ? (isPasswordUser ? 'Email Аккаунт' : 'Google Аккаунт') : 'Гость'}</small>
            </div>
          </div>
          <div className="settings-version">Bunker Voice · {getAppVersion()}</div>
          {electronHost && window.bunker?.checkForUpdates && (
            <button
              type="button"
              className="secondary-button compact-btn"
              style={{ marginTop: 6, width: '100%' }}
              onClick={() => void window.bunker?.checkForUpdates?.()}
            >
              <RefreshCw size={13} /> Проверить обновления
            </button>
          )}
        </aside>

        <div className="settings-content">
          <div className="settings-heading">
            <div>
              <small>НАСТРОЙКИ ПРИЛОЖЕНИЯ · {headingMeta[tab].stage}</small>
              <h2>{headingMeta[tab].title}</h2>
            </div>
            <button className="close-button" onClick={close} aria-label="Закрыть настройки" type="button">
              ×
            </button>
          </div>

          {tab === 'calls' ? (
            <div className="calls-settings-panel">
              <div className="settings-card">
                <h3>Подключение к комнате</h3>
                <p className="field-hint">
                  Впишите общий ID комнаты (например, <code>FED123</code>). После этого можно звонить
                  прямо из чатов по зелёной кнопке <strong>«Позвонить»</strong>.
                </p>
                <div className="calls-room-grid">
                  <label>
                    <span>ID комнаты</span>
                    <div className="calls-id-row">
                      <input
                        value={roomId}
                        onChange={(e) => onRoomIdChange?.(e.target.value)}
                        placeholder="FED123"
                        maxLength={48}
                      />
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => onGenerateRoomId?.()}
                      >
                        Новый ID
                      </button>
                    </div>
                  </label>
                  <label>
                    <span>Пароль комнаты (опционально)</span>
                    <input
                      type="password"
                      value={roomPassword}
                      onChange={(e) => onRoomPasswordChange?.(e.target.value)}
                      placeholder="Оставьте пустым для открытой комнаты"
                      maxLength={48}
                    />
                  </label>
                </div>
                <div className="calls-action-row">
                  <button
                    type="button"
                    className={inCall ? 'danger-button' : 'call-green-btn'}
                    disabled={!inCall && !roomId.trim()}
                    onClick={() => onToggleCallFromSettings?.()}
                  >
                    <Phone size={15} />
                    {inCall ? 'Завершить звонок' : 'Позвонить в комнату'}
                  </button>
                </div>
              </div>

              <div className="settings-card">
                <h3>Режим разговора (можно менять и прямо в звонке)</h3>
                <div className="calls-mode-grid">
                  <button
                    type="button"
                    className={`calls-mode-card ${priorityMode === 'balanced' ? 'active' : ''}`}
                    onClick={() => onPriorityModeChange?.('balanced')}
                  >
                    <strong>Обычный</strong>
                    <small>Обычный звонок с другом, экран до 30 FPS, без шумодава (нулевая задержка).</small>
                  </button>
                  <button
                    type="button"
                    className={`calls-mode-card ${priorityMode === 'comms' ? 'active' : ''}`}
                    onClick={() => onPriorityModeChange?.('comms')}
                  >
                    <strong>Приоритетный разговор</strong>
                    <small>Шумоподавление вкл., максимум звука и честная демонстрация экрана в 60 FPS.</small>
                  </button>
                  <button
                    type="button"
                    className={`calls-mode-card ${priorityMode === 'game' ? 'active' : ''}`}
                    onClick={() => onPriorityModeChange?.('game')}
                  >
                    <strong>Игровой разговор</strong>
                    <small>Улучшение связи, минимум ОЗУ, без шумодава, демонстрация экрана отключена.</small>
                  </button>
                </div>
              </div>
            </div>
          ) : tab === 'account' ? (
            <ProfileEditorPanel
              authUser={authUser}
              authBusy={authBusy}
              authError={authError}
              gameMode={gameMode}
              displayName={displayName}
              userProfile={userProfile}
              shellTheme={shellTheme}
              onShellThemeChange={onShellThemeChange}
              onUserProfileChange={onUserProfileChange}
              onDisplayNameChange={onDisplayNameChange}
              onSignInGoogle={onSignInGoogle}
              onSignInGuest={onSignInGuest}
              onSignOut={onSignOut}
            />
          ) : tab === 'voice' ? (
            <div className="media-settings-scroll">
              <div className="media-settings-card">
                <div className="media-card-head">
                  <div className="media-card-title">
                    <Mic size={16} />
                    <strong>Устройства ввода (микрофон)</strong>
                  </div>
                  <button className="tiny-action-btn" onClick={onRefreshAudioDevices} type="button">
                    <RefreshCw size={12} /> Обновить ({audioInputs.length})
                  </button>
                </div>

                <div className="device-split">
                  <label className="field">
                    <span>Основной микрофон</span>
                    <select
                      value={audioPrefs.primaryInputId}
                      onChange={(e) =>
                        void onAudioPrefsChange({ ...audioPrefs, primaryInputId: e.target.value })
                      }
                    >
                      <option value="">По умолчанию системы</option>
                      {audioInputs.map((dev) => (
                        <option key={dev.deviceId} value={dev.deviceId}>
                          {deviceOptionText(dev)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="field">
                    <span>Резервный микрофон (при отключении)</span>
                    <select
                      value={audioPrefs.fallbackInputId}
                      onChange={(e) =>
                        void onAudioPrefsChange({ ...audioPrefs, fallbackInputId: e.target.value })
                      }
                    >
                      <option value="">Автоматически (любой доступный)</option>
                      {audioInputs.map((dev) => (
                        <option key={dev.deviceId} value={dev.deviceId}>
                          {deviceOptionText(dev)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="active-device-note">
                  Активный вход: <strong>{activeInputLabel}</strong>
                </div>

                <div className="processing-toggles">
                  <label className="inline-check">
                    <input
                      type="checkbox"
                      checked={audioPrefs.echoCancellation}
                      onChange={(e) =>
                        void onAudioPrefsChange({ ...audioPrefs, echoCancellation: e.target.checked })
                      }
                    />
                    <span>Эхоподавление (AEC)</span>
                  </label>
                  <label className="inline-check">
                    <input
                      type="checkbox"
                      checked={audioPrefs.noiseSuppression}
                      onChange={(e) =>
                        void onAudioPrefsChange({ ...audioPrefs, noiseSuppression: e.target.checked })
                      }
                    />
                    <span>Шумоподавление (NS)</span>
                  </label>
                  <label className="inline-check">
                    <input
                      type="checkbox"
                      checked={audioPrefs.autoGainControl}
                      onChange={(e) =>
                        void onAudioPrefsChange({ ...audioPrefs, autoGainControl: e.target.checked })
                      }
                    />
                    <span>Автоусиление (AGC)</span>
                  </label>
                </div>

                <div className="toggle-row" style={{ marginTop: 10 }}>
                  <label className="inline-check">
                    <input
                      type="checkbox"
                      checked={Boolean(eqSettings.highPassFilter)}
                      onChange={(e) =>
                        onEqSettingsChange({ ...eqSettings, highPassFilter: e.target.checked })
                      }
                    />
                    <span>Срез гула &lt; 85 Гц (High-Pass)</span>
                  </label>
                  <label className="inline-check">
                    <input
                      type="checkbox"
                      checked={Boolean(eqSettings.noiseGateEnabled)}
                      onChange={(e) =>
                        onEqSettingsChange({ ...eqSettings, noiseGateEnabled: e.target.checked })
                      }
                    />
                    <span>Шумовой гейт (Noise Gate)</span>
                  </label>
                </div>

                {eqSettings.noiseGateEnabled && (
                  <div className="setting-row" style={{ marginTop: 8 }}>
                    <label>
                      Порог тишины: <strong>{eqSettings.noiseGateThresholdDb ?? -50} дБ</strong>
                    </label>
                    <input
                      type="range"
                      min={-75}
                      max={-25}
                      step={1}
                      value={eqSettings.noiseGateThresholdDb ?? -50}
                      onChange={(e) =>
                        onEqSettingsChange({
                          ...eqSettings,
                          noiseGateThresholdDb: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                )}
              </div>

              <div className="media-settings-card">
                <div className="media-card-head">
                  <div className="media-card-title">
                    <AudioLines size={16} />
                    <strong>Качество голоса (Opus SDP)</strong>
                  </div>
                  <span className="status-badge ok">{voiceBitrate} кбит/с</span>
                </div>

                <div className="chip-group">
                  {VOICE_BITRATE_OPTIONS.map((opt) => (
                    <button
                      key={opt.kbps}
                      type="button"
                      className={`chip-button ${voiceBitrate === opt.kbps ? 'active' : ''}`}
                      onClick={() => onVoiceBitrateChange(opt.kbps)}
                      title={opt.note}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <small className="hotkey-hint">
                  В SDP задаются <code>minptime=10</code>, <code>useinbandfec=1</code>, <code>usedtx=0</code> и{' '}
                  <code>contentHint=speech</code>. При изменении битрейта переподключитесь к комнате.
                </small>
              </div>

              <div className="media-settings-card">
                <div className="media-card-head">
                  <div className="media-card-title">
                    <Headphones size={16} />
                    <strong>Устройства вывода (наушники / колонки)</strong>
                  </div>
                  <span className="status-badge ok">{audioOutputs.length} устр.</span>
                </div>

                <div className="device-split">
                  <label className="field">
                    <span>Основное устройство вывода</span>
                    <select
                      value={audioPrefs.primaryOutputId}
                      onChange={(e) =>
                        void onAudioPrefsChange({ ...audioPrefs, primaryOutputId: e.target.value })
                      }
                    >
                      <option value="">По умолчанию системы</option>
                      {audioOutputs.map((dev) => (
                        <option key={dev.deviceId} value={dev.deviceId}>
                          {deviceOptionText(dev)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="field">
                    <span>Резервный вывод (при отключении)</span>
                    <select
                      value={audioPrefs.fallbackOutputId}
                      onChange={(e) =>
                        void onAudioPrefsChange({ ...audioPrefs, fallbackOutputId: e.target.value })
                      }
                    >
                      <option value="">Системное устройство по умолчанию</option>
                      {audioOutputs.map((dev) => (
                        <option key={dev.deviceId} value={dev.deviceId}>
                          {deviceOptionText(dev)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="active-device-note">
                  Активный вывод: <strong>{activeOutputLabel}</strong>
                </div>
              </div>

              {electronHost && (
                <div className="media-settings-card">
                  <div className="media-card-head">
                    <div className="media-card-title">
                      <Keyboard size={16} />
                      <strong>Глобальный хоткей микрофона (Toggle Mute)</strong>
                    </div>
                    <span className={`status-badge ${audioPrefs.muteShortcut ? 'ok' : ''}`}>
                      {audioPrefs.muteShortcut ? 'Активен поверх игр' : 'Выкл.'}
                    </span>
                  </div>

                  <div className="hotkey-row">
                    <div className={`hotkey-badge ${recordingKey ? 'recording' : ''}`}>
                      {recordingKey
                        ? 'Нажмите комбинацию клавиш (Esc — отмена)...'
                        : formatAcceleratorLabel(audioPrefs.muteShortcut)}
                    </div>
                    <button className="secondary-button" onClick={startRecordingShortcut} type="button">
                      {recordingKey ? 'Ожидание...' : 'Назначить'}
                    </button>
                    <button className="secondary-button" onClick={handleResetShortcut} type="button">
                      <RotateCcw size={13} /> Сброс
                    </button>
                    <button className="secondary-button" onClick={handleClearShortcut} type="button">
                      Откл.
                    </button>
                  </div>

                  {shortcutError && (
                    <div className="form-alert error">
                      <ShieldAlert size={14} />
                      <span>{shortcutError}</span>
                    </div>
                  )}

                  <small className="hotkey-hint">
                    Работает через Electron <code>globalShortcut</code> даже в полноэкранных играх (CS2 и др.).
                  </small>
                </div>
              )}

              <div className="media-settings-card">
                <div className="media-card-head">
                  <div className="media-card-title">
                    <Camera size={16} />
                    <strong>Веб-камера</strong>
                  </div>
                  <span className={`status-badge ${cameraActive ? 'ok' : ''}`}>
                    {cameraActive ? `Факт: ${formatActualVideoSettings(actualCameraSettings)}` : 'Не активна'}
                  </span>
                </div>

                <label className="field">
                  <span>Устройство камеры</span>
                  <select
                    value={cameraPrefs.deviceId}
                    onChange={(e) => onCameraPrefsChange({ ...cameraPrefs, deviceId: e.target.value })}
                  >
                    <option value="">По умолчанию</option>
                    {cameras.map((cam, index) => (
                      <option key={cam.deviceId} value={cam.deviceId}>
                        {cam.label || `Камера ${index + 1}`}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="quality-row">
                  <span className="quality-label">Разрешение камеры</span>
                  <div className="chip-group">
                    {RESOLUTION_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`chip-button ${cameraPrefs.resolution === opt.id ? 'active' : ''} ${opt.tier === 'experimental' ? 'exp' : ''}`}
                        onClick={() => onCameraPrefsChange({ ...cameraPrefs, resolution: opt.id })}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="quality-row">
                  <span className="quality-label">FPS камеры</span>
                  <div className="chip-group">
                    {FPS_OPTIONS.map((opt) => (
                      <button
                        key={opt.fps}
                        type="button"
                        className={`chip-button ${cameraPrefs.fps === opt.fps ? 'active' : ''} ${opt.tier === 'experimental' ? 'exp' : ''}`}
                        onClick={() => onCameraPrefsChange({ ...cameraPrefs, fps: opt.fps })}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="media-settings-card">
                <div className="media-card-head">
                  <div className="media-card-title">
                    <MonitorUp size={16} />
                    <strong>Демонстрация экрана</strong>
                  </div>
                  <span className={`status-badge ${screenActive ? 'ok' : ''}`}>
                    {screenActive ? `Факт: ${formatActualVideoSettings(actualScreenSettings)}` : 'Не активна'}
                  </span>
                </div>

                <div className="quality-row">
                  <span className="quality-label">Разрешение трансляции</span>
                  <div className="chip-group">
                    {RESOLUTION_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`chip-button ${screenPrefs.resolution === opt.id ? 'active' : ''} ${opt.tier === 'experimental' ? 'exp' : ''}`}
                        onClick={() => onScreenPrefsChange({ ...screenPrefs, resolution: opt.id })}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="quality-row">
                  <span className="quality-label">Частота кадров (FPS)</span>
                  <div className="chip-group">
                    {FPS_OPTIONS.map((opt) => (
                      <button
                        key={opt.fps}
                        type="button"
                        className={`chip-button ${screenPrefs.fps === opt.fps ? 'active' : ''} ${opt.tier === 'experimental' ? 'exp' : ''}`}
                        onClick={() => onScreenPrefsChange({ ...screenPrefs, fps: opt.fps })}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="turn-toggle compact">
                  <input
                    type="checkbox"
                    checked={screenPrefs.shareAudio}
                    onChange={(e) => onScreenPrefsChange({ ...screenPrefs, shareAudio: e.target.checked })}
                  />
                  <span>
                    <strong>Системный звук Windows (loopback)</strong>
                    <small>При изменении качества активного потока трек переключается через replaceTrack()</small>
                  </span>
                </label>
              </div>
            </div>
          ) : tab === 'eq' ? (
            <div className="media-settings-scroll">
              <label className="turn-toggle">
                <input
                  type="checkbox"
                  checked={eqSettings.enabled}
                  onChange={(e) => onEqSettingsChange({ ...eqSettings, enabled: e.target.checked })}
                />
                <span>
                  <strong>Включить обработку эквалайзера (Web Audio API)</strong>
                  <small>
                    Когда выключено, микрофон идёт напрямую с минимальной задержкой и без конфликта с системными AEC/NS/AGC.
                  </small>
                </span>
              </label>

              <div className={`media-settings-card ${!eqSettings.enabled ? 'eq-bypassed' : ''}`}>
                <div className="media-card-head">
                  <div className="media-card-title">
                    <Sliders size={16} />
                    <strong>Пресеты АЧХ</strong>
                  </div>
                  <span className={`status-badge ${eqSettings.enabled ? 'ok' : ''}`}>
                    {eqSettings.enabled ? 'Обработка активна' : 'Обход (Bypass)'}
                  </span>
                </div>

                <div className="chip-group">
                  {(Object.keys(EQ_PRESETS) as Exclude<EqPresetId, 'custom'>[]).map((presetId) => (
                    <button
                      key={presetId}
                      type="button"
                      className={`chip-button ${eqSettings.preset === presetId ? 'active' : ''}`}
                      onClick={() => applyEqPreset(presetId)}
                      disabled={!eqSettings.enabled}
                      title={EQ_PRESETS[presetId].description}
                    >
                      {EQ_PRESETS[presetId].label}
                    </button>
                  ))}
                  {eqSettings.preset === 'custom' && (
                    <span className="chip-button active">Свой</span>
                  )}
                </div>

                <div className="eq-sliders-grid">
                  {EQ_BANDS.map((band) => {
                    const value = eqSettings.bands[band.index] ?? 0;
                    return (
                      <div className="eq-band-col" key={band.frequency}>
                        <span className="eq-db-value">
                          {value > 0 ? `+${value}` : value} дБ
                        </span>
                        <input
                          type="range"
                          min={-12}
                          max={12}
                          step={0.5}
                          value={value}
                          disabled={!eqSettings.enabled}
                          onChange={(e) => updateBand(band.index, Number(e.target.value))}
                          className="eq-range"
                        />
                        <span className="eq-freq-label">{band.label}</span>
                      </div>
                    );
                  })}
                </div>

                <div className="eq-preamp-row">
                  <div className="eq-preamp-label">
                    <span>Предусиление (Preamp)</span>
                    <strong>{eqSettings.preampDb > 0 ? `+${eqSettings.preampDb}` : eqSettings.preampDb} дБ</strong>
                  </div>
                  <input
                    type="range"
                    min={-6}
                    max={6}
                    step={0.5}
                    value={eqSettings.preampDb}
                    disabled={!eqSettings.enabled}
                    onChange={(e) =>
                      onEqSettingsChange({
                        ...eqSettings,
                        preset: 'custom',
                        preampDb: Number(e.target.value),
                      })
                    }
                  />
                </div>
              </div>
            </div>
          ) : tab === 'game' ? (
            <div className="media-settings-scroll">
              <label className="turn-toggle">
                <input
                  type="checkbox"
                  checked={gameMode}
                  onChange={(e) => onGameModeChange(e.target.checked)}
                />
                <span>
                  <strong>Игровой режим (минимальная нагрузка на CPU и GPU)</strong>
                  <small>
                    Отключает все CSS-анимации, переходы, blur и тени, ставит на паузу локальные превью камеры и
                    экрана (трансляция собеседникам сохраняется) и отключает авторендер картинок в чате.
                  </small>
                </span>
              </label>

              {electronHost && (
                <label className="turn-toggle">
                  <input
                    type="checkbox"
                    checked={minimizeToTray}
                    onChange={(e) => onMinimizeToTrayChange(e.target.checked)}
                  />
                  <span>
                    <strong>Сворачивать в трей при закрытии окна</strong>
                    <small>
                      Закрытие по крестику сворачивает приложение в системный трей Windows без выхода из звонка.
                      Для полного закрытия используйте «Выход» в меню трея.
                    </small>
                  </span>
                </label>
              )}

              <div className="media-settings-card">
                <div className="media-card-head">
                  <div className="media-card-title">
                    <Gamepad2 size={16} />
                    <strong>Безопасность в играх (CS2, VAC, FACEIT)</strong>
                  </div>
                  <span className="status-badge ok">Без оверлеев</span>
                </div>
                <p className="gamemode-note">
                  Bunker P2P не использует инъекции в графический конвейер и оверлеи поверх игр — для управления во
                  время матча используйте системный трей Windows и глобальный хоткей микрофона (
                  <strong>{formatAcceleratorLabel(audioPrefs.muteShortcut)}</strong>).
                </p>
              </div>
            </div>
          ) : (
            <form className="network-form" onSubmit={handleSaveTurn}>
              <div className="network-summary">
                <div>
                  <strong>STUN по умолчанию активен</strong>
                  <small>stun.l.google.com:19302 · прямое P2P-соединение с минимальной задержкой</small>
                </div>
                <span className="status-badge ok">STUN OK</span>
              </div>

              <label className="turn-toggle">
                <input
                  type="checkbox"
                  checked={turn.enabled}
                  onChange={(e) => {
                    setTurn({ ...turn, enabled: e.target.checked });
                    setFormError('');
                  }}
                />
                <span>
                  <strong>Использовать свой TURN-сервер</strong>
                  <small>Резервный ретранслятор, если у кого-то из друзей строгий NAT блокирует P2P</small>
                </span>
              </label>

              <div className="form-grid">
                <label className="field">
                  <span>URL TURN-сервера</span>
                  <input
                    value={turn.url}
                    onChange={(e) => setTurn({ ...turn, url: e.target.value })}
                    placeholder="turn:your-server.com:3478"
                    disabled={!turn.enabled}
                  />
                </label>

                <label className="field">
                  <span>Username (логин)</span>
                  <input
                    value={turn.username}
                    onChange={(e) => setTurn({ ...turn, username: e.target.value })}
                    placeholder="Необязательно"
                    disabled={!turn.enabled}
                  />
                </label>

                <label className="field">
                  <span>Credential (пароль / токен)</span>
                  <div className="password-wrap">
                    <input
                      type={showCredential ? 'text' : 'password'}
                      value={turn.credential}
                      onChange={(e) => setTurn({ ...turn, credential: e.target.value })}
                      placeholder="Необязательно"
                      disabled={!turn.enabled}
                    />
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => setShowCredential((v) => !v)}
                      title={showCredential ? 'Скрыть' : 'Показать'}
                    >
                      {showCredential ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </label>
              </div>

              {formError && (
                <div className="form-alert error">
                  <ShieldAlert size={15} />
                  <span>{formError}</span>
                </div>
              )}

              {inCall && (
                <p className="form-hint">
                  Изменения ICE/TURN применятся при следующем входе в комнату (переподключитесь после сохранения).
                </p>
              )}

              <div className="form-actions">
                <button type="button" className="secondary-button" onClick={handleResetTurn}>
                  <RotateCcw size={14} /> Сбросить
                </button>
                <button type="submit" className="join-button">
                  {savedNotice ? <Check size={15} /> : null}
                  {savedNotice ? 'Сохранено' : 'Сохранить настройки'}
                </button>
              </div>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
