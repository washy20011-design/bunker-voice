import { useRef, useState } from 'react';
import { FolderOpen, Keyboard, Music, Plus, Square, Volume2, VolumeX, X } from 'lucide-react';
import {
  getEffectiveSoundHotkey,
  type SoundboardHotkeyMap,
  type SoundboardItem,
} from './services/soundboard';

type Props = {
  items: SoundboardItem[];
  hotkeys: SoundboardHotkeyMap;
  volume: number;
  deaf: boolean;
  joinedRoom: boolean;
  userDir: string;
  onVolumeChange: (vol: number) => void;
  onHotkeyChange: (soundId: string, binding: string) => void;
  onPlaySound: (item: SoundboardItem) => void;
  onStopAll: () => void;
  onAddCustomSoundElectron: () => void;
  onAddCustomSoundWeb: (file: File) => void;
  onOpenSoundsDir: () => void;
  onClose: () => void;
};

export function SoundboardPopover({
  items,
  hotkeys,
  volume,
  deaf,
  joinedRoom,
  userDir,
  onVolumeChange,
  onHotkeyChange,
  onPlaySound,
  onStopAll,
  onAddCustomSoundElectron,
  onAddCustomSoundWeb,
  onOpenSoundsDir,
  onClose,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [bindingId, setBindingId] = useState<string | null>(null);

  return (
    <div className="soundboard-popover" onClick={(e) => e.stopPropagation()}>
      <div className="soundboard-head">
        <div className="soundboard-title">
          <Music size={15} />
          <strong>Soundboard</strong>
          <span className="soundboard-sub">
            {joinedRoom ? 'Синхронно в комнате' : 'Локальный тест'}
          </span>
        </div>
        <div className="soundboard-head-actions">
          <button
            type="button"
            className="secondary-button compact-btn danger-outline"
            onClick={onStopAll}
            title="Остановить воспроизведение"
          >
            <Square size={12} /> Стоп
          </button>
          <button type="button" className="icon-button" onClick={onClose} title="Закрыть">
            <X size={15} />
          </button>
        </div>
      </div>

      {deaf && (
        <div className="soundboard-deaf-note">
          <VolumeX size={14} />
          <span>Режим «Звук выкл.» (Deafen) активен — вы не услышите звуки.</span>
        </div>
      )}

      <div className="soundboard-volume-row">
        <Volume2 size={15} />
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={volume}
          onChange={(e) => onVolumeChange(Number(e.target.value))}
        />
        <span>{Math.round(volume * 100)}%</span>
      </div>

      <div className="soundboard-grid">
        {items.map((item, idx) => {
          const hotkey = getEffectiveSoundHotkey(item.id, idx, hotkeys);
          const isBinding = bindingId === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`soundboard-pad ${isBinding ? 'binding' : ''}`}
              onClick={() => {
                if (isBinding) {
                  setBindingId(null);
                  return;
                }
                onPlaySound(item);
              }}
              onKeyDown={(e) => {
                if (!isBinding) return;
                e.preventDefault();
                e.stopPropagation();
                if (e.key === 'Escape') {
                  setBindingId(null);
                  return;
                }
                if (e.key === 'Backspace' || e.key === 'Delete') {
                  onHotkeyChange(item.id, '');
                  setBindingId(null);
                  return;
                }
                if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;
                const mods: string[] = [];
                if (e.ctrlKey) mods.push('Ctrl');
                if (e.altKey) mods.push('Alt');
                if (e.shiftKey) mods.push('Shift');
                const keyLabel = e.code.startsWith('Digit')
                  ? e.code.slice(5)
                  : e.key.length === 1
                    ? e.key.toUpperCase()
                    : e.key;
                mods.push(keyLabel);
                onHotkeyChange(item.id, mods.join('+'));
                setBindingId(null);
              }}
              title={
                item.dataBase64
                  ? `Файл: ${item.name}${hotkey ? ` (${hotkey})` : ''}`
                  : `Синтезатор Web Audio: ${item.name}${hotkey ? ` (${hotkey})` : ''}`
              }
            >
              <span
                className="soundpad-hotkey"
                title="Нажмите, чтобы назначить клавишу"
                onClick={(e) => {
                  e.stopPropagation();
                  setBindingId(isBinding ? null : item.id);
                }}
              >
                {isBinding ? 'Нажмите...' : hotkey || <Keyboard size={10} />}
              </span>
              <span className="soundpad-emoji">{item.emoji}</span>
              <span className="soundpad-name">{item.name}</span>
            </button>
          );
        })}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".mp3,.wav,.ogg,audio/mpeg,audio/wav,audio/ogg"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onAddCustomSoundWeb(f);
          e.target.value = '';
        }}
      />

      <div className="soundboard-footer">
        <button
          type="button"
          className="secondary-button compact-btn"
          onClick={() => {
            if (window.bunker?.pickSoundFile) {
              onAddCustomSoundElectron();
            } else {
              fileInputRef.current?.click();
            }
          }}
        >
          <Plus size={13} /> Добавить свой звук
        </button>

        {window.bunker?.openSoundsDir && (
          <button
            type="button"
            className="secondary-button compact-btn"
            onClick={onOpenSoundsDir}
            title={userDir || 'Открыть папку звуков'}
          >
            <FolderOpen size={13} /> Папка звуков
          </button>
        )}
      </div>
    </div>
  );
}
