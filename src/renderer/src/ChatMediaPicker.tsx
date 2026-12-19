import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ImagePlus,
  Link2,
  Plus,
  Search,
  Smile,
  Sparkles,
  Sticker,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  BUILTIN_STICKERS,
  EMOJI_CATEGORIES,
  dataUrlToBlob,
  deleteCustomSticker,
  listCustomStickers,
  loadRecentEmojis,
  loadRecentGifs,
  loadRecentStickerIds,
  pushRecentEmoji,
  pushRecentGif,
  pushRecentStickerId,
  saveCustomSticker,
  type GifPresetItem,
  type StickerItem,
} from './services/stickerLibrary';

type PickerTab = 'emoji' | 'stickers' | 'gif';

type Props = {
  onSelectEmoji: (emoji: string) => void;
  onSendSticker: (blob: Blob, name: string, mimeType: string) => Promise<void>;
  onSendGifBlob: (blob: Blob, name: string) => Promise<void>;
  onSendGifUrl: (url: string, name: string) => Promise<void>;
  onClose: () => void;
  onNotifyError: (text: string) => void;
};

export function ChatMediaPicker({
  onSelectEmoji,
  onSendSticker,
  onSendGifBlob,
  onSendGifUrl,
  onClose,
  onNotifyError,
}: Props) {
  const [tab, setTab] = useState<PickerTab>('emoji');
  const [search, setSearch] = useState('');
  const [emojiCategory, setEmojiCategory] = useState<string>('all');
  const [stickerCategory, setStickerCategory] = useState<'all' | 'recent' | 'Базовые' | 'Мои'>('all');

  const [recentEmojis, setRecentEmojis] = useState<string[]>(() => loadRecentEmojis());
  const [recentStickerIds, setRecentStickerIds] = useState<string[]>(() => loadRecentStickerIds());
  const [recentGifs, setRecentGifs] = useState<GifPresetItem[]>(() => loadRecentGifs());
  const [customStickers, setCustomStickers] = useState<StickerItem[]>([]);

  // Sticker builder state
  const [builderOpen, setBuilderOpen] = useState(false);
  const [builderName, setBuilderName] = useState('');
  const [builderFile, setBuilderFile] = useState<File | null>(null);
  const [builderImg, setBuilderImg] = useState<HTMLImageElement | null>(null);
  const [builderZoom, setBuilderZoom] = useState(1);
  const [builderOffsetX, setBuilderOffsetX] = useState(0);
  const [builderOffsetY, setBuilderOffsetY] = useState(0);
  const [builderKeepGif, setBuilderKeepGif] = useState(true);
  const [builderSaving, setBuilderSaving] = useState(false);

  // GIF URL input state
  const [gifUrl, setGifUrl] = useState('');
  const [gifName, setGifName] = useState('');

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stickerFileRef = useRef<HTMLInputElement>(null);
  const gifFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void listCustomStickers()
      .then(setCustomStickers)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!builderFile) {
      setBuilderImg(null);
      return;
    }
    const url = URL.createObjectURL(builderFile);
    const img = new Image();
    img.onload = () => {
      setBuilderImg(img);
    };
    img.src = url;
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [builderFile]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !builderImg) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = 256;
    ctx.clearRect(0, 0, size, size);

    const minSide = Math.min(builderImg.naturalWidth, builderImg.naturalHeight) || 1;
    const baseScale = size / minSide;
    const scale = baseScale * builderZoom;
    const drawW = builderImg.naturalWidth * scale;
    const drawH = builderImg.naturalHeight * scale;
    const maxShiftX = Math.max(0, (drawW - size) / 2);
    const maxShiftY = Math.max(0, (drawH - size) / 2);
    const dx = (size - drawW) / 2 + builderOffsetX * maxShiftX;
    const dy = (size - drawH) / 2 + builderOffsetY * maxShiftY;

    ctx.drawImage(builderImg, dx, dy, drawW, drawH);
  }, [builderImg, builderZoom, builderOffsetX, builderOffsetY]);

  const allStickers = useMemo(
    () => [...customStickers, ...BUILTIN_STICKERS],
    [customStickers],
  );

  const filteredEmojis = useMemo(() => {
    const q = search.trim().toLowerCase();
    const cats = emojiCategory === 'all' ? EMOJI_CATEGORIES : EMOJI_CATEGORIES.filter((c) => c.id === emojiCategory);
    return cats
      .map((cat) => ({
        ...cat,
        items: q ? cat.items.filter((i) => i.keywords.toLowerCase().includes(q) || i.char.includes(q)) : cat.items,
      }))
      .filter((cat) => cat.items.length > 0);
  }, [emojiCategory, search]);

  const filteredStickers = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = allStickers;
    if (stickerCategory === 'recent') {
      const byId = new Map(allStickers.map((s) => [s.id, s]));
      list = recentStickerIds.map((id) => byId.get(id)).filter((s): s is StickerItem => Boolean(s));
    } else if (stickerCategory !== 'all') {
      list = allStickers.filter((s) => s.category === stickerCategory);
    }
    if (q) {
      list = list.filter((s) => s.name.toLowerCase().includes(q));
    }
    return list;
  }, [allStickers, recentStickerIds, search, stickerCategory]);

  const filteredGifs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return recentGifs;
    return recentGifs.filter((g) => g.name.toLowerCase().includes(q) || g.url.toLowerCase().includes(q));
  }, [recentGifs, search]);

  const handleEmojiClick = (char: string) => {
    setRecentEmojis(pushRecentEmoji(char));
    onSelectEmoji(char);
  };

  const handleStickerClick = async (sticker: StickerItem) => {
    setRecentStickerIds(pushRecentStickerId(sticker.id));
    onClose();
    const blob = await dataUrlToBlob(sticker.dataUrl);
    await onSendSticker(blob, sticker.name, sticker.mimeType);
  };

  const handleSaveCustomSticker = async () => {
    if (!builderFile || !builderImg || builderSaving) return;
    setBuilderSaving(true);
    try {
      const isGif = builderFile.type === 'image/gif' || /\.gif$/i.test(builderFile.name);
      let outBlob: Blob;
      let mimeType: string;

      if (isGif && builderKeepGif) {
        outBlob = builderFile;
        mimeType = 'image/gif';
      } else {
        const canvas = canvasRef.current;
        if (!canvas) throw new Error('Canvas не готов.');
        outBlob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Не удалось обработать изображение'))),
            'image/webp',
            0.9,
          );
        });
        mimeType = 'image/webp';
      }

      const saved = await saveCustomSticker({
        name: builderName.trim() || builderFile.name.replace(/\.[^.]+$/, '') || 'Стикер',
        mimeType,
        blob: outBlob,
      });
      setCustomStickers((prev) => [saved, ...prev]);
      setBuilderOpen(false);
      setBuilderFile(null);
      setBuilderName('');
      setBuilderZoom(1);
      setBuilderOffsetX(0);
      setBuilderOffsetY(0);
      setStickerCategory('Мои');
    } catch (err) {
      onNotifyError(err instanceof Error ? err.message : 'Не удалось сохранить стикер.');
    } finally {
      setBuilderSaving(false);
    }
  };

  const handleDeleteSticker = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    await deleteCustomSticker(id).catch(() => undefined);
    setCustomStickers((prev) => prev.filter((s) => s.id !== id));
  };

  const handleUploadGifFile = async (file: File) => {
    onClose();
    await onSendGifBlob(file, file.name || 'animation.gif');
  };

  const handleSendGifByUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = gifUrl.trim();
    if (!/^https?:\/\/\S+/i.test(clean)) {
      onNotifyError('Укажите корректную ссылку http:// или https:// на GIF/WebP.');
      return;
    }
    const label = gifName.trim() || 'GIF';
    const item: GifPresetItem = {
      id: crypto.randomUUID(),
      name: label,
      url: clean,
      category: 'Ссылки',
      mimeType: 'image/gif',
    };
    setRecentGifs(pushRecentGif(item));
    setGifUrl('');
    setGifName('');
    onClose();
    await onSendGifUrl(clean, label);
  };

  return (
    <div className="media-picker-popover" onClick={(e) => e.stopPropagation()}>
      <div className="media-picker-tabs">
        <button
          type="button"
          className={`media-picker-tab ${tab === 'emoji' ? 'active' : ''}`}
          onClick={() => {
            setTab('emoji');
            setBuilderOpen(false);
          }}
        >
          <Smile size={15} />
          <span>Эмодзи</span>
        </button>
        <button
          type="button"
          className={`media-picker-tab ${tab === 'stickers' ? 'active' : ''}`}
          onClick={() => setTab('stickers')}
        >
          <Sticker size={15} />
          <span>Стикеры</span>
        </button>
        <button
          type="button"
          className={`media-picker-tab ${tab === 'gif' ? 'active' : ''}`}
          onClick={() => {
            setTab('gif');
            setBuilderOpen(false);
          }}
        >
          <Sparkles size={15} />
          <span>GIF</span>
        </button>
        <button type="button" className="icon-button picker-close" onClick={onClose} title="Закрыть">
          <X size={15} />
        </button>
      </div>

      <div className="media-picker-search">
        <Search size={14} />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={
            tab === 'emoji'
              ? 'Поиск эмодзи...'
              : tab === 'stickers'
                ? 'Поиск стикера...'
                : 'Поиск в недавних GIF...'
          }
        />
      </div>

      {tab === 'emoji' && (
        <div className="media-picker-body">
          <div className="picker-cat-pills">
            <button
              type="button"
              className={`picker-cat-pill ${emojiCategory === 'all' ? 'active' : ''}`}
              onClick={() => setEmojiCategory('all')}
            >
              Все
            </button>
            {EMOJI_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className={`picker-cat-pill ${emojiCategory === cat.id ? 'active' : ''}`}
                onClick={() => setEmojiCategory(cat.id)}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="picker-scroll">
            {!search.trim() && emojiCategory === 'all' && recentEmojis.length > 0 && (
              <div className="picker-group">
                <div className="picker-group-title">Недавние</div>
                <div className="emoji-grid">
                  {recentEmojis.map((char) => (
                    <button
                      key={`recent-${char}`}
                      type="button"
                      className="emoji-cell"
                      onClick={() => handleEmojiClick(char)}
                    >
                      {char}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {filteredEmojis.map((cat) => (
              <div className="picker-group" key={cat.id}>
                <div className="picker-group-title">{cat.label}</div>
                <div className="emoji-grid">
                  {cat.items.map((item) => (
                    <button
                      key={`${cat.id}-${item.char}`}
                      type="button"
                      className="emoji-cell"
                      onClick={() => handleEmojiClick(item.char)}
                      title={item.keywords}
                    >
                      {item.char}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'stickers' && (
        <div className="media-picker-body">
          <div className="picker-cat-pills">
            {(
              [
                { id: 'all', label: 'Все' },
                { id: 'recent', label: 'Недавние' },
                { id: 'Базовые', label: 'Базовые' },
                { id: 'Мои', label: `Мои (${customStickers.length})` },
              ] as const
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                className={`picker-cat-pill ${stickerCategory === cat.id ? 'active' : ''}`}
                onClick={() => setStickerCategory(cat.id)}
              >
                {cat.label}
              </button>
            ))}
            <button
              type="button"
              className={`picker-cat-pill create ${builderOpen ? 'active' : ''}`}
              onClick={() => setBuilderOpen((v) => !v)}
            >
              <Plus size={12} /> Создать
            </button>
          </div>

          {builderOpen ? (
            <div className="sticker-builder">
              <input
                ref={stickerFileRef}
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.gif,image/png,image/jpeg,image/webp,image/gif"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  setBuilderFile(f);
                  if (f && !builderName) {
                    setBuilderName(f.name.replace(/\.[^.]+$/, '').slice(0, 24));
                  }
                  setBuilderZoom(1);
                  setBuilderOffsetX(0);
                  setBuilderOffsetY(0);
                  e.target.value = '';
                }}
              />

              {!builderFile ? (
                <button
                  type="button"
                  className="sticker-upload-drop"
                  onClick={() => stickerFileRef.current?.click()}
                >
                  <ImagePlus size={26} />
                  <strong>Загрузить PNG / JPG / WebP / GIF</strong>
                  <span>Квадратная обрезка на Canvas и сохранение в библиотеку</span>
                </button>
              ) : (
                <div className="sticker-builder-editor">
                  <div className="sticker-canvas-wrap">
                    <canvas ref={canvasRef} width={256} height={256} className="sticker-preview-canvas" />
                    <button
                      type="button"
                      className="secondary-button compact-btn"
                      onClick={() => stickerFileRef.current?.click()}
                    >
                      Другой файл
                    </button>
                  </div>

                  <div className="sticker-builder-fields">
                    <label className="field">
                      <span>Название стикера</span>
                      <input
                        value={builderName}
                        onChange={(e) => setBuilderName(e.target.value)}
                        placeholder="Например: ГГ"
                        maxLength={24}
                      />
                    </label>

                    <label className="field">
                      <span>Масштаб ({builderZoom.toFixed(1)}×)</span>
                      <input
                        type="range"
                        min={1}
                        max={2.5}
                        step={0.1}
                        value={builderZoom}
                        onChange={(e) => setBuilderZoom(Number(e.target.value))}
                      />
                    </label>

                    <div className="sticker-offset-row">
                      <label className="field">
                        <span>Сдвиг X</span>
                        <input
                          type="range"
                          min={-1}
                          max={1}
                          step={0.05}
                          value={builderOffsetX}
                          onChange={(e) => setBuilderOffsetX(Number(e.target.value))}
                        />
                      </label>
                      <label className="field">
                        <span>Сдвиг Y</span>
                        <input
                          type="range"
                          min={-1}
                          max={1}
                          step={0.05}
                          value={builderOffsetY}
                          onChange={(e) => setBuilderOffsetY(Number(e.target.value))}
                        />
                      </label>
                    </div>

                    {(builderFile.type === 'image/gif' || /\.gif$/i.test(builderFile.name)) && (
                      <label className="inline-check">
                        <input
                          type="checkbox"
                          checked={builderKeepGif}
                          onChange={(e) => setBuilderKeepGif(e.target.checked)}
                        />
                        <span>Сохранить анимацию GIF без обрезки</span>
                      </label>
                    )}

                    <div className="sticker-builder-actions">
                      <button
                        type="button"
                        className="secondary-button compact-btn"
                        onClick={() => {
                          setBuilderOpen(false);
                          setBuilderFile(null);
                        }}
                      >
                        Отмена
                      </button>
                      <button
                        type="button"
                        className="join-button compact-btn"
                        disabled={builderSaving}
                        onClick={() => void handleSaveCustomSticker()}
                      >
                        {builderSaving ? 'Сохранение...' : 'Сохранить стикер'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="picker-scroll">
              {filteredStickers.length === 0 ? (
                <div className="picker-empty">
                  Стикеры не найдены. Нажмите «Создать», чтобы добавить свой!
                </div>
              ) : (
                <div className="sticker-grid">
                  {filteredStickers.map((stk) => (
                    <div
                      key={stk.id}
                      className="sticker-card"
                      onClick={() => void handleStickerClick(stk)}
                      title={`Отправить стикер «${stk.name}»`}
                    >
                      <img src={stk.dataUrl} alt={stk.name} />
                      <span>{stk.name}</span>
                      {stk.isCustom && (
                        <button
                          type="button"
                          className="sticker-del-btn"
                          onClick={(e) => void handleDeleteSticker(e, stk.id)}
                          title="Удалить стикер"
                        >
                          <Trash2 size={11} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'gif' && (
        <div className="media-picker-body">
          <input
            ref={gifFileRef}
            type="file"
            accept=".gif,.webp,image/gif,image/webp"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleUploadGifFile(file);
              e.target.value = '';
            }}
          />

          <div className="gif-actions-bar">
            <button
              type="button"
              className="secondary-button compact-btn"
              onClick={() => gifFileRef.current?.click()}
            >
              <Upload size={14} /> Загрузить .gif / .webp
            </button>
          </div>

          <form className="gif-url-form" onSubmit={(e) => void handleSendGifByUrl(e)}>
            <div className="gif-url-row">
              <Link2 size={14} />
              <input
                value={gifUrl}
                onChange={(e) => setGifUrl(e.target.value)}
                placeholder="Вставить ссылку на GIF (https://...)"
              />
            </div>
            <div className="gif-url-row">
              <input
                value={gifName}
                onChange={(e) => setGifName(e.target.value)}
                placeholder="Подпись (необязательно)"
                maxLength={32}
              />
              <button type="submit" className="join-button compact-btn">
                Отправить
              </button>
            </div>
          </form>

          <div className="picker-scroll">
            <div className="picker-group-title">Недавние GIF</div>
            {filteredGifs.length === 0 ? (
              <div className="picker-empty">
                Пока нет недавних GIF. Загрузите локальный файл `.gif`/`.webp` или вставьте ссылку выше.
              </div>
            ) : (
              <div className="gif-grid">
                {filteredGifs.map((gif) => (
                  <button
                    key={gif.id}
                    type="button"
                    className="gif-card"
                    onClick={() => {
                      onClose();
                      void onSendGifUrl(gif.url, gif.name);
                    }}
                    title={gif.name}
                  >
                    <img src={gif.url} alt={gif.name} loading="lazy" />
                    <span>{gif.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
