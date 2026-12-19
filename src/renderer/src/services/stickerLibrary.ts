export type StickerItem = {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
  category: 'Базовые' | 'Мои';
  isCustom: boolean;
  createdAt?: number;
};

export type GifPresetItem = {
  id: string;
  name: string;
  url: string;
  category: string;
  mimeType: string;
};

const RECENT_EMOJIS_KEY = 'bunker-recent-emojis';
const RECENT_STICKERS_KEY = 'bunker-recent-stickers';
const RECENT_GIFS_KEY = 'bunker-recent-gifs';
const IDB_NAME = 'bunker-media-db';
const IDB_VERSION = 1;
const STICKERS_STORE = 'stickers';
const SOUNDS_STORE = 'sounds';

function svgStickerDataUrl(bg1: string, bg2: string, emoji: string, caption: string): string {
  const safeCaption = caption.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${bg1}"/>
      <stop offset="100%" stop-color="${bg2}"/>
    </linearGradient>
  </defs>
  <rect x="10" y="10" width="236" height="236" rx="46" fill="url(#g)" stroke="rgba(255,255,255,0.22)" stroke-width="6"/>
  <text x="128" y="138" text-anchor="middle" font-size="92" font-family="Segoe UI Emoji, Apple Color Emoji, Noto Color Emoji, sans-serif">${emoji}</text>
  <rect x="28" y="182" width="200" height="44" rx="14" fill="rgba(12,13,18,0.72)"/>
  <text x="128" y="212" text-anchor="middle" fill="#ffffff" font-size="25" font-weight="800" font-family="Segoe UI, system-ui, sans-serif">${safeCaption}</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const BUILTIN_STICKERS: StickerItem[] = [
  { id: 'builtin-gg', name: 'GG WP', mimeType: 'image/svg+xml', dataUrl: svgStickerDataUrl('#5865f2', '#3b82f6', '🏆', 'GG WP!'), category: 'Базовые', isCustom: false },
  { id: 'builtin-fire', name: 'Огонь', mimeType: 'image/svg+xml', dataUrl: svgStickerDataUrl('#f97316', '#ef4444', '🔥', 'ОГОНЬ'), category: 'Базовые', isCustom: false },
  { id: 'builtin-nice', name: 'Найс', mimeType: 'image/svg+xml', dataUrl: svgStickerDataUrl('#23a55a', '#10b981', '😎', 'НАЙС'), category: 'Базовые', isCustom: false },
  { id: 'builtin-lag', name: 'Лагает', mimeType: 'image/svg+xml', dataUrl: svgStickerDataUrl('#7c3aed', '#4c1d95', '📡', 'ЛАГАЕТ'), category: 'Базовые', isCustom: false },
  { id: 'builtin-rip', name: 'Press F', mimeType: 'image/svg+xml', dataUrl: svgStickerDataUrl('#374151', '#111827', '💀', 'PRESS F'), category: 'Базовые', isCustom: false },
  { id: 'builtin-go', name: 'Погнали', mimeType: 'image/svg+xml', dataUrl: svgStickerDataUrl('#06b6d4', '#2563eb', '🚀', 'ПОГНАЛИ'), category: 'Базовые', isCustom: false },
  { id: 'builtin-food', name: 'Отошёл', mimeType: 'image/svg+xml', dataUrl: svgStickerDataUrl('#eab308', '#ca8a04', '🍕', 'НА ПЕРЕРЫВ'), category: 'Базовые', isCustom: false },
  { id: 'builtin-shh', name: 'Тихо', mimeType: 'image/svg+xml', dataUrl: svgStickerDataUrl('#ec4899', '#be185d', '🤫', 'ТИХО'), category: 'Базовые', isCustom: false },
];

export type EmojiCategory = {
  id: string;
  label: string;
  items: Array<{ char: string; keywords: string }>;
};

export const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: 'faces',
    label: 'Смайлы',
    items: [
      { char: '😀', keywords: 'улыбка радость smile' },
      { char: '😂', keywords: 'смех слезы lol haha' },
      { char: '🤣', keywords: 'катаюсь смех rofl' },
      { char: '😎', keywords: 'крутой очки cool' },
      { char: '🥳', keywords: 'праздник торт party' },
      { char: '🤯', keywords: 'шок мозг mindblown' },
      { char: '😱', keywords: 'ужас крик scream' },
      { char: '🤔', keywords: 'думаю hmm think' },
      { char: '😴', keywords: 'спать сон sleep' },
      { char: '🥺', keywords: 'прошу милый please' },
      { char: '😤', keywords: 'злой пар angry' },
      { char: '🤬', keywords: 'ругань злость rage' },
      { char: '🫠', keywords: 'таю кринж melt' },
      { char: '🤡', keywords: 'клоун clown' },
      { char: '💀', keywords: 'череп умер rip' },
      { char: '👀', keywords: 'глаза смотрю eyes' },
    ],
  },
  {
    id: 'gestures',
    label: 'Жесты',
    items: [
      { char: '👍', keywords: 'лайк класс ок yes' },
      { char: '👎', keywords: 'дизлайк плохо no' },
      { char: '👌', keywords: 'ок отлично ok' },
      { char: '✌️', keywords: 'мир победа peace' },
      { char: '🤝', keywords: 'рукопожатие сделка deal' },
      { char: '👏', keywords: 'хлопки браво clap' },
      { char: '🙌', keywords: 'ура руки вверх' },
      { char: '🫡', keywords: 'честь салют salute' },
      { char: '💪', keywords: 'сила бицепс strong' },
      { char: '🙏', keywords: 'спасибо пожалуйста pray' },
      { char: '🫶', keywords: 'сердце руки love' },
      { char: '🖕', keywords: 'фак middle' },
    ],
  },
  {
    id: 'gaming',
    label: 'Игры и знаки',
    items: [
      { char: '🎮', keywords: 'игра геймпад game' },
      { char: '🎧', keywords: 'наушники голос audio' },
      { char: '🏆', keywords: 'кубок победа win gg' },
      { char: '🔥', keywords: 'огонь топ fire' },
      { char: '⚡', keywords: 'молния быстро fast' },
      { char: '💣', keywords: 'бомба взрыв c4' },
      { char: '🎯', keywords: 'цель хедшот aim' },
      { char: '🛡️', keywords: 'щит защита tank' },
      { char: '⚔️', keywords: 'мечи бой battle' },
      { char: '🚀', keywords: 'ракета старт rocket' },
      { char: '❤️', keywords: 'сердце любовь heart' },
      { char: '✅', keywords: 'галочка готово done' },
      { char: '❌', keywords: 'крест нет error' },
      { char: '⚠️', keywords: 'внимание warning' },
      { char: '🎉', keywords: 'салют поздравляю gg' },
      { char: '☕', keywords: 'кофе перерыв coffee' },
    ],
  },
];

export function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STICKERS_STORE)) {
        db.createObjectStore(STICKERS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(SOUNDS_STORE)) {
        db.createObjectStore(SOUNDS_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const str = String(reader.result || '');
      const idx = str.indexOf(',');
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function listCustomStickers(): Promise<StickerItem[]> {
  if (window.bunker?.listStickers) {
    const items = await window.bunker.listStickers();
    return items.map((s) => ({
      id: s.id,
      name: s.name,
      mimeType: s.mimeType,
      dataUrl: s.dataUrl,
      category: 'Мои',
      isCustom: true,
      createdAt: s.createdAt,
    }));
  }

  try {
    const db = await openMediaDb();
    return await new Promise<StickerItem[]>((resolve, reject) => {
      const tx = db.transaction(STICKERS_STORE, 'readonly');
      const req = tx.objectStore(STICKERS_STORE).getAll();
      req.onsuccess = () => {
        const list = (req.result as StickerItem[]).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveCustomSticker(params: {
  name: string;
  mimeType: string;
  blob: Blob;
}): Promise<StickerItem> {
  const id = `stk-${crypto.randomUUID()}`;
  const cleanName = params.name.trim().slice(0, 32) || 'Стикер';
  const base64 = await blobToBase64(params.blob);

  if (window.bunker?.saveSticker) {
    const saved = await window.bunker.saveSticker({
      id,
      name: cleanName,
      mimeType: params.mimeType,
      dataBase64: base64,
    });
    return {
      id: saved.id,
      name: saved.name,
      mimeType: saved.mimeType,
      dataUrl: saved.dataUrl,
      category: 'Мои',
      isCustom: true,
      createdAt: saved.createdAt,
    };
  }

  const item: StickerItem = {
    id,
    name: cleanName,
    mimeType: params.mimeType,
    dataUrl: `data:${params.mimeType};base64,${base64}`,
    category: 'Мои',
    isCustom: true,
    createdAt: Date.now(),
  };

  const db = await openMediaDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STICKERS_STORE, 'readwrite');
    tx.objectStore(STICKERS_STORE).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return item;
}

export async function deleteCustomSticker(id: string): Promise<void> {
  if (window.bunker?.deleteSticker) {
    await window.bunker.deleteSticker(id);
    return;
  }
  const db = await openMediaDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STICKERS_STORE, 'readwrite');
    tx.objectStore(STICKERS_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function loadRecentEmojis(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_EMOJIS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function pushRecentEmoji(char: string): string[] {
  const next = [char, ...loadRecentEmojis().filter((c) => c !== char)].slice(0, 16);
  localStorage.setItem(RECENT_EMOJIS_KEY, JSON.stringify(next));
  return next;
}

export function loadRecentStickerIds(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_STICKERS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function pushRecentStickerId(id: string): string[] {
  const next = [id, ...loadRecentStickerIds().filter((x) => x !== id)].slice(0, 12);
  localStorage.setItem(RECENT_STICKERS_KEY, JSON.stringify(next));
  return next;
}

export function loadRecentGifs(): GifPresetItem[] {
  try {
    const raw = localStorage.getItem(RECENT_GIFS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as GifPresetItem[]) : [];
  } catch {
    return [];
  }
}

export function pushRecentGif(item: GifPresetItem): GifPresetItem[] {
  const next = [item, ...loadRecentGifs().filter((g) => g.url !== item.url)].slice(0, 12);
  localStorage.setItem(RECENT_GIFS_KEY, JSON.stringify(next));
  return next;
}
