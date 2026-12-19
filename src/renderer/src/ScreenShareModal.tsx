import { useEffect, useState } from 'react';
import { Monitor, RefreshCw, Volume2, VolumeX, AlertTriangle, AppWindow } from 'lucide-react';
import type { ScreenSource } from './bunker';
import {
  FPS_OPTIONS,
  QUALITY_PRESETS,
  RESOLUTION_OPTIONS,
  isExperimentalQuality,
  type ScreenSharePreferences,
} from './services/mediaSettings';

type FilterKind = 'all' | 'screen' | 'window';

type Props = {
  initialPrefs: ScreenSharePreferences;
  alreadySharing: boolean;
  onStart: (sourceId: string, prefs: ScreenSharePreferences) => Promise<void>;
  onClose: () => void;
};

export function ScreenShareModal({ initialPrefs, alreadySharing, onStart, onClose }: Props) {
  const [sources, setSources] = useState<ScreenSource[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [filter, setFilter] = useState<FilterKind>('all');
  const [prefs, setPrefs] = useState<ScreenSharePreferences>(initialPrefs);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');

  const loadSources = async () => {
    setLoading(true);
    setError('');
    try {
      if (!window.bunker?.getScreenSources) {
        throw new Error('Захват экрана доступен только в приложении Electron.');
      }
      const list = await window.bunker.getScreenSources();
      setSources(list);
      setSelectedId((prev) => (list.some((s) => s.id === prev) ? prev : list[0]?.id ?? ''));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSources();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !starting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, starting]);

  const visibleSources = sources.filter((item) => (filter === 'all' ? true : item.kind === filter));
  const experimental = isExperimentalQuality(prefs);

  const handleConfirm = async () => {
    if (!selectedId || starting) return;
    setStarting(true);
    setError('');
    try {
      await onStart(selectedId, prefs);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStarting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={() => !starting && onClose()}>
      <section className="share-modal" onClick={(e) => e.stopPropagation()}>
        <div className="settings-heading">
          <div>
            <small>ЭТАП 2 · ДЕМОНСТРАЦИЯ ЭКРАНА</small>
            <h2>{alreadySharing ? 'Сменить экран или качество' : 'Выберите экран или окно'}</h2>
          </div>
          <button
            className="close-button"
            onClick={onClose}
            disabled={starting}
            aria-label="Закрыть окно выбора экрана"
            type="button"
          >
            ×
          </button>
        </div>

        <div className="share-toolbar">
          <div className="share-filters">
            <button
              className={`chip-button ${filter === 'all' ? 'active' : ''}`}
              onClick={() => setFilter('all')}
              type="button"
            >
              Все ({sources.length})
            </button>
            <button
              className={`chip-button ${filter === 'screen' ? 'active' : ''}`}
              onClick={() => setFilter('screen')}
              type="button"
            >
              <Monitor size={13} /> Экраны ({sources.filter((s) => s.kind === 'screen').length})
            </button>
            <button
              className={`chip-button ${filter === 'window' ? 'active' : ''}`}
              onClick={() => setFilter('window')}
              type="button"
            >
              <AppWindow size={13} /> Окна ({sources.filter((s) => s.kind === 'window').length})
            </button>
          </div>
          <button
            className="secondary-button"
            onClick={() => void loadSources()}
            disabled={loading || starting}
            type="button"
          >
            <RefreshCw size={13} /> Обновить
          </button>
        </div>

        <div className="share-sources-grid">
          {loading ? (
            <div className="share-empty">Загрузка экранов и окон...</div>
          ) : visibleSources.length === 0 ? (
            <div className="share-empty">Подходящие источники не найдены. Нажмите «Обновить».</div>
          ) : (
            visibleSources.map((src) => (
              <button
                key={src.id}
                type="button"
                className={`source-card ${selectedId === src.id ? 'selected' : ''}`}
                onClick={() => setSelectedId(src.id)}
              >
                <div className="source-thumb">
                  <img src={src.thumbnailDataUrl} alt={src.name} />
                </div>
                <div className="source-label">
                  {src.appIconDataUrl ? (
                    <img src={src.appIconDataUrl} alt="" className="source-icon" />
                  ) : src.kind === 'screen' ? (
                    <Monitor size={14} />
                  ) : (
                    <AppWindow size={14} />
                  )}
                  <span title={src.name}>{src.name}</span>
                </div>
              </button>
            ))
          )}
        </div>

        <div className="share-quality-panel">
          <div className="quality-row">
            <span className="quality-label">Пресеты</span>
            <div className="chip-group">
              {QUALITY_PRESETS.map((preset) => {
                const active = prefs.resolution === preset.resolution && prefs.fps === preset.fps;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`chip-button ${active ? 'active' : ''} ${preset.tier === 'experimental' ? 'exp' : ''}`}
                    onClick={() => setPrefs({ ...prefs, resolution: preset.resolution, fps: preset.fps })}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="quality-split">
            <div className="quality-row">
              <span className="quality-label">Разрешение</span>
              <div className="chip-group">
                {RESOLUTION_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`chip-button ${prefs.resolution === opt.id ? 'active' : ''} ${opt.tier === 'experimental' ? 'exp' : ''}`}
                    onClick={() => setPrefs({ ...prefs, resolution: opt.id })}
                  >
                    {opt.shortLabel}
                  </button>
                ))}
              </div>
            </div>

            <div className="quality-row">
              <span className="quality-label">Частота кадров</span>
              <div className="chip-group">
                {FPS_OPTIONS.map((opt) => (
                  <button
                    key={opt.fps}
                    type="button"
                    className={`chip-button ${prefs.fps === opt.fps ? 'active' : ''} ${opt.tier === 'experimental' ? 'exp' : ''}`}
                    onClick={() => setPrefs({ ...prefs, fps: opt.fps })}
                  >
                    {opt.fps} FPS
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="share-bottom-row">
            <label className="audio-loopback-toggle">
              <input
                type="checkbox"
                checked={prefs.shareAudio}
                onChange={(e) => setPrefs({ ...prefs, shareAudio: e.target.checked })}
              />
              {prefs.shareAudio ? <Volume2 size={16} /> : <VolumeX size={16} />}
              <span>
                <strong>Системный звук Windows</strong>
                <small>loopback-захват игры и приложений без эха</small>
              </span>
            </label>

            <div className="share-actions">
              <button className="secondary-button" onClick={onClose} disabled={starting} type="button">
                Отмена
              </button>
              <button
                className="join-button"
                onClick={() => void handleConfirm()}
                disabled={!selectedId || starting || loading}
                type="button"
              >
                {starting ? 'Запуск...' : alreadySharing ? 'Применить и переключить' : 'Начать трансляцию'}
              </button>
            </div>
          </div>

          {experimental && (
            <div className="exp-warning">
              <AlertTriangle size={14} />
              <span>
                Выбран экспериментальный профиль ({prefs.resolution} / {prefs.fps} FPS). Фактические параметры из{' '}
                <code>getSettings()</code> будут показаны на карточке потока.
              </span>
            </div>
          )}

          {error && <p className="call-error">{error}</p>}
        </div>
      </section>
    </div>
  );
}
