import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AudioLines,
  CheckCircle2,
  Download,
  ExternalLink,
  FileArchive,
  Film,
  FolderOpen,
  Forward,
  Image as ImageIcon,
  Mic,
  Pause,
  Phone,
  Play,
  Plus,
  Reply,
  SendHorizontal,
  Smile,
  Sparkles,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type { SendFileHandle } from './bunker';
import { ChatMediaPicker } from './ChatMediaPicker';
import { applySinkIdToElement } from './services/audioSettings';
import {
  formatBytes,
  formatDuration,
  formatSpeed,
  type ChatMessage,
  type DownloadPreferences,
  type FileTransferEntry,
} from './services/chatTypes';

type Props = {
  joinedRoom: string;
  chatReadyCount: number;
  messages: ChatMessage[];
  gameMode: boolean;
  primaryInputId: string;
  outputSinkId: string;
  downloadPrefs: DownloadPreferences;
  defaultDownloadDir: string;
  onChangeDownloadPrefs: (prefs: DownloadPreferences) => void;
  onPickDownloadDir: () => void;
  onSendText: (text: string) => void;
  onSendBlob: (blob: Blob, kind: 'image' | 'voice' | 'sticker' | 'gif', name: string, durationMs?: number) => Promise<void>;
  onSendGifUrl: (url: string, name: string) => Promise<void>;
  onSendFile: (file: SendFileHandle) => void;
  onSendWebFile: (file: File) => void;
  onAcceptFile: (groupId: string, peerId: string, transferId: string, saveAs: boolean) => void;
  onCancelFile: (groupId: string, peerId: string, transferId: string) => void;
  onClearHistory?: () => void;
  onNotifyError: (text: string) => void;
  savedRoomId?: string;
  connecting?: boolean;
  onCallAction?: () => void;
  onOpenCallsSettings?: () => void;
};

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

function DeliveryStatusBadge({ msg }: { msg: ChatMessage }) {
  if (!msg.isOwn || !msg.deliveryStatus || msg.deliveryStatus === 'sent') return null;
  if (msg.deliveryStatus === 'sending') {
    return <div className="msg-delivery-status sending">Отправка по P2P...</div>;
  }
  return (
    <div className="msg-delivery-status error">
      <AlertCircle size={13} />
      <span>{msg.deliveryError || 'Не удалось отправить сообщение'}</span>
    </div>
  );
}

function VoiceMessagePlayer({
  objectUrl,
  durationMs,
  outputSinkId,
}: {
  objectUrl: string;
  durationMs: number;
  outputSinkId: string;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const seekingRef = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [totalSec, setTotalSec] = useState(Math.max(0.5, durationMs / 1000));
  const [playError, setPlayError] = useState('');

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    void applySinkIdToElement(audio, outputSinkId);
  }, [outputSinkId]);

  useEffect(() => {
    setTotalSec(Math.max(0.5, durationMs / 1000));
  }, [durationMs]);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    setPlayError('');
    if (playing) {
      audio.pause();
    } else {
      void applySinkIdToElement(audio, outputSinkId);
      void audio.play().catch(() => {
        setPlayError('Ошибка воспроизведения аудио');
      });
    }
  };

  const syncDuration = (dur: number) => {
    if (Number.isFinite(dur) && dur > 0) {
      setTotalSec(dur);
    }
  };

  const progress = totalSec > 0 ? Math.min(100, (currentSec / totalSec) * 100) : 0;

  return (
    <div className="voice-msg-wrap">
      <div className="voice-msg-player">
        <audio
          ref={audioRef}
          src={objectUrl}
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setCurrentSec(0);
          }}
          onLoadedMetadata={(e) => syncDuration(e.currentTarget.duration)}
          onDurationChange={(e) => syncDuration(e.currentTarget.duration)}
          onTimeUpdate={(e) => {
            if (!seekingRef.current) {
              setCurrentSec(e.currentTarget.currentTime);
            }
          }}
        />
        <button type="button" className="voice-play-btn" onClick={togglePlay} title={playing ? 'Пауза' : 'Воспроизвести'}>
          {playing ? <Pause size={15} /> : <Play size={15} />}
        </button>
        <div className="voice-progress-wrap">
          <input
            type="range"
            min={0}
            max={totalSec}
            step={0.05}
            value={Math.min(currentSec, totalSec)}
            onPointerDown={() => {
              seekingRef.current = true;
            }}
            onPointerUp={() => {
              seekingRef.current = false;
            }}
            onChange={(e) => {
              const next = Number(e.target.value);
              setCurrentSec(next);
              if (audioRef.current) {
                audioRef.current.currentTime = next;
              }
            }}
            style={{ '--progress': `${progress}%` } as React.CSSProperties}
            className="voice-scrubber"
          />
          <div className="voice-time">
            <span>{formatDuration(currentSec * 1000)}</span>
            <span>{formatDuration(totalSec * 1000)}</span>
          </div>
        </div>
      </div>
      {playError && <div className="msg-delivery-status error">{playError}</div>}
    </div>
  );
}

function FileMessageCard({
  msg,
  gameMode,
  onAccept,
  onCancel,
}: {
  msg: Extract<ChatMessage, { kind: 'file' }>;
  gameMode: boolean;
  onAccept: (peerId: string, transferId: string, saveAs: boolean) => void;
  onCancel: (peerId: string, transferId: string) => void;
}) {
  const [revealVideo, setRevealVideo] = useState(false);

  const entries: FileTransferEntry[] = Object.values(msg.targets);
  const totalBytes = entries.reduce((acc, item) => acc + item.totalBytes, 0) || msg.size;
  const doneBytes = entries.reduce((acc, item) => acc + item.bytesTransferred, 0);
  const percent = totalBytes > 0 ? Math.min(100, Math.round((doneBytes / totalBytes) * 100)) : 100;
  const combinedSpeed = entries.reduce((acc, item) => acc + (item.status === 'transferring' ? item.speedBps : 0), 0);

  const primaryEntry = entries[0];
  const anyActive = entries.some((e) => e.status === 'transferring' || (msg.direction === 'outgoing' && e.status === 'awaiting'));
  const allDone = entries.length > 0 && entries.every((e) => e.status === 'done');
  const awaitingIncoming = msg.direction === 'incoming' && primaryEntry?.status === 'awaiting';
  const failedOrCancelled = entries.find((e) => e.status === 'error' || e.status === 'cancelled');

  const videoSrc =
    msg.isVideo
      ? msg.direction === 'outgoing'
        ? msg.localPreviewUrl
        : allDone
          ? primaryEntry?.savedFileUrl
          : undefined
      : undefined;

  const hasElectronFileActions = Boolean(window.bunker?.openReceivedFile && window.bunker?.showReceivedFile);

  return (
    <div className="file-card">
      <div className="file-card-top">
        <div className="file-card-icon">
          {msg.isVideo ? <Film size={20} /> : <FileArchive size={20} />}
        </div>
        <div className="file-card-meta">
          <strong title={primaryEntry?.savedFileName || msg.name}>{primaryEntry?.savedFileName || msg.name}</strong>
          <small>
            {formatBytes(msg.size)}
            {anyActive && combinedSpeed > 0 ? ` · ${formatSpeed(combinedSpeed)}` : ''}
            {entries.length > 1 ? ` · получателей: ${entries.filter((e) => e.status === 'done').length}/${entries.length}` : ''}
          </small>
        </div>

        {awaitingIncoming && primaryEntry && (
          <div className="file-card-actions">
            <button
              type="button"
              className="join-button compact-btn"
              onClick={() => onAccept(primaryEntry.peerId, primaryEntry.transferId, false)}
            >
              <Download size={14} /> Скачать
            </button>
            {window.bunker?.openWriteStream && (
              <button
                type="button"
                className="secondary-button compact-btn"
                onClick={() => onAccept(primaryEntry.peerId, primaryEntry.transferId, true)}
              >
                Сохранить как...
              </button>
            )}
            <button
              type="button"
              className="secondary-button compact-btn"
              onClick={() => onCancel(primaryEntry.peerId, primaryEntry.transferId)}
            >
              Отклонить
            </button>
          </div>
        )}

        {anyActive && (
          <button
            type="button"
            className="secondary-button compact-btn danger-outline"
            onClick={() => {
              for (const item of entries) {
                if (item.status === 'transferring' || item.status === 'awaiting') {
                  onCancel(item.peerId, item.transferId);
                }
              }
            }}
          >
            <X size={14} /> Отмена
          </button>
        )}

        {allDone && msg.direction === 'incoming' && primaryEntry && (
          <div className="file-card-actions">
            {hasElectronFileActions ? (
              <>
                <button
                  type="button"
                  className="secondary-button compact-btn"
                  onClick={() => void window.bunker?.openReceivedFile(primaryEntry.transferId)}
                >
                  <ExternalLink size={13} /> Открыть файл
                </button>
                <button
                  type="button"
                  className="secondary-button compact-btn"
                  onClick={() => void window.bunker?.showReceivedFile(primaryEntry.transferId)}
                >
                  <FolderOpen size={13} /> Показать в папке
                </button>
              </>
            ) : (
              primaryEntry.savedFileUrl && (
                <a
                  href={primaryEntry.savedFileUrl}
                  download={primaryEntry.savedFileName || msg.name}
                  className="secondary-button compact-btn"
                >
                  <Download size={13} /> Сохранить
                </a>
              )
            )}
          </div>
        )}
      </div>

      {videoSrc && (
        gameMode && !revealVideo ? (
          <button
            type="button"
            className="gamemode-image-stub"
            onClick={() => setRevealVideo(true)}
          >
            <Film size={16} />
            <span>
              Видео скрыто в Игровом режиме: <strong>{msg.name}</strong> — нажмите для просмотра
            </span>
          </button>
        ) : (
          <video className="chat-video-player" controls preload="metadata" src={videoSrc} />
        )
      )}

      {(anyActive || allDone) && (
        <div className="file-progress-row">
          <div className="file-progress-track">
            <div className={`file-progress-fill ${allDone ? 'done' : ''}`} style={{ width: `${percent}%` }} />
          </div>
          <span className="file-progress-pct">
            {allDone ? (
              <span className="file-done-text">
                <CheckCircle2 size={13} /> Готово
              </span>
            ) : (
              `${formatBytes(doneBytes)} / ${formatBytes(totalBytes)} (${percent}%)`
            )}
          </span>
        </div>
      )}

      {!anyActive && !allDone && failedOrCancelled && (
        <div className="file-error-text">
          <XCircle size={13} />
          <span>{failedOrCancelled.error || 'Передача прервана'}</span>
        </div>
      )}
    </div>
  );
}

function extractClipboardFiles(clipboardData: DataTransfer | null): File[] {
  if (!clipboardData) return [];
  const collected: File[] = [];
  if (clipboardData.files && clipboardData.files.length > 0) {
    collected.push(...Array.from(clipboardData.files));
    return collected;
  }
  if (clipboardData.items) {
    for (const item of Array.from(clipboardData.items)) {
      if (item.kind === 'file') {
        const file = item.getAsFile();
        if (file) collected.push(file);
      }
    }
  }
  return collected;
}

export function ChatPanel({
  joinedRoom,
  chatReadyCount,
  messages,
  gameMode,
  primaryInputId,
  outputSinkId,
  downloadPrefs,
  defaultDownloadDir,
  onChangeDownloadPrefs,
  onPickDownloadDir,
  onSendText,
  onSendBlob,
  onSendGifUrl,
  onSendFile,
  onSendWebFile,
  onAcceptFile,
  onCancelFile,
  onClearHistory,
  onNotifyError,
  savedRoomId = '',
  connecting = false,
  onCallAction,
  onOpenCallsSettings,
}: Props) {
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<{ senderName: string; preview: string } | null>(null);
  const [attachMenu, setAttachMenu] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [revealedGifs, setRevealedGifs] = useState<Set<string>>(() => new Set());
  const [dragActive, setDragActive] = useState(false);
  const [lightbox, setLightbox] = useState<{ url: string; name: string } | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordingMs, setRecordingMs] = useState(0);

  const feedRef = useRef<HTMLDivElement>(null);
  const attachRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const anyFileInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const recStreamRef = useRef<MediaStream | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | undefined>(undefined);
  const recStartedAtRef = useRef(0);
  const recCancelFlagRef = useRef(false);

  useEffect(() => {
    const el = feedRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(() => {
    if (!attachMenu && !pickerOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (attachRef.current && !attachRef.current.contains(e.target as Node)) {
        setAttachMenu(false);
        setPickerOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [attachMenu, pickerOpen]);

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightbox(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightbox]);

  useEffect(() => {
    return () => {
      window.clearInterval(recTimerRef.current);
      recCancelFlagRef.current = true;
      try {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') {
          recorderRef.current.stop();
        }
      } catch {
        // Ignore teardown stop error
      }
      recStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const inRoom = Boolean(joinedRoom);
  const channelActive = inRoom && chatReadyCount > 0;

  const handleSubmitText = () => {
    if (!inRoom) {
      onNotifyError('Войдите в голосовой канал, чтобы отправлять сообщения.');
      return;
    }
    if (!text.trim()) return;
    const payload = replyTo
      ? `↩ ${replyTo.senderName}: «${replyTo.preview}»\n${text}`
      : text;
    onSendText(payload);
    setText('');
    setReplyTo(null);
  };

  const handleFileList = async (files: FileList | File[]) => {
    if (!inRoom) {
      onNotifyError('Подключитесь к комнате, чтобы отправлять файлы и картинки.');
      return;
    }
    for (const file of Array.from(files)) {
      if (file.type.startsWith('image/') && file.size <= 15 * 1024 * 1024) {
        await onSendBlob(file, 'image', file.name || `image-${Date.now()}.png`);
        continue;
      }
      if (window.bunker?.registerSendFile) {
        const registered = await window.bunker.registerSendFile(file);
        if (registered.ok) {
          onSendFile(registered.file);
          continue;
        }
      }
      if (file.size > 1024 * 1024 * 1024) {
        onNotifyError(`${file.name}: размер превышает 1 ГБ.`);
        continue;
      }
      onSendWebFile(file);
    }
  };

  const handlePickFilesViaDialog = async () => {
    setAttachMenu(false);
    if (!inRoom) {
      onNotifyError('Подключитесь к комнате, чтобы отправлять файлы.');
      return;
    }
    if (!window.bunker?.pickSendFiles) {
      anyFileInputRef.current?.click();
      return;
    }
    const result = await window.bunker.pickSendFiles();
    for (const msg of result.rejected) {
      onNotifyError(msg);
    }
    for (const file of result.files) {
      onSendFile(file);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLElement>) => {
    const pastedFiles = extractClipboardFiles(e.clipboardData);
    if (pastedFiles.length > 0) {
      e.preventDefault();
      void handleFileList(pastedFiles);
    }
  };

  const startVoiceRecording = async () => {
    if (!inRoom) {
      onNotifyError('Войдите в комнату, чтобы записывать голосовые сообщения.');
      return;
    }
    if (recording) return;
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: primaryInputId ? { deviceId: { exact: primaryInputId } } : true,
          video: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      }

      const preferredMime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'].find((m) =>
        MediaRecorder.isTypeSupported(m),
      );
      const recorder = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
      const actualMime = recorder.mimeType || preferredMime || 'audio/webm;codecs=opus';

      recStreamRef.current = stream;
      recorderRef.current = recorder;
      recChunksRef.current = [];
      recCancelFlagRef.current = false;
      recStartedAtRef.current = Date.now();
      setRecordingMs(0);
      setRecording(true);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        window.clearInterval(recTimerRef.current);
        stream.getTracks().forEach((t) => t.stop());
        recStreamRef.current = null;
        recorderRef.current = null;
        setRecording(false);

        const cancelled = recCancelFlagRef.current;
        const durationMs = Date.now() - recStartedAtRef.current;
        const chunks = recChunksRef.current.splice(0);
        if (cancelled) return;
        const blob = new Blob(chunks, { type: actualMime });
        if (blob.size === 0 || durationMs < 200) {
          onNotifyError('Голосовое сообщение слишком короткое.');
          return;
        }
        void onSendBlob(blob, 'voice', 'voice-message.webm', durationMs);
      };

      recorder.start(200);
      recTimerRef.current = window.setInterval(() => {
        setRecordingMs(Date.now() - recStartedAtRef.current);
      }, 200);
    } catch (err) {
      onNotifyError(err instanceof Error ? err.message : 'Не удалось начать запись голосового.');
    }
  };

  const stopVoiceRecording = (cancel: boolean) => {
    recCancelFlagRef.current = cancel;
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        if (!cancel && rec.state === 'recording') {
          rec.requestData();
        }
      } catch {
        // Ignore requestData error
      }
      rec.stop();
    } else {
      window.clearInterval(recTimerRef.current);
      recStreamRef.current?.getTracks().forEach((t) => t.stop());
      setRecording(false);
    }
  };

  const effectiveDownloadDir = downloadPrefs.customDir || defaultDownloadDir;
  const [fileManagerOpen, setFileManagerOpen] = useState(false);
  const [fileManagerFilter, setFileManagerFilter] = useState<'all' | 'files' | 'media'>('all');

  const managerItems = messages
    .filter((m) => m.kind === 'file' || m.kind === 'image' || m.kind === 'gif' || m.kind === 'sticker' || m.kind === 'voice')
    .filter((m) => {
      if (fileManagerFilter === 'files') return m.kind === 'file';
      if (fileManagerFilter === 'media') return m.kind !== 'file';
      return true;
    })
    .slice()
    .reverse();
  const totalManagerItems = messages.filter(
    (m) => m.kind === 'file' || m.kind === 'image' || m.kind === 'gif' || m.kind === 'sticker' || m.kind === 'voice',
  ).length;
  const totalManagerBytes = managerItems.reduce((sum, m) => {
    if ('size' in m && typeof m.size === 'number') return sum + m.size;
    return sum;
  }, 0);

  return (
    <div
      className="chat-panel"
      onPaste={handlePaste}
      onDragEnter={(e) => {
        e.preventDefault();
        dragDepthRef.current += 1;
        setDragActive(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setDragActive(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragDepthRef.current = 0;
        setDragActive(false);
        if (e.dataTransfer.files?.length) {
          void handleFileList(e.dataTransfer.files);
        }
      }}
    >
      <div className="chat-downloads-bar">
        <div className="chat-peer-status">
          <span className={channelActive ? 'online-dot' : 'offline-dot'} />
          {!inRoom
            ? 'Войдите в голосовой канал «Игровая», чтобы активировать P2P-чат'
            : channelActive
              ? `P2P-чат и файлы активны · собеседников: ${chatReadyCount}`
              : 'Канал chat открывается — сообщения встанут в очередь при отправке...'}
        </div>

        <div className="chat-download-controls">
          {onCallAction && (
            <button
              type="button"
              className={inRoom ? 'chat-call-btn active' : 'chat-call-btn'}
              disabled={connecting}
              onClick={onCallAction}
              title={
                inRoom
                  ? 'Завершить звонок'
                  : savedRoomId
                    ? `Позвонить в комнату ${savedRoomId}`
                    : 'Укажите ID комнаты в настройках «Звонки»'
              }
            >
              <Phone size={14} />
              <span>{connecting ? 'Соединение...' : inRoom ? 'Завершить' : 'Позвонить'}</span>
            </button>
          )}
          {!inRoom && onOpenCallsSettings && (
            <button
              type="button"
              className="folder-pill"
              onClick={onOpenCallsSettings}
              title="Настроить ID комнаты"
            >
              <span>{savedRoomId ? `ID: ${savedRoomId}` : 'ID комнаты'}</span>
            </button>
          )}
          <label className="inline-check">
            <input
              type="checkbox"
              checked={downloadPrefs.autoAccept}
              onChange={(e) => onChangeDownloadPrefs({ ...downloadPrefs, autoAccept: e.target.checked })}
            />
            <span>Автоприём файлов</span>
          </label>
          {window.bunker?.pickDownloadDir && (
            <button
              type="button"
              className="folder-pill"
              onClick={onPickDownloadDir}
              title={`Папка сохранения: ${effectiveDownloadDir || 'Загрузки'}`}
            >
              <FolderOpen size={13} />
              <span>{effectiveDownloadDir ? effectiveDownloadDir.split(/[\\/]/).slice(-2).join('\\') : 'Папка загрузок'}</span>
            </button>
          )}
          <button
            type="button"
            className={`folder-pill ${fileManagerOpen ? 'active' : ''}`}
            onClick={() => setFileManagerOpen((v) => !v)}
            title="Менеджер файлов и медиа комнаты"
          >
            <FileArchive size={13} />
            <span>Файлы{totalManagerItems > 0 ? ` (${totalManagerItems})` : ''}</span>
          </button>
          {onClearHistory && messages.length > 0 && (
            <button
              type="button"
              className="folder-pill"
              onClick={onClearHistory}
              title="Очистить историю сообщений комнаты"
            >
              <Trash2 size={13} />
              <span>Очистить</span>
            </button>
          )}
        </div>
      </div>

      {fileManagerOpen && (
        <div className="chat-file-manager">
          <div className="chat-file-manager-head">
            <div className="chat-file-manager-tabs">
              {(['all', 'files', 'media'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  className={`chip-button compact ${fileManagerFilter === tab ? 'active' : ''}`}
                  onClick={() => setFileManagerFilter(tab)}
                >
                  {tab === 'all' ? 'Все' : tab === 'files' ? 'Файлы' : 'Медиа'}
                </button>
              ))}
            </div>
            <div className="chat-file-manager-meta">
              <span>{managerItems.length} шт. · {formatBytes(totalManagerBytes)}</span>
              <button
                type="button"
                className="icon-button"
                onClick={() => setFileManagerOpen(false)}
                title="Закрыть менеджер файлов"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {managerItems.length === 0 ? (
            <div className="chat-file-manager-empty">В этой категории пока нет файлов или медиа.</div>
          ) : (
            <div className="chat-file-manager-list">
              {managerItems.map((item) => {
                const title =
                  'name' in item && item.name
                    ? item.name
                    : item.kind === 'voice'
                      ? 'Голосовое сообщение'
                      : item.kind;
                const sizeText = 'size' in item && typeof item.size === 'number' ? formatBytes(item.size) : '';
                const openUrl =
                  'objectUrl' in item && item.objectUrl
                    ? item.objectUrl
                    : item.kind === 'file'
                      ? item.localPreviewUrl || ''
                      : '';
                return (
                  <div className="chat-fm-row" key={item.id}>
                    <span className="chat-fm-icon">
                      {item.kind === 'image' || item.kind === 'gif' || item.kind === 'sticker' ? (
                        <ImageIcon size={14} />
                      ) : item.kind === 'voice' ? (
                        <AudioLines size={14} />
                      ) : item.kind === 'file' && item.isVideo ? (
                        <Film size={14} />
                      ) : (
                        <FileArchive size={14} />
                      )}
                    </span>
                    <div className="chat-fm-info">
                      <strong title={title}>{title}</strong>
                      <small>
                        {item.senderName} · {formatTime(item.createdAt)}
                        {sizeText ? ` · ${sizeText}` : ''}
                      </small>
                    </div>
                    {openUrl && (
                      <a
                        className="icon-button"
                        href={openUrl}
                        download={title}
                        target="_blank"
                        rel="noreferrer"
                        title="Открыть / сохранить"
                      >
                        <Download size={14} />
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="chat-messages" ref={feedRef}>
        <div className="welcome compact">
          <div className="welcome-hash">#</div>
          <h1>Добро пожаловать в #общий-чат!</h1>
          <p>
            Все сообщения, картинки, видео, голосовые и файлы до 1 ГБ передаются напрямую P2P и не сохраняются на
            сервере.
          </p>
          <div className="welcome-rule" />
          {messages.length === 0 && (
            <div className="empty-note">
              <div className="empty-icon">
                <AudioLines size={18} />
              </div>
              <div>
                <strong>Канал готов к переписке и обмену файлами</strong>
                <p>Вставляйте скриншоты через Ctrl+V, перетаскивайте видео/файлы или записывайте голосовые.</p>
              </div>
            </div>
          )}
        </div>

        {messages.map((msg) => (
          <div className="chat-msg-row" key={msg.id}>
            <div className="avatar">
              {msg.avatarUrl ? (
                <img src={msg.avatarUrl} alt={msg.senderName} className="avatar-img" referrerPolicy="no-referrer" />
              ) : (
                (msg.senderName || 'У').slice(0, 1).toUpperCase()
              )}
            </div>
            <div className="chat-msg-body">
              <div className="chat-msg-head">
                <strong className={msg.isOwn ? 'own' : ''}>{msg.senderName}</strong>
                {msg.isOwn && <span className="owner-tag">ВЫ</span>}
                <small>{formatTime(msg.createdAt)}</small>
                <div className="chat-msg-quick-actions">
                  <button
                    type="button"
                    className="msg-action-btn"
                    title="Ответить"
                    onClick={() => {
                      const preview =
                        msg.kind === 'text'
                          ? msg.text.slice(0, 48)
                          : msg.kind === 'image'
                            ? `[Фото] ${msg.name}`
                            : msg.kind === 'voice'
                              ? '[Голосовое]'
                              : '[Вложение]';
                      setReplyTo({ senderName: msg.senderName, preview });
                      textareaRef.current?.focus();
                    }}
                  >
                    <Reply size={13} />
                  </button>
                  <button
                    type="button"
                    className="msg-action-btn"
                    title="Переслать"
                    onClick={() => {
                      const body =
                        msg.kind === 'text'
                          ? msg.text
                          : msg.kind === 'voice'
                            ? '[Голосовое]'
                            : `[Вложение] ${msg.name}`;
                      const fwd = `↪ Переслано от ${msg.senderName}:\n${body}`;
                      if (inRoom) {
                        onSendText(fwd);
                      } else {
                        void navigator.clipboard?.writeText(fwd);
                        onNotifyError('Скопировано для пересылки');
                      }
                    }}
                  >
                    <Forward size={13} />
                  </button>
                </div>
              </div>

              {msg.kind === 'text' && <div className="chat-msg-text">{msg.text}</div>}

              {msg.kind === 'image' && (
                gameMode ? (
                  <button
                    type="button"
                    className="gamemode-image-stub"
                    onClick={() => setLightbox({ url: msg.objectUrl, name: msg.name })}
                  >
                    <ImageIcon size={16} />
                    <span>
                      Картинка скрыта в Игровом режиме: <strong>{msg.name}</strong> ({formatBytes(msg.size)}) —
                      нажмите для просмотра
                    </span>
                  </button>
                ) : (
                  <div className="chat-image-card">
                    <img
                      src={msg.objectUrl}
                      alt={msg.name}
                      onClick={() => setLightbox({ url: msg.objectUrl, name: msg.name })}
                    />
                    <small>
                      {msg.name} · {formatBytes(msg.size)}
                    </small>
                  </div>
                )
              )}

              {msg.kind === 'sticker' && (
                <div className="chat-sticker-card" title={msg.name}>
                  <img src={msg.objectUrl} alt={msg.name} />
                </div>
              )}

              {msg.kind === 'gif' && (
                gameMode && !revealedGifs.has(msg.id) ? (
                  <button
                    type="button"
                    className="gamemode-image-stub"
                    onClick={() =>
                      setRevealedGifs((prev) => {
                        const next = new Set(prev);
                        next.add(msg.id);
                        return next;
                      })
                    }
                  >
                    <Sparkles size={16} />
                    <span>
                      GIF на паузе в Игровом режиме: <strong>{msg.name}</strong> — нажмите для воспроизведения
                    </span>
                  </button>
                ) : (
                  <div className="chat-image-card chat-gif-card">
                    <img
                      src={msg.objectUrl}
                      alt={msg.name}
                      onClick={() => setLightbox({ url: msg.objectUrl, name: msg.name })}
                    />
                    <small>GIF · {msg.name}</small>
                  </div>
                )
              )}

              {msg.kind === 'voice' && (
                <VoiceMessagePlayer
                  objectUrl={msg.objectUrl}
                  durationMs={msg.durationMs}
                  outputSinkId={outputSinkId}
                />
              )}

              {msg.kind === 'file' && (
                <FileMessageCard
                  msg={msg}
                  gameMode={gameMode}
                  onAccept={(peerId, transferId, saveAs) => onAcceptFile(msg.groupId, peerId, transferId, saveAs)}
                  onCancel={(peerId, transferId) => onCancelFile(msg.groupId, peerId, transferId)}
                />
              )}

              <DeliveryStatusBadge msg={msg} />
            </div>
          </div>
        ))}
      </div>

      <div className="composer-wrap" ref={attachRef}>
        {pickerOpen && (
          <ChatMediaPicker
            onSelectEmoji={(emoji) => {
              setText((prev) => prev + emoji);
              textareaRef.current?.focus();
            }}
            onSendSticker={async (blob, stickerName) => {
              await onSendBlob(blob, 'sticker', stickerName);
            }}
            onSendGifBlob={async (blob, gifFileName) => {
              await onSendBlob(blob, 'gif', gifFileName);
            }}
            onSendGifUrl={async (url, gifLabel) => {
              await onSendGifUrl(url, gifLabel);
            }}
            onClose={() => setPickerOpen(false)}
            onNotifyError={onNotifyError}
          />
        )}

        {attachMenu && (
          <div className="attach-popover">
            <button type="button" className="attach-item" onClick={() => void handlePickFilesViaDialog()}>
              <Upload size={16} />
              <span>Отправить файл (до 1 ГБ)</span>
            </button>
            <button
              type="button"
              className="attach-item"
              onClick={() => {
                setAttachMenu(false);
                imageInputRef.current?.click();
              }}
            >
              <ImageIcon size={16} />
              <span>Отправить картинку</span>
            </button>
            <button
              type="button"
              className="attach-item"
              onClick={() => {
                setAttachMenu(false);
                videoInputRef.current?.click();
              }}
            >
              <Film size={16} />
              <span>Отправить видео</span>
            </button>
          </div>
        )}

        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files?.length) {
              void handleFileList(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <input
          ref={videoInputRef}
          type="file"
          accept="video/*"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files?.length) {
              void handleFileList(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <input
          ref={anyFileInputRef}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files?.length) {
              void handleFileList(e.target.files);
              e.target.value = '';
            }
          }}
        />

        {replyTo && (
          <div className="chat-reply-bar">
            <Reply size={14} />
            <span>
              Ответ для <strong>{replyTo.senderName}</strong>: <em>{replyTo.preview}</em>
            </span>
            <button
              type="button"
              className="msg-action-btn"
              onClick={() => setReplyTo(null)}
              title="Отменить ответ"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {recording ? (
          <div className="composer recording-bar">
            <span className="rec-dot" />
            <span className="rec-label">Запись голосового · {formatDuration(recordingMs)}</span>
            <div className="rec-actions">
              <button
                type="button"
                className="secondary-button compact-btn"
                onClick={() => stopVoiceRecording(true)}
              >
                <Trash2 size={14} /> Отмена
              </button>
              <button
                type="button"
                className="join-button compact-btn"
                onClick={() => stopVoiceRecording(false)}
              >
                <SendHorizontal size={14} /> Отправить
              </button>
            </div>
          </div>
        ) : (
          <div className="composer">
            <button
              className="composer-plus"
              title="Отправить файл, картинку или видео"
              disabled={!inRoom}
              onClick={() => {
                setPickerOpen(false);
                setAttachMenu((v) => !v);
              }}
              type="button"
            >
              <Plus size={19} />
            </button>
            <textarea
              ref={textareaRef}
              rows={1}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmitText();
                }
              }}
              placeholder={
                inRoom
                  ? 'Написать в #общий-чат · Ctrl+V для картинок · Перетащите файл или видео'
                  : 'Войдите в комнату, чтобы открыть P2P-чат'
              }
              disabled={!inRoom}
            />
            <button
              className={`icon-button ${pickerOpen ? 'active-picker' : ''}`}
              title="Эмодзи, стикеры и GIF"
              disabled={!inRoom}
              onClick={() => {
                setAttachMenu(false);
                setPickerOpen((v) => !v);
              }}
              type="button"
            >
              <Smile size={18} />
            </button>
            <button
              className="icon-button"
              title="Записать голосовое сообщение"
              disabled={!inRoom}
              onClick={() => void startVoiceRecording()}
              type="button"
            >
              <Mic size={18} />
            </button>
            {text.trim() && (
              <button
                className="send-msg-btn"
                title="Отправить (Enter)"
                disabled={!inRoom}
                onClick={handleSubmitText}
                type="button"
              >
                <SendHorizontal size={17} />
              </button>
            )}
          </div>
        )}
      </div>

      {dragActive && (
        <div className="chat-drop-overlay">
          <div className="chat-drop-box">
            <Upload size={32} />
            <strong>Отпустите, чтобы отправить в #общий-чат</strong>
            <span>Картинки до 15 МБ отобразятся сразу, видео и файлы до 1 ГБ пойдут потоком по каналу files</span>
          </div>
        </div>
      )}

      {lightbox && (
        <div className="lightbox-backdrop" onClick={() => setLightbox(null)}>
          <div className="lightbox-card" onClick={(e) => e.stopPropagation()}>
            <div className="lightbox-head">
              <span>{lightbox.name}</span>
              <div className="lightbox-actions">
                <a href={lightbox.url} download={lightbox.name} className="secondary-button compact-btn">
                  <Download size={14} /> Сохранить
                </a>
                <button type="button" className="close-button" onClick={() => setLightbox(null)}>
                  ×
                </button>
              </div>
            </div>
            <img src={lightbox.url} alt={lightbox.name} />
          </div>
        </div>
      )}
    </div>
  );
}
